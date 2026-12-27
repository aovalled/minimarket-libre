// Estado de la tienda: lo que confirmó el servidor (base) más la cola de operaciones sin subir, guardadas en este equipo.
import { useSyncExternalStore } from 'react';
import { CONFIG_INICIAL } from '#contracts';
import { puede } from '#domain';
import { ErrorApi, api, sinRed } from './api';
import { aplicar, rutaDe, type Base, type Op, type OpNueva, type Yo } from './aplicar';

const VACIA: Base = { turno: null, anterior: null, productos: [], categorias: [], config: CONFIG_INICIAL };
type Estado = { cargando: boolean; yo: Yo | null; base: Base; cola: Op[]; red: boolean; vista: Base; falla?: string };
let e: Estado = { cargando: true, yo: null, base: VACIA, cola: [], red: true, vista: VACIA };
const oyentes = new Set<() => void>();
function poner(x: Partial<Estado>) {
  e = { ...e, ...x };
  if (x.base || x.cola) e.vista = e.cola.reduce(aplicar, e.base);
  oyentes.forEach((f) => f());
}
export const tienda = () => e;
export const useTienda = () => useSyncExternalStore((f) => (oyentes.add(f), () => oyentes.delete(f)), tienda);

const bd = new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('tienda', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('cola', { keyPath: 'n', autoIncrement: true }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function guardar<T>(almacen: 'kv' | 'cola', modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) {
  const tx = (await bd).transaction(almacen, modo, { durability: 'strict' }), r = f(tx.objectStore(almacen));
  await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(new Error('Este equipo no pudo guardar. Revisa si tiene espacio.')); });
  return r.result;
}
export const leer = <T>(k: string) => guardar<T | undefined>('kv', 'readonly', (s) => s.get(k));
export const escribir = (k: string, v: unknown) => guardar('kv', 'readwrite', (s) => s.put(v, k));
const leerCola = () => guardar<Op[]>('cola', 'readonly', (s) => s.getAll());

/** Pide algo al servidor y deja anotado si hay conexión y si la sesión sigue viva. */
export async function pedir<T = any>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const de = e.yo?.id;
  try {
    const r = await api<T>(metodo, ruta, cuerpo);
    if (!e.red) poner({ red: true });
    return r;
  } catch (x) {
    if (sinRed(x)) poner({ red: false });
    else {
      if (!e.red) poner({ red: true });
      // Una respuesta atrasada de la persona anterior no saca a la nueva.
      if ((x as ErrorApi).codigo === 'sesion' && e.yo?.id === de) { await escribir('yo', null); poner({ yo: null }); }
    }
    throw x;
  }
}

/** El nombre de la tienda en un equipo donde nadie ha entrado, o donde entra quien no vende. */
export async function nombrar(nombre: string) {
  if (nombre === e.base.config.nombre) return;
  poner({ base: { ...e.base, config: { ...e.base.config, nombre } } });
  await escribir('base', e.base);
}
let subiendo: Promise<void> | null = null;
export const subir = () => (subiendo ??= (async () => { await navigator.locks.request('ml-cola', vaciar); })().finally(() => (subiendo = null)));
async function vaciar() {
  // Otra pestaña pudo haber subido parte de la cola.
  poner({ cola: await leerCola() });
  const antes = e.base;
  while (e.yo) {
    const o = e.cola.find((x) => !x.error);
    // Se respeta el orden: si falla la apertura, lo que viene después espera.
    if (!o || e.cola.some((x) => x.error && x.tipo === 'abrir')) break;
    // Lo de otra persona espera, salvo una venta: quien puede anular la sube a nombre de quien la hizo.
    const ajena = o.dueno !== e.yo.id;
    if (ajena && (o.tipo !== 'venta' || !puede(e.yo.rol, 'anular'))) break;
    try {
      await pedir('POST', rutaDe(o), ajena ? { ...o.cuerpo, vendedor_id: o.dueno } : o.cuerpo);
      const base = aplicar(e.base, o);
      await guardar('cola', 'readwrite', (s) => s.delete(o.n!));
      poner({ base, cola: e.cola.filter((x) => x.n !== o.n) });
    } catch (x) {
      if (sinRed(x) || [401, 429].includes((x as ErrorApi).estado)) break;
      const mal = { ...o, error: (x as Error).message };
      await guardar('cola', 'readwrite', (s) => s.put(mal));
      poner({ cola: e.cola.map((y) => (y.n === o.n ? mal : y)) });
    }
  }
  if (e.base !== antes) await escribir('base', e.base);
}

let cambios = 0;
async function agregar(ops: OpNueva[]) {
  const yo = e.yo!, nuevas: Op[] = ops.map((o) => ({ ...o, dueno: yo.id, nombre: yo.nombre }));
  cambios++;
  const tx = (await bd).transaction('cola', 'readwrite', { durability: 'strict' });
  // Todas o ninguna: "Sigo yo" cierra y abre en una sola escritura.
  const claves = nuevas.map((o) => tx.objectStore('cola').add(o));
  await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(new Error('Este equipo no pudo guardar. Revisa si tiene espacio.')); });
  const con = nuevas.map((o, i) => ({ ...o, n: claves[i].result as number }));
  poner({ cola: [...e.cola, ...con] });
  return con.map((o) => o.n);
}
/** La venta queda guardada en el equipo y se sube por detrás: nadie espera al internet. */
export async function vender(o: OpNueva) {
  await agregar([o]);
  void subir();
}
/** Turnos y movimientos: si el servidor los rechaza, se quitan de la cola y la persona ve por qué. */
export async function registrar(...ops: OpNueva[]) {
  const ns = await agregar(ops);
  if (subiendo) await subiendo;
  await subir();
  const mala = e.cola.find((o) => ns.includes(o.n!) && o.error);
  if (mala) {
    const quitar = e.cola.filter((o) => ns.includes(o.n!) && o.n! >= mala.n!);
    for (const o of quitar) await guardar('cola', 'readwrite', (s) => s.delete(o.n!));
    poner({ cola: e.cola.filter((o) => !quitar.includes(o)) });
    throw new Error(mala.error);
  }
  void refrescar();
}
/** Corrige algo que el servidor rechazó y lo vuelve a intentar. */
export async function corregir(n: number, cambia: (o: Op) => Op) {
  // Con el candado de la cola: otra pestaña podría estar subiéndola.
  await navigator.locks.request('ml-cola', async () => {
    const o = (await leerCola()).find((x) => x.n === n);
    if (o) await guardar('cola', 'readwrite', (s) => s.put({ ...cambia(o), error: undefined }));
  });
  await sincronizar();
}
/** Se descarta solo después de que el servidor deja escrito qué era y por qué. */
export async function descartar(o: Op, motivo: string) {
  await pedir('POST', '/pendientes/descartar', { motivo, detalle: JSON.stringify({ tipo: o.tipo, de: o.nombre, error: o.error, ...o.cuerpo }).slice(0, 4000) });
  await guardar('cola', 'readwrite', (s) => s.delete(o.n!));
  poner({ cola: e.cola.filter((x) => x.n !== o.n) });
  await sincronizar();
}
export async function reintentar() {
  for (const o of e.cola.filter((x) => x.error)) await guardar('cola', 'readwrite', (s) => s.put({ ...o, error: undefined }));
  await sincronizar();
}

const CADA_TURNO = 2 * 6e4, CADA_CATALOGO = 15 * 6e4;
let vioTurno = 0, vioCatalogo = 0;
/** Trae lo último del servidor. Si hubo cambios mientras tanto, se descarta para no pisarlos.
 * poco: solo lo que ya está viejo. Pedir todo cada 30 segundos gastaría el cupo gratis de lecturas de Cloudflare. */
export async function refrescar(poco = false) {
  if (!e.yo || !puede(e.yo.rol, 'vender')) return;
  const antes = cambios, ahora = Date.now(), yo = e.yo, verTurno = !poco || !e.red || ahora - vioTurno > CADA_TURNO, verCatalogo = !poco || !e.base.categorias.length || ahora - vioCatalogo > CADA_CATALOGO;
  if (!verTurno && !verCatalogo) return;
  try {
    const [t, c] = await Promise.all([pedir('GET', '/turnos/actual'), verCatalogo ? pedir('GET', '/catalogo') : null]);
    if (cambios !== antes || e.yo?.id !== yo.id || e.cola.some((o) => !o.error && o.dueno === yo.id)) return;
    const base: Base = { ...e.base, ...t, ...c };
    vioTurno = ahora; if (c) vioCatalogo = ahora;
    await escribir('base', base);
    // Las 24 horas sin internet se cuentan desde la última vez que el servidor respondió.
    await escribir('yo', { ...yo, en: ahora });
    poner({ base });
  } catch { /* el estado de conexión ya quedó anotado en pedir */ }
}
export async function sincronizar(poco = false) {
  if (subiendo) await subiendo;
  await subir();
  await refrescar(poco);
}

const DIA = 864e5;
/** Si el equipo no deja guardar, se avisa: vender sin eso perdería ventas al cortarse el internet. */
export const iniciar = () => partir().catch(() => poner({ cargando: false, falla: 'Este navegador no deja guardar datos, así que no se puede vender aquí. Ciérralo y ábrelo de nuevo, sin modo incógnito, y revisa que el equipo tenga espacio.' }));
async function partir() {
  const [base, cola, yo] = await Promise.all([leer<Base>('base'), leerCola(), leer<Yo & { en: number }>('yo')]);
  poner({ base: base ? { ...base, config: { ...CONFIG_INICIAL, ...base.config } } : VACIA, cola });
  // Con la última sesión confirmada se sigue de inmediato, hasta 24 horas sin internet; el servidor la revisa por detrás.
  if (yo && Date.now() - yo.en < DIA) { poner({ yo, cargando: false }); void entrar().catch(() => {}); }
  else await entrar().catch(() => {});
  poner({ cargando: false });
  const seguir = () => { if (document.visibilityState === 'visible') void sincronizar(true); };
  addEventListener('online', seguir);
  addEventListener('offline', () => poner({ red: false }));
  document.addEventListener('visibilitychange', seguir);
  setInterval(seguir, 30_000);
}
export async function entrar() {
  await asumir(await pedir<Yo>('GET', '/yo'));
}
async function asumir(yo: Yo) {
  // Una factura a medias trae costos: no queda a la vista de quien no compra.
  if (!puede(yo.rol, 'comprar')) for (const k of ['borrador-compra', 'borrador-compra-archivo', 'compras-sii']) await escribir(k, undefined);
  // Un descuento a medias de otra persona no pasa a quien no puede hacerlo: el servidor rechazaría la venta.
  if (!puede(yo.rol, 'descontar')) {
    type Carro = { descuento: unknown };
    const [carro, espera] = await Promise.all([leer<Carro>('carro'), leer<Carro[]>('espera')]);
    if (carro?.descuento) await escribir('carro', { ...carro, descuento: null });
    if (espera?.some((x) => x.descuento)) await escribir('espera', espera.map((x) => ({ ...x, descuento: null })));
  }
  await escribir('yo', { ...yo, en: Date.now() });
  poner({ yo });
  void sincronizar();
}
// La cookie es una sola: si otra pestaña cambia de persona, esta se recarga para no vender a nombre equivocado.
const pestanas = new BroadcastChannel('ml-persona');
pestanas.onmessage = () => location.reload();
/** Entra otra persona con su PIN. Primero sube lo pendiente, porque va a nombre de quien lo hizo. */
export async function cambiarPersona(usuario_id: string, pin: string) {
  if (e.yo) await sinPendientes();
  const yo = await pedir<Yo>('POST', '/auth/pin/entrar', { usuario_id, pin });
  pestanas.postMessage('');
  for (const f of alSalir) await f();
  await asumir(yo);
}
async function sinPendientes() {
  // Lo rechazado no impide salir: queda guardado en este equipo hasta que alguien lo resuelva.
  const falta = () => e.cola.some((o) => !o.error && o.dueno === e.yo?.id);
  if (falta()) await sincronizar();
  if (falta()) throw new Error('Hay ventas sin subir. Espera a que diga Conectado y prueba de nuevo.');
}
/** Cosas por cerrar antes de salir, como el celular conectado. */
export const alSalir: (() => Promise<void>)[] = [];
export async function salir() {
  await sinPendientes();
  for (const f of alSalir) await f();
  await pedir('POST', '/auth/salir');
  await escribir('yo', null);
  poner({ yo: null });
}
