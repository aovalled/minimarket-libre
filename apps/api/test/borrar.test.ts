// Borrar algo debe dejar la plata, el stock y la contabilidad exactamente como si nunca se hubiera anotado.
import { diaCL, mesDe, mesMas } from '#domain';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { nuevoToken, sha256 } from '../src/acceso';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno, guardada } from './entorno';

let env: Env, cerrar: () => Promise<void>, turno = '';
const U = 'http://localhost:8790', id = () => crypto.randomUUID(), hoy = diaCL(), cuentas: Record<string, string> = {}, cat = '00000000-0000-4000-8000-000000000002', OTROS = '00000000-0000-4000-8000-000000000010';
async function llamar(quien: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await app.request(U + '/api/v1' + ruta, { method: metodo, headers: { origin: U, cookie: cuentas[quien] ?? '' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }, env);
  return { s: r.status, j: await r.json<any>().catch(() => null) };
}
const G = (ruta: string) => llamar('duena', 'GET', ruta).then((r) => r.j), P = (ruta: string, cuerpo: unknown) => llamar('duena', 'POST', ruta, cuerpo), B = (ruta: string, quien = 'duena') => llamar(quien, 'DELETE', ruta);
const prod = async (nombre: string) => (await G('/productos')).productos.find((p: any) => p.nombre === nombre);
const nuevo = async (nombre: string, extra = {}) => (await P('/productos', { nombre, categoria_id: cat, por_kilo: false, exento: false, precio: 2000, margen: null, favorito: false, stock_min: 0, codigos: [], costo_m: 1_000_000, ...extra })).j.id as string;
/** Todo lo que la dueña ve en números. */
async function foto() {
  const [t, pl, k, ps] = [await G('/turnos/actual'), await G('/plata'), await G('/contabilidad'), await G('/productos')];
  return { totales: t.turno?.totales, plata: { ...pl.datos, disponible: pl.disponible, utilidad: pl.utilidad, duena: pl.duena, impuestos: pl.impuestos }, saldos: Object.fromEntries(k.cuentas.map((c: any) => [c.codigo, c.debe - c.haber])), productos: ps.productos.map((p: any) => [p.nombre, p.stock, p.costo_prom, p.ultimo_costo]) };
}
const abrir = async (inicial: number) => { turno = id(); expect((await P('/turnos', { id: turno, inicial, nota: 'x', en: Date.now() })).s).toBe(201); };
const factura = (producto_id: string, folio: string, costo_m: number, por_caja = 10) => ({ id: id(), proveedor_id: null, proveedor: { nombre: 'Central', rut: '' }, tipo: 'factura', folio, fecha: hoy, vence: null, con_iva: false, total_impreso: Math.round((costo_m / 1000) * 1.19), lineas: [{ producto_id, n: 1, por_caja, costo_m }] });

beforeAll(async () => {
  const p = await entorno();
  env = p.env; cerrar = p.dispose;
  for (const rol of ['duena', 'cajero', 'administrador', 'contador']) {
    const t = nuevoToken();
    await env.DB.batch([env.DB.prepare("INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?1, 'tienda', ?1, ?1, ?1, 0)").bind(rol), env.DB.prepare("INSERT INTO sesiones VALUES (?, ?, 'x', 0, ?)").bind(await sha256(t), rol, Date.now() + 1e8)]);
    cuentas[rol] = `ml_sesion=${t}`;
  }
  await abrir(50_000);
}, 60_000);
afterAll(() => cerrar());

test('factura: borrar la segunda deja stock, costo, pagos y libros como antes, y el folio queda libre', async () => {
  const arroz = await nuevo('Arroz');
  await P(`/productos/${arroz}/ajuste`, { stock: 5, motivo: 'Stock inicial' });
  expect((await P('/compras', factura(arroz, '1', 12_000_000))).s).toBe(201);
  const antes = await foto(), f = factura(arroz, '2', 30_000_000);
  expect((await P('/compras', f)).s).toBe(201);
  for (const medio of ['caja', 'banco']) expect((await P(`/compras/${f.id}/pagos`, { id: id(), monto: 1000, medio })).s).toBe(201);
  expect(await prod('Arroz')).toMatchObject({ stock: 25, ultimo_costo: 3_000_000 });
  expect((await B(`/compras/${f.id}`, 'cajero')).s).toBe(403);
  // Dos toques a la vez: descuenta una sola vez.
  const dos = await Promise.all([B(`/compras/${f.id}`), B(`/compras/${f.id}`)]);
  expect(dos.map((r) => r.s).sort()).toEqual([200, 404]);
  expect(await foto()).toEqual(antes);
  expect((await P('/compras', { ...f, id: id() })).s).toBe(201);
}, 20_000);

test('pagos, gastos, plata guardada, ingresos, depósitos y saldos: borrar deja todo como antes', async () => {
  const k = (await G('/compras'))[0].id, mov = (tipo: string, clase: string | null, monto: number) => { const x = id(); return { ruta: `turnos/movimientos/${x}`, hacer: () => P('/turnos/movimientos', { id: x, turno_id: turno, tipo, monto, motivo: 'Error', clase, categoria: 'insumos', en: Date.now() }) }; };
  const con = (ruta: (x: string) => string, a: string, cuerpo: any) => { const x = id(); return { ruta: ruta(x), hacer: () => P(a, { id: x, ...cuerpo }) }; };
  await mov('retiro', 'guardado', 9000).hacer();
  const gasto = (medio: string) => con((x) => `plata/gastos/${x}`, '/plata/gastos', { tipo: 'gasto', categoria: 'luz', detalle: 'Luz', monto: 1190, iva: 190, medio, fijo_id: null, fecha: hoy });
  for (const c of [mov('ingreso', null, 500), mov('retiro', 'gasto', 700), mov('retiro', 'duena', 800), mov('retiro', 'guardado', 900), gasto('caja'), gasto('guardado'), gasto('banco'),
    ...['caja', 'banco'].map((medio) => con((x) => `compras/${k}/pagos/${x}`, `/compras/${k}/pagos`, { monto: 600, medio })), con((x) => `plata/depositos/${x}`, '/plata/depositos', { monto: 400 })]) {
    const antes = await foto();
    expect((await c.hacer()).s).toBeLessThan(300);
    expect(await foto()).not.toEqual(antes);
    expect((await G('/plata/movimientos')).some((m: any) => m.borra === c.ruta) || c.ruta.startsWith('turnos')).toBe(true);
    expect((await B('/' + c.ruta, 'cajero')).s).toBe(403);
    expect((await B('/' + c.ruta)).s).toBe(200);
    expect(await foto()).toEqual(antes);
    expect((await B('/' + c.ruta)).s).toBe(404);
  }
  expect((await G('/turnos/movimientos')).length).toBe(1);
  const antes = await foto();
  await P('/plata/saldos', { cuenta: 'banco', monto: 5000 });
  expect((await B('/' + (await G('/plata/movimientos'))[0].borra)).s).toBe(200);
  expect(await foto()).toEqual(antes);
  // Lo guardado que ya se depositó no puede desaparecer.
  const g = mov('retiro', 'guardado', 1000); await g.hacer();
  await P('/plata/depositos', { id: id(), monto: 10_000 });
  expect((await B('/' + g.ruta)).j.codigo).toBe('monto');
}, 30_000);

test('un gasto de un turno cerrado se corrige en el turno abierto, y un mes cerrado no se toca', async () => {
  const x = id();
  await P('/turnos/movimientos', { id: x, turno_id: turno, tipo: 'retiro', monto: 2000, motivo: 'Error', clase: 'gasto', categoria: 'luz', en: Date.now() });
  const e = (await G('/turnos/actual')).turno.totales;
  expect((await P(`/turnos/${turno}/cerrar`, { contado: e.efectivo, debito: 0, credito: 0, fondo: e.efectivo, nota: 'x', cierra_dia: false, en: Date.now() })).s).toBe(200);
  expect((await B(`/plata/gastos/${x}`)).j.codigo).toBe('turno');
  await abrir(e.efectivo);
  expect((await B(`/plata/gastos/${x}`)).s).toBe(200);
  expect((await G('/turnos/actual')).turno.totales.efectivo).toBe(e.efectivo + 2000);
  const k = await G('/contabilidad'), s = (c: string) => { const y = k.cuentas.find((z: any) => z.codigo === c); return y.debe - y.haber; };
  expect(s('1101')).toBe(e.efectivo + 2000);
  const viejo = id(), mes = mesMas(mesDe(hoy), -1);
  await P('/plata/gastos', { id: viejo, tipo: 'gasto', categoria: 'luz', detalle: 'Luz', monto: 1000, iva: 0, medio: 'banco', fijo_id: null, fecha: `${mes}-10` });
  await P('/contabilidad/mes', { mes, cerrado: true, motivo: '' });
  expect((await B(`/plata/gastos/${viejo}`)).j.codigo).toBe('mes_cerrado');
}, 20_000);

test('producto, categoría, proveedor y mermas', async () => {
  const otra = (await P('/categorias', { nombre: 'Prueba', margen: 20, dibujo: 'caja' })).j.id, antes = await foto(), pan = await nuevo('Pan', { categoria_id: otra, codigos: ['7801234'] });
  await P(`/productos/${pan}/ajuste`, { stock: 8, motivo: 'Stock inicial' });
  const con = await foto(), salida = async () => (await G('/inventario')).salidas[0];
  await P('/inventario/salidas', { id: id(), producto_id: pan, cantidad: 3, clase: 'merma', motivo: '' });
  const m = (await salida()).id;
  expect((await B(`/inventario/salidas/${m}`)).s).toBe(200);
  expect((await B(`/inventario/salidas/${m}`)).s).toBe(404);
  expect((await salida()).id).not.toBe(m);
  expect(await foto()).toEqual(con);
  expect((await B(`/categorias/${otra}`)).s).toBe(200);
  expect((await prod('Pan')).categoria_id).toBe(OTROS);
  expect((await B(`/categorias/${OTROS}`)).s).toBe(409);
  expect((await B(`/productos/${pan}`)).s).toBe(200);
  expect(await foto()).toEqual(antes);
  await nuevo('Pan', { codigos: ['7801234'] }); // el código quedó libre
  const prov = (await G('/proveedores'))[0].id;
  expect((await B(`/proveedores/${prov}`)).j.codigo).toBe('deuda');
  for (const k of await G('/compras')) expect((await B(`/compras/${k.id}`)).s).toBe(200);
  expect((await B(`/proveedores/${prov}`)).s).toBe(200);
  expect(await G('/proveedores')).toEqual([]);
  expect((await P('/compras', factura((await prod('Arroz')).id, '9', 12_000_000))).s).toBe(201);
  expect((await G('/proveedores')).map((p: any) => p.id)).toEqual([prov]); // vuelve solo al comprarle
}, 20_000);

test('personas, gasto fijo, vencimiento, cuenta y asiento', async () => {
  expect((await B('/usuarios/duena')).j.codigo).toBe('tu_cuenta');
  expect((await llamar('administrador', 'DELETE', '/usuarios/duena')).s).toBe(403);
  expect((await B('/usuarios/cajero')).s).toBe(200);
  expect((await llamar('cajero', 'GET', '/yo')).s).toBe(401);
  expect((await G('/usuarios')).some((u: any) => u.nombre === 'cajero')).toBe(false);
  const CLAVE = 'una frase larga de prueba';
  await env.DB.prepare("UPDATE usuarios SET clave = ? WHERE id = 'duena'").bind(await guardada(CLAVE)).run();
  expect((await P('/usuarios', { usuario: 'cajero', nombre: 'Otro', rol: 'cajero', mi_clave: CLAVE })).s).toBe(201);
  const fijo = (await P('/plata/fijos', { nombre: 'Luz', categoria: 'luz', monto: 1000, dia: 5, activo: true })).j.id;
  expect((await B(`/plata/fijos/${fijo}`)).s).toBe(200);
  expect((await G('/plata/gastos')).fijos).toEqual([]);
  const lote = id(); await P('/inventario/lotes', { id: lote, producto_id: (await prod('Arroz')).id, vence: hoy, cantidad: 1 });
  expect((await B(`/inventario/lotes/${lote}`)).s).toBe(200);
  expect((await G('/inventario')).lotes).toEqual([]);
  await llamar('duena', 'PUT', '/contabilidad/cuentas', { codigo: '5299', nombre: 'Prueba', tipo: 'gasto' });
  const antes = await foto(), a = id();
  expect((await P('/contabilidad/asientos', { id: a, fecha: hoy, glosa: 'Error', lineas: [{ cuenta: '1101', debe: 100, haber: 0 }, { cuenta: '3101', debe: 0, haber: 100 }] })).s).toBe(201);
  expect((await B(`/contabilidad/asientos/${a}`)).s).toBe(200);
  expect((await B(`/contabilidad/asientos/${a}`)).s).toBe(404);
  expect((await foto()).saldos).toEqual(antes.saldos);
  expect((await B('/contabilidad/cuentas/1101')).s).toBe(409);
  expect((await B('/contabilidad/cuentas/5299')).s).toBe(200);
}, 20_000);
