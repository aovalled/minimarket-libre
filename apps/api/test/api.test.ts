// Corre contra D1 y KV locales reales de wrangler, en memoria.
import { calcularVenta } from '#domain';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { sha256 } from '../src/acceso';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno } from './entorno';

let env: Env, cerrar: () => Promise<void>;
const URL0 = 'http://localhost:8790', id = () => crypto.randomUUID(), CLAVE = 'una frase larga de prueba';
const cuentas: Record<string, string> = {};
async function llamar(quien: string | null, metodo: string, ruta: string, cuerpo?: unknown, extra: Record<string, string> = {}) {
  const r = await app.request(URL0 + '/api/v1' + ruta, { method: metodo, headers: { origin: URL0, cookie: quien ? cuentas[quien] : '', ...extra }, body: cuerpo instanceof Uint8Array ? cuerpo as BodyInit : cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }, env);
  const t = r.headers.get('content-type') ?? '';
  return { s: r.status, r, j: t.includes('json') ? await r.json<any>() : null };
}
const T = 'a'.repeat(64);
beforeAll(async () => {
  const p = await entorno();
  env = p.env; cerrar = p.dispose;
  await env.DB.batch([env.DB.prepare("INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES ('u1', 'tienda', 'rosa', 'Rosa', 'duena', 0)"), env.DB.prepare('INSERT INTO invitaciones VALUES (?, ?, ?, NULL)').bind(await sha256(T), 'u1', Date.now() + 1e6)]);
}, 60_000);
afterAll(() => cerrar());
async function crearClave(quien: string, token: string) {
  const r = await llamar(null, 'POST', '/auth/clave', { token, clave: CLAVE });
  expect(r.s).toBe(200);
  cuentas[quien] = r.r.headers.get('set-cookie')!.split(';')[0];
}
const linea = (p: any, cantidad = 1, precio = p.precio) => ({ producto_id: p.id, nombre: p.nombre, cantidad, precio });
async function vender(quien: string, turno: string, lineas: any[], pagos: any[], extra = {}) {
  return llamar(quien, 'POST', '/ventas', { id: id(), turno_id: turno, en: Date.now(), lineas, pagos, ...extra });
}
let cat: string, arroz: any, pan: any, prov: string, turno: string;
const catalogo = async (quien = 'duena') => (await llamar(quien, 'GET', '/catalogo')).j.productos;

test('ingreso: invitación de un solo uso, clave débil, sesión y origen', async () => {
  expect((await llamar(null, 'POST', '/auth/clave', { token: T, clave: 'contraseña123' })).j.codigo).toBe('debil');
  await crearClave('duena', T);
  expect((await llamar(null, 'POST', '/auth/clave', { token: T, clave: CLAVE })).j.codigo).toBe('enlace');
  expect((await llamar(null, 'GET', '/yo')).s).toBe(401);
  expect((await llamar('duena', 'GET', '/yo')).j.nombre).toBe('Rosa');
  expect((await llamar('duena', 'POST', '/bienvenida', undefined, { origin: 'https://malo.cl' })).s).toBe(403);
  expect(await env.DB.prepare('SELECT count(*) n FROM sesiones WHERE hash = ?').bind(cuentas.duena.split('=')[1]).first('n')).toBe(0);
  // Con la sesión abierta no basta: dar un acceso pide la contraseña.
  expect((await llamar('duena', 'POST', '/usuarios', { usuario: 'otro', nombre: 'Otro', rol: 'duena', mi_clave: 'mala' })).j.codigo).toBe('clave');
  expect((await llamar('duena', 'POST', '/usuarios/u1/enlace', {})).s).toBe(400);
  const u = await llamar('duena', 'POST', '/usuarios', { usuario: 'luis', nombre: 'Luis', rol: 'cajero', mi_clave: CLAVE });
  await crearClave('cajero', u.j.enlace.split('clave=')[1]);
  const k = await llamar('duena', 'POST', '/usuarios', { usuario: 'conta', nombre: 'Contador', rol: 'contador', mi_clave: CLAVE });
  await crearClave('contador', k.j.enlace.split('clave=')[1]);
});
test('cinco errores bloquean la cuenta y no revelan si existe', async () => {
  const ip = { 'cf-connecting-ip': '9.9.9.9' }, malo = (usuario: string) => llamar(null, 'POST', '/auth/entrar', { usuario, clave: 'x' }, ip);
  const a = await malo('conta'), b = await malo('nadie');
  expect(a.j.mensaje).toBe(b.j.mensaje);
  for (let i = 0; i < 3; i++) await malo('conta');
  expect((await malo('conta')).s).toBe(429);
  expect((await llamar(null, 'POST', '/auth/entrar', { usuario: 'Luis', clave: CLAVE })).s).toBe(200);
}, 20_000);
test('muchos intentos a la vez no pasan del límite, y acertar no gasta los de la conexión', async () => {
  const con = (ip: string, usuario: string, clave: string) => llamar(null, 'POST', '/auth/entrar', { usuario, clave }, { 'cf-connecting-ip': ip });
  const r = await Promise.all(Array.from({ length: 12 }, () => con('8.8.8.8', 'fantasma', 'x')));
  expect([r.filter((x) => x.s === 401).length, r.filter((x) => x.s === 429).length]).toEqual([5, 7]);
  // La conexión bloqueada no bloquea a la persona desde otra parte.
  expect((await con('8.8.8.8', 'Luis', CLAVE)).s).toBe(429);
  for (let i = 0; i < 7; i++) expect((await con('7.7.7.7', 'Luis', CLAVE)).s).toBe(200);
}, 30_000);
test('productos: precio, códigos únicos y el cajero no ve costos', async () => {
  cat = (await llamar('duena', 'GET', '/catalogo')).j.categorias[0].id;
  const base = { categoria_id: cat, por_kilo: false, exento: false, margen: null, favorito: true, stock_min: 0, codigos: [] as string[] };
  expect((await llamar('duena', 'POST', '/productos', { ...base, nombre: 'Arroz', precio: 1785, codigos: ['780001'] })).s).toBe(200);
  expect((await llamar('duena', 'POST', '/productos', { ...base, nombre: 'Pan', precio: 2200, por_kilo: true })).s).toBe(200);
  expect((await llamar('duena', 'POST', '/productos', { ...base, nombre: 'Otro', precio: 10, codigos: ['780001'] })).j.codigo).toBe('codigo');
  [arroz, pan] = await catalogo();
  expect((await llamar('cajero', 'POST', `/productos/${pan.id}/favorito`, { favorito: false })).s).toBe(403);
  for (const favorito of [false, true]) { expect((await llamar('duena', 'POST', `/productos/${pan.id}/favorito`, { favorito })).s).toBe(200); expect((await catalogo())[1].favorito).toBe(favorito); }
  expect((await llamar('cajero', 'GET', '/productos')).s).toBe(403);
  expect(JSON.stringify((await llamar('cajero', 'GET', '/catalogo')).j)).not.toMatch(/costo|margen/);
});
test('el costo escrito a mano sirve para vender, valorizar y corregir sin factura', async () => {
  const base = { categoria_id: cat, por_kilo: false, exento: false, margen: null, favorito: false, stock_min: 0, codigos: [], nombre: 'Zapallo a mano', precio: 1500 };
  const x = (await llamar('duena', 'POST', '/productos', { ...base, costo_m: 1_000_000 })).j.id, ver = async () => (await llamar('duena', 'GET', '/productos')).j.productos.find((p: any) => p.id === x);
  const valor = async () => (await env.DB.prepare('SELECT sum(costo) s FROM movimientos_stock WHERE producto_id = ?').bind(x).first<{ s: number }>())!.s;
  await llamar('duena', 'POST', `/productos/${x}/ajuste`, { stock: 4, motivo: 'Stock inicial' });
  expect(await ver()).toMatchObject({ costo_prom: 1_000_000, ultimo_costo: 1_000_000, stock: 4 });
  expect(await valor()).toBe(4000);
  expect((await llamar('duena', 'PUT', `/productos/${x}`, { ...base, costo_m: 1_200_000 })).s).toBe(200);
  expect(await ver()).toMatchObject({ costo_prom: 1_200_000, ultimo_costo: 1_200_000, costo_anterior: 1_000_000, stock: 4 });
  expect(await valor()).toBe(4800);
  await llamar('duena', 'PUT', `/productos/${x}`, base);
  expect(await ver()).toMatchObject({ costo_prom: 1_200_000, ultimo_costo: 1_200_000 });
  await llamar('duena', 'PUT', `/productos/${x}`, { ...base, activo: false });
});
test('compra: una caja de 12 suma 12, no se repite y pondera el costo', async () => {
  prov = (await llamar('duena', 'POST', '/proveedores', { nombre: 'Central' })).j.id;
  const f = { id: id(), proveedor_id: prov, tipo: 'factura', folio: '0010', fecha: '2026-12-20', vence: null, con_iva: false, total_impreso: 14280, lineas: [{ producto_id: arroz.id, n: 1, por_caja: 12, costo_m: 12_000_000 }] };
  expect((await llamar('duena', 'POST', '/compras', { ...f, total_impreso: 15000 })).j.codigo).toBe('diferencia');
  expect((await llamar('cajero', 'POST', '/compras', f)).s).toBe(403);
  expect((await llamar('contador', 'POST', '/compras', f)).s).toBe(403);
  expect((await llamar('duena', 'POST', '/compras', f)).s).toBe(201);
  expect((await llamar('duena', 'POST', '/compras', f)).s).toBe(200);
  expect((await llamar('duena', 'POST', '/compras', { ...f, id: id(), folio: '10 ' })).j.codigo).toBe('repetida');
  expect((await catalogo())[0].stock).toBe(12);
  await llamar('duena', 'POST', '/compras', { ...f, id: id(), folio: '11', total_impreso: 28560, lineas: [{ producto_id: arroz.id, n: 1, por_caja: 12, costo_m: 24_000_000 }] });
  expect((await llamar('duena', 'GET', '/productos')).j.productos[0]).toMatchObject({ stock: 24, costo_prom: 1_500_000, ultimo_costo: 2_000_000 });
  const k = (await llamar('duena', 'GET', '/compras')).j[0].id;
  expect((await llamar('duena', 'PUT', `/compras/${k}/archivo`, new TextEncoder().encode('<svg onload=alert(1)>'))).s).toBe(400);
  expect((await llamar('duena', 'PUT', `/compras/${k}/archivo`, new Uint8Array([0xff, 0xd8, 0xff, 1]))).s).toBe(200);
  expect((await llamar('cajero', 'GET', `/compras/${k}/archivo`)).s).toBe(403);
  expect((await llamar('duena', 'GET', `/compras/${k}/archivo`)).r.headers.get('content-type')).toBe('image/jpeg');
});
test('turno: sin turno no se vende, se puede partir con $0 y solo hay uno abierto', async () => {
  turno = id();
  expect((await vender('cajero', turno, [linea(arroz)], [{ medio: 'debito', monto: 1785 }])).s).toBe(404);
  expect((await llamar('cajero', 'POST', '/turnos', { id: turno, inicial: -1, en: Date.now() })).s).toBe(400);
  expect((await llamar('cajero', 'POST', '/turnos', { id: turno, inicial: 50_000, en: Date.now() })).s).toBe(201);
  expect((await llamar('cajero', 'POST', '/turnos', { id: turno, inicial: 50_000, en: Date.now() })).s).toBe(200);
  expect((await llamar('duena', 'POST', '/turnos', { id: id(), inicial: 1000, en: Date.now() })).j.codigo).toBe('turno_abierto');
});
test('venta: idempotente, valida pagos, precio y permisos; 50 repetidas no duplican', async () => {
  const pago = [{ medio: 'efectivo', monto: 1785 }];
  expect((await vender('cajero', turno, [linea(arroz)], [{ medio: 'efectivo', monto: 1 }])).j.codigo).toBe('pagos');
  expect((await vender('cajero', turno, [linea(arroz, 1, 5)], [{ medio: 'efectivo', monto: 5 }])).j.codigo).toBe('precio');
  expect((await vender('cajero', turno, [linea(arroz)], pago, { descuento: { tipo: 'cliente', pct: 10, motivo: '' } })).s).toBe(403);
  const lote = Array.from({ length: 50 }, () => ({ id: id(), turno_id: turno, en: Date.now(), lineas: [linea(pan, 500)], pagos: [{ medio: 'debito', monto: 1100 }] }));
  for (const v of [...lote, ...lote]) expect((await llamar('cajero', 'POST', '/ventas', v)).s).toBeLessThan(202);
  const v = { id: id(), turno_id: turno, en: Date.now(), lineas: [linea(arroz)], pagos: pago };
  await Promise.all([llamar('cajero', 'POST', '/ventas', v), llamar('cajero', 'POST', '/ventas', v)]);
  const t = (await llamar('cajero', 'GET', '/turnos/actual')).j.turno.totales;
  expect(t).toMatchObject({ efectivo: 50_000 + 1780, debito: 55_000 }); // 1.785 en efectivo se redondea a 1.780
  expect((await catalogo()).map((p: any) => p.stock)).toEqual([23, -25_000]);
}, 30_000);
test('sin conexión se acepta un precio anterior', async () => {
  await llamar('duena', 'POST', `/productos/${arroz.id}/precio`, { precio: 1990 });
  expect((await vender('cajero', turno, [linea(arroz, 1, 1785)], [{ medio: 'credito', monto: 1785 }])).s).toBe(201);
});
test('descuento y venta rápida: las líneas guardadas suman el total', async () => {
  const ls = [{ producto_id: null, nombre: 'Venta rápida', cantidad: 1, precio: 999 }, linea(arroz, 1, 1990)];
  const total = calcularVenta(ls.map((l) => ({ ...l, por_kilo: false, exento: false })), 15).total;
  const r = await vender('duena', turno, ls, [{ medio: 'transferencia', monto: total }], { descuento: { tipo: 'empleado', pct: 15, motivo: '' }, boleta: true });
  expect(r.s).toBe(201);
  expect(await env.DB.prepare('SELECT sum(total) s FROM venta_lineas WHERE venta_id = ?').bind(r.j.id).first('s')).toBe(total);
});
test('boletas pendientes y anulación: devuelve stock y caja, y queda en el historial', async () => {
  const p = (await llamar('cajero', 'GET', '/ventas?pendientes=1')).j;
  expect(p).toHaveLength(1);
  const antes = (await llamar('duena', 'GET', '/turnos/actual')).j.turno.totales.efectivo, stock = (await catalogo())[0].stock;
  expect((await llamar('cajero', 'POST', `/ventas/${p[0].id}/anular`, { motivo: 'x' })).s).toBe(403);
  await llamar('duena', 'POST', `/ventas/${p[0].id}/anular`, { motivo: 'Se equivocó de producto' });
  await llamar('duena', 'POST', `/ventas/${p[0].id}/anular`, { motivo: 'otra vez' });
  expect((await llamar('duena', 'GET', '/turnos/actual')).j.turno.totales.efectivo).toBe(antes - 1780);
  expect((await catalogo())[0].stock).toBe(stock + 1);
  expect((await llamar('duena', 'GET', '/ventas?pendientes=1')).j).toHaveLength(0);
  expect((await llamar('duena', 'GET', '/historial')).j.filter((h: any) => h.accion === 'anular_venta')).toHaveLength(1);
  await expect(env.DB.prepare('DELETE FROM ventas').run()).rejects.toThrow(/inmutable/);
  await expect(env.DB.prepare('DELETE FROM auditoria').run()).rejects.toThrow(/inmutable/);
});
test('pagar con plata de la caja baja la deuda y el efectivo', async () => {
  const k = (await llamar('duena', 'GET', '/compras')).j.find((x: any) => x.folio === '10'), antes = (await llamar('duena', 'GET', '/turnos/actual')).j.turno.totales.efectivo;
  expect((await llamar('duena', 'POST', `/compras/${k.id}/pagos`, { id: id(), monto: k.total + 1, medio: 'caja' })).j.codigo).toBe('monto');
  expect((await llamar('duena', 'POST', `/compras/${k.id}/pagos`, { id: id(), monto: k.total, medio: 'caja' })).s).toBe(201);
  expect((await llamar('duena', 'GET', '/turnos/actual')).j.turno.totales.efectivo).toBe(antes - k.total);
  expect((await llamar('duena', 'GET', '/proveedores')).j[0].deuda).toBe(28560);
});
test('cambio de turno: el fondo pasa al siguiente y contado = fondo + retiro', async () => {
  const t = (await llamar('cajero', 'GET', '/turnos/actual')).j.turno.totales, en = Date.now(), otro = id();
  const c = { contado: t.efectivo, debito: t.debito, credito: t.credito, fondo: 20_000, cierra_dia: false, en };
  expect((await llamar('cajero', 'POST', `/turnos/${turno}/cerrar`, { ...c, fondo: t.efectivo + 1 })).s).toBe(400);
  expect((await llamar('cajero', 'POST', `/turnos/${turno}/cerrar`, { ...c, debito: 1 })).j.codigo).toBe('nota');
  expect((await llamar('cajero', 'POST', `/turnos/${turno}/cerrar`, c)).s).toBe(200);
  expect((await llamar('cajero', 'POST', '/turnos', { id: otro, inicial: 19_000, en })).j.codigo).toBe('nota');
  expect((await llamar('cajero', 'POST', '/turnos', { id: otro, inicial: 20_000, en })).s).toBe(201);
  expect((await llamar('cajero', 'GET', '/turnos/actual')).j).toMatchObject({ turno: { numero: 2, inicial: 20_000 }, anterior: { fondo: 20_000 } });
  const [r] = (await llamar('cajero', 'GET', '/turnos/cerrados')).j;
  expect(r).toMatchObject({ numero: 1, diferencia: 0, contado: t.efectivo, retiro: t.efectivo - 20_000, ventas: t.ventas_efectivo + t.debito + t.credito + t.transferencia });
  // Una venta hecha antes del cierre y subida después entra; una nueva en el turno cerrado, no.
  const v = { turno_id: turno, lineas: [linea(arroz, 1, 1990)], pagos: [{ medio: 'debito', monto: 1990 }] };
  expect((await llamar('cajero', 'POST', '/ventas', { ...v, id: id(), en: en - 1000 })).s).toBe(201);
  await new Promise((ok) => setTimeout(ok, 5));
  expect((await llamar('cajero', 'POST', '/ventas', { ...v, id: id(), en: Date.now() })).j.codigo).toBe('turno_cerrado');
  await expect(env.DB.prepare('UPDATE turnos SET contado = 1, fondo = 1, retiro = 0 WHERE id = ?').bind(turno).run()).rejects.toThrow(/inmutable/);
});
test('un turno de otro día lo cierra también el cajero, pero con motivo', async () => {
  await env.DB.prepare("UPDATE turnos SET dia = '2020-01-01' WHERE cerrado_en IS NULL").run();
  const t = (await llamar('cajero', 'GET', '/turnos/actual')).j.turno, c = { contado: 20_000, debito: 0, credito: 0, fondo: 20_000, cierra_dia: true, en: Date.now() };
  expect((await llamar('cajero', 'POST', `/turnos/${t.id}/cerrar`, c)).j.codigo).toBe('nota');
  expect((await llamar('cajero', 'POST', `/turnos/${t.id}/cerrar`, { ...c, nota: 'Se olvidó' })).s).toBe(200);
});
test('siempre queda una dueña; desactivar a alguien cierra su sesión', async () => {
  expect((await llamar('duena', 'PUT', '/usuarios/u1', { rol: 'cajero', activo: true, mi_clave: CLAVE })).j.codigo).toBe('duena');
  const p = (await llamar('duena', 'GET', '/usuarios')).j.find((u: any) => u.usuario === 'luis');
  expect((await llamar('cajero', 'GET', '/usuarios')).s).toBe(403);
  await llamar('duena', 'PUT', `/usuarios/${p.id}`, { rol: 'cajero', activo: false });
  expect((await llamar('cajero', 'GET', '/yo')).s).toBe(401);
});
