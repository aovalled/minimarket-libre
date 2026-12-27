import { cloneElement, useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { horaCL, plano } from '#domain';
import { Pendientes } from './Pendientes';
import type { Categoria, Producto, Turno } from './aplicar';
import { dibujoDe, fondoDe } from './dibujos';
import { pedir, useTienda } from './tienda';

export const p = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-CL', { useGrouping: true, minimumGroupingDigits: 1 } as Intl.NumberFormatOptions);
export const fecha = (d: string) => d.split('-').reverse().join('-');
export const pct = (n: number) => n.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
export const cant = (n: number, kg: boolean) => (kg ? (Math.abs(n) < 1000 ? `${n} g` : `${(n / 1000).toLocaleString('es-CL')} kg`) : `${n.toLocaleString('es-CL')} un.`);
export { plano };
/** Logo y nombre de la tienda. Antes de instalar, el nombre del sistema. */
export const Marca = () => <div className="marca"><img src="/logo.svg" alt="" width="96" height="96" /><b>{useTienda().vista.config.nombre}</b></div>;
/** Quién lo hizo. Va donde nadie está cobrando. */
export const Pie = () => <p className="pie">Diseñado por <a href="https://nevermorecompany.com" target="_blank" rel="noopener">Nevermore Company</a></p>;
export const calza = (nombre: string, busca: string) => plano(busca).split(/\s+/).every((x) => plano(nombre).includes(x));
/** Decimal escrito a la chilena: "1.234,5". */
export const decimal = (s: string) => Number(s.replace(/\./g, '').replace(',', '.')) || 0;

// Ayuda "?": una sola etiqueta para toda la aplicación; puntero, toque y teclado.
const tip = document.createElement('div');
tip.id = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
let abierta: HTMLElement | null = null;
const cerrarTip = () => { tip.hidden = true; abierta?.setAttribute('aria-expanded', 'false'); abierta = null; };
function abrirTip(b: HTMLElement, texto: string) {
  cerrarTip(); abierta = b;
  (b.closest('dialog') ?? document.body).append(tip);
  tip.textContent = texto; tip.hidden = false; b.setAttribute('aria-expanded', 'true');
  const r = b.getBoundingClientRect(), t = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - t.width / 2, innerWidth - t.width - 8)) + 'px';
  tip.style.top = (r.bottom + t.height + 12 > innerHeight ? r.top - t.height - 10 : r.bottom + 10) + 'px';
}
document.addEventListener('click', cerrarTip);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && abierta) { e.preventDefault(); cerrarTip(); } });
addEventListener('scroll', cerrarTip, true);
addEventListener('hashchange', cerrarTip);
export function Q({ a }: { a: string }) {
  return <button type="button" className="q" aria-label={'Ayuda: ' + a}
    onPointerEnter={(e) => e.pointerType === 'mouse' && abrirTip(e.currentTarget, a)} onPointerLeave={(e) => e.pointerType === 'mouse' && cerrarTip()}
    onFocus={(e) => e.currentTarget.matches(':focus-visible') && abrirTip(e.currentTarget, a)} onBlur={cerrarTip}
    onClick={(e) => { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); abrirTip(e.currentTarget, a); }}>?</button>;
}

/** Nunca queda vacío: foto real, dibujo elegido, dibujo según el nombre, el de su categoría y al final una caja. */
export function Dibujo({ de, categorias, clase = 'mini' }: { de: (Pick<Producto, 'nombre' | 'categoria_id'> & Partial<Producto>) | null; categorias: Categoria[]; clase?: string }) {
  const [mala, setMala] = useState(''), d = de?.dibujo ?? dibujoDe(de?.nombre ?? '') ?? categorias.find((c) => c.id === de?.categoria_id)?.dibujo ?? 'caja';
  if (de?.foto && mala !== de.foto) return <span className={clase + ' real'}><img src={`/api/v1/productos/${de.id}/foto?v=${de.foto}`} alt="" loading="lazy" onError={() => setMala(de.foto!)} /></span>;
  return <span className={clase} style={{ background: fondoDe(d) }}><svg aria-hidden="true"><use href={'#' + d} /></svg></span>;
}

/** aMedias: hay algo escrito sin guardar; se pregunta una vez antes de perderlo. */
export function Dialogo({ titulo, ayuda, cerrar, children, id, aMedias }: { titulo: string; ayuda?: string; cerrar: () => void; children: ReactNode; id?: string; aMedias?: boolean }) {
  const [pregunta, setPregunta] = useState(false), sale = () => (aMedias && !pregunta ? setPregunta(true) : cerrar());
  const ref = useRef<HTMLDialogElement>(null), t = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    // Con mouse, directo al primer campo. En pantalla táctil, al título: así no salta el teclado ni se abre la ayuda.
    ((matchMedia('(pointer: fine)').matches && d.querySelector<HTMLElement>('input:not([type=checkbox]), select, textarea')) || d.querySelector<HTMLElement>('h1'))?.focus();
  }, []);
  return <dialog ref={ref} id={id} aria-labelledby={t} onCancel={(e) => { e.preventDefault(); sale(); }}>
    <div className="cab"><h1 id={t} tabIndex={-1}>{titulo}</h1>{ayuda && <Q a={ayuda} />}<button type="button" className="btn sec fin" onClick={sale}>{pregunta ? 'Salir sin guardar' : 'Volver'}</button></div>{pregunta && <p className="aviso" role="alert">Hay cambios sin guardar. Si sales ahora se pierden. <button type="button" className="link" onClick={() => setPregunta(false)}>Seguir aquí</button></p>}{children}
  </dialog>;
}

/** Campo de pesos. null es vacío, que no es lo mismo que $0. Al entrar se selecciona todo; select() roba el foco si ya se pasó a otro campo. */
export function Plata({ valor, cambia, ...r }: { valor: number | null; cambia: (n: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <input className="campo num" inputMode="numeric" autoComplete="off" {...r} onFocus={(e) => { const i = e.currentTarget; r.onFocus?.(e); requestAnimationFrame(() => { if (document.activeElement === i) i.select(); }); }} value={valor == null ? '' : p(valor)}
    onChange={(e) => { const s = e.target.value.replace(/\D/g, '').slice(0, 9); cambia(s ? +s : null); }} />;
}
/** La ayuda va fuera de la etiqueta: dentro, el navegador uniría la etiqueta al botón ? y no al campo. */
export function Campo({ de, ayuda, pie, ancho, children }: { de: string; ayuda?: string; pie?: ReactNode; ancho?: boolean; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className={'lb' + (ancho ? ' dosc' : '')}><span><label htmlFor={id}>{de}</label> {ayuda && <Q a={ayuda} />}</span>{cloneElement(children, { id })}{pie && <small className="num">{pie}</small>}</div>;
}
export const Chk = ({ de, ayuda, valor, cambia }: { de: string; ayuda?: string; valor: boolean; cambia: (b: boolean) => void }) =>
  <label className="chk"><input type="checkbox" checked={valor} onChange={(e) => cambia(e.target.checked)} />{de} {ayuda && <Q a={ayuda} />}</label>;
export const Fallo = ({ de }: { de: string }) => (de ? <p className="error" role="alert">{de}</p> : null);

/** Ejecuta una acción una sola vez a la vez y muestra el error al lado. */
export function useAccion() {
  const [error, setError] = useState(''), [ocupado, setOcupado] = useState(false), ya = useRef(false);
  const hacer = async (f: () => Promise<unknown>) => {
    if (ya.current) return;
    ya.current = true; setOcupado(true); setError('');
    try { await f(); } catch (e) { setError((e as Error).message); } finally { ya.current = false; setOcupado(false); }
  };
  return { error, setError, ocupado, hacer, enviar: (f: () => Promise<unknown>) => (e: FormEvent) => { e.preventDefault(); e.stopPropagation(); void hacer(f); } };
}
/** Basurero rojo: borra solo si se mantiene apretado (dedo, mouse, Enter o espacio). Un toque corto explica cómo. */
export function Borrar({ que, ruta, listo, texto, aviso }: { que: string; ruta: string; listo: () => unknown; texto?: string; aviso?: string }) {
  const a = useAccion(), [va, setVa] = useState(false), b = useRef<HTMLButtonElement>(null), reloj = useRef(0), hecho = useRef(false);
  const soltar = () => { clearTimeout(reloj.current); setVa(false); };
  useEffect(() => () => clearTimeout(reloj.current), []);
  const apretar = () => {
    hecho.current = false; setVa(true); clearTimeout(reloj.current);
    reloj.current = window.setTimeout(() => {
      hecho.current = true; setVa(false);
      void a.hacer(async () => { try { await pedir('DELETE', '/' + ruta); await listo(); } catch (e) { if (!texto && b.current) abrirTip(b.current, (e as Error).message); throw e; } });
    }, 900);
  };
  const explica = () => { if (!hecho.current) abrirTip(b.current!, 'Mantén apretado para borrar.' + (aviso ? ' ' + aviso : '')); };
  return <><button ref={b} type="button" className={'borra' + (texto ? ' largo' : '') + (va ? ' va' : '')} aria-label={`Borrar ${que}, mantén apretado`} disabled={a.ocupado}
    onPointerDown={(e) => { if (e.button === 0) apretar(); }} onPointerUp={soltar} onPointerLeave={soltar} onPointerCancel={soltar} onBlur={soltar} onContextMenu={(e) => e.preventDefault()}
    onKeyDown={(e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); if (!e.repeat) apretar(); }} onKeyUp={(e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); soltar(); explica(); }}
    onClick={(e) => { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); explica(); }}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>{texto && <span>{va ? 'Sigue apretando…' : a.ocupado ? 'Borrando…' : texto}</span>}</button>{texto && <Fallo de={a.error} />}</>;
}
/** Al pie de una ficha: qué pasa al borrar, antes de hacerlo. */
export const ZonaBorrar = ({ nota, ...r }: { nota: string; que: string; ruta: string; listo: () => unknown }) => <div className="zona"><p className="meta">{nota}</p><Borrar {...r} texto="Mantén apretado para borrar" /></div>;
/** Datos que solo existen en el servidor. */
export function useDatos<T>(ruta: string | null) {
  const [datos, setDatos] = useState<T | null>(null), [error, setError] = useState(''), vigente = useRef(0);
  const cargar = useCallback(async () => {
    if (!ruta) return;
    const yo = ++vigente.current;
    try { const d = await pedir<T>('GET', ruta); if (yo === vigente.current) { setDatos(d); setError(''); } } catch (e) { if (yo === vigente.current) setError((e as Error).message); }
  }, [ruta]);
  useEffect(() => { void cargar(); return () => { vigente.current++; }; }, [cargar]);
  return { datos, error, cargar };
}
export const Espera = ({ d }: { d: { error: string; cargar: () => void } }) => (d.error ? <div className="panel"><p>{d.error}</p><button className="btn sec sep" onClick={d.cargar}>Probar de nuevo</button></div> : <p className="meta" role="status">Cargando…</p>);

/** Hora de término del turno; vacía si la tienda no la usa. */
export const finDe = (t: Turno, c: { fin_turno1: string; fin_turno2: string }) => (t.numero === 1 ? c.fin_turno1 : t.numero === 2 ? c.fin_turno2 : '');
export const porCerrar = (t: Turno | null, c: { fin_turno1: string; fin_turno2: string }) => !!t && !!finDe(t, c) && horaCL(Date.now() + 18e5) >= finDe(t, c) && horaCL(t.abierto_en) < finDe(t, c);
export function Cabecera({ titulo, ayuda, children }: { titulo: string; ayuda: string; children?: ReactNode }) {
  const { red, cola, vista, yo } = useTienda(), malas = cola.filter((o) => o.error), t = vista.turno, ajenas = cola.filter((o) => o.dueno !== yo?.id), n = cola.length, [ver, setVer] = useState(false);
  const cosas = cola.every((o) => o.tipo === 'venta') ? (n === 1 ? 'venta' : 'ventas') : n === 1 ? 'registro' : 'registros';
  return <div className="cab"><h1>{titulo}</h1><Q a={ayuda} /><span className="fin">
    {porCerrar(t, vista.config) && <span className="pil w ayu">Turno {t!.numero} termina {finDe(t!, vista.config)}</span>}
    {malas.length > 0 || ajenas.length > 0 ? <button className="red mal" onClick={() => setVer(true)}>{malas.length ? `${malas.length} sin subir, resolver` : `Faltan ${ajenas.length} de ${ajenas[0].nombre}`}</button>
      : <><span className={'red' + (red ? '' : ' off')} role="status">{!red ? 'Sin internet, puedes seguir vendiendo' : n ? `Subiendo ${n} ${cosas}` : 'Conectado'}</span><Q a="Dice si hay internet. Si se corta, puedes seguir vendiendo igual." /></>}
    {children}</span>{ver && <Pendientes cerrar={() => setVer(false)} />}</div>;
}
