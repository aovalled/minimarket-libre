// Anular solo una parte: caja, stock, puntos, IVA, reportes y contabilidad deben quedar como si se hubiera vendido el resto.
import { diaCL, mesDe } from '#domain';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { nuevoToken, sha256 } from '../src/acceso';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno } from './entorno';

let env: Env, cerrar: () => Promise<void>, turno = '', leche: any, tomate: any, cliente_id = '';
const U = 'http://localhost:8790', id = () => crypto.randomUUID(), hoy = diaCL(), cuentas: Record<string, string> = {};
async function llamar(quien: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await app.request(U + '/api/v1' + ruta, { method: metodo, headers: { origin: U, cookie: cuentas[quien] ?? '' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }, env);
  return { s: r.status, j: (r.headers.get('content-type') ?? '').includes('json') ? await r.json<any>() : null, r };
}
const G = (ruta: string) => llamar('duena', 'GET', ruta).then((r) => r.j), P = (ruta: string, cuerpo: unknown, quien = 'duena') => llamar(quien, 'POST', ruta, cuerpo);
const vender = (lineas: any[], pagos: any[], extra = {}) => P('/ventas', { id: id(), turno_id: turno, en: Date.now(), lineas, pagos, ...extra });
const linea = (p: any, cantidad: number) => ({ producto_id: p.id, nombre: p.nombre, cantidad, precio: p.precio });
const devolver = (v: string, lineas: [number, number][], medio = 'efectivo', x = id(), quien = 'duena') => P(`/ventas/${v}/devolver`, { id: x, motivo: 'Venía malo', medio, lineas: lineas.map(([n, cantidad]) => ({ n, cantidad })) }, quien);
const totales = async () => (await G('/turnos/actual')).turno.totales, stock = async (n: string) => (await G('/productos')).productos.find((p: any) => p.nombre === n).stock, puntos = async () => (await G('/clientes?q=9123'))[0].puntos;

beforeAll(async () => {
  const p = await entorno();
  env = p.env; cerrar = p.dispose;
  for (const [u, rol] of [['duena', 'duena'], ['cajero', 'cajero']]) {
    const t = nuevoToken();
    await env.DB.batch([env.DB.prepare("INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?, 'tienda', ?, ?, ?, 0)").bind(u, u, u, rol), env.DB.prepare('INSERT INTO invitaciones VALUES (?, ?, ?, NULL)').bind(await sha256(t), u, Date.now() + 1e6)]);
    const { r } = await llamar('', 'POST', '/auth/clave', { token: t, clave: 'una frase larga de prueba' });
    cuentas[u] = (r.headers as any).getSetCookie().map((c: string) => c.split(';')[0]).join('; ');
  }
  const { categorias, config } = await G('/catalogo'), nuevo = (nombre: string, precio: number, por_kilo: boolean) => P('/productos', { nombre, categoria_id: categorias[0].id, por_kilo, exento: false, precio, margen: null, favorito: false, stock_min: 0, codigos: [] });
  await nuevo('Leche', 1190, false); await nuevo('Tomate', 1490, true);
  expect((await llamar('duena', 'PUT', '/config', { ...config, puntos_activo: true, puntos_min: 10 })).s).toBe(200);
  const ps = (await G('/productos')).productos; leche = ps.find((x: any) => x.nombre === 'Leche'); tomate = ps.find((x: any) => x.nombre === 'Tomate');
  await env.DB.prepare('UPDATE productos SET costo_prom = 700000').run();
  await P('/clientes', { nombre: 'Rosa', telefono: '912345678', acepta: true }); cliente_id = (await G('/clientes'))[0].id;
  turno = id(); await P('/turnos', { id: turno, inicial: 50000, en: Date.now() });
}, 60_000);
afterAll(() => cerrar());

test('devolver 1 de 3: caja con redondeo, stock, puntos, IVA, reportes y contabilidad', async () => {
  // 3 x 1.190 = 3.570 en efectivo. Quedan 2: 2.380, neto 2.000, IVA 380, costo 1.400, 23 puntos.
  const v = (await vender([linea(leche, 3)], [{ medio: 'efectivo', monto: 3570 }], { cliente_id })).j.id;
  expect(await puntos()).toBe(35);
  expect((await devolver(v, [[0, 1]], 'efectivo', id(), 'cajero')).s).toBe(403);
  const x = id();
  expect((await devolver(v, [[0, 1]], 'efectivo', x)).s).toBe(201);
  expect((await devolver(v, [[0, 1]], 'efectivo', x)).s).toBe(200); // reintento: no devuelve dos veces
  expect((await totales()).efectivo).toBe(50000 + 3570 - 1190);
  expect(await stock('Leche')).toBe(-2);
  expect(await puntos()).toBe(23);
  expect((await G('/inicio')).ventas).toEqual({ n: 1, total: 2380 });
  expect((await G('/inicio')).ganancia.gana).toBe(600);
  const r = await G(`/reportes?desde=${hoy}&hasta=${hoy}`);
  expect(r.resumen).toMatchObject({ n: 1, total: 2380, neto: 2000, iva: 380, costo: 1400 });
  expect(r.productos[0]).toMatchObject({ cantidad: 2, total: 2380 });
  expect((await G('/ventas'))[0]).toMatchObject({ total: 3570, devuelto: 1190, anulada: null });
  const k = await G('/contabilidad?mes=' + mesDe(hoy)), s = (c: string) => { const y = k.cuentas.find((z: any) => z.codigo === c); return y.debe - y.haber; };
  expect([s('1101'), s('4101'), s('2102'), s('5101')]).toEqual([52380, -2000, -380, 1400]);
  // Después de una parte ya no se puede anular entera, ni devolver más de lo que queda.
  expect((await P(`/ventas/${v}/anular`, { motivo: 'x' })).j.codigo).toBe('devuelto');
  expect((await devolver(v, [[0, 3]])).j.codigo).toBe('cantidad');
  const dos = await Promise.all([devolver(v, [[0, 2]]), devolver(v, [[0, 2]])]);
  expect(dos.map((y) => y.s).filter((y) => y === 201)).toHaveLength(1);
  expect(await totales()).toMatchObject({ efectivo: 50000, ventas_efectivo: 0 });
  expect([await puntos(), await stock('Leche')]).toEqual([0, 0]);
  expect((await G('/inicio')).ventas).toEqual({ n: 0, total: 0 });
  expect((await G('/ventas?pendientes=1'))).toEqual([]);
});
test('pago mixto y por kilo: sale del medio elegido, y con tarjeta se puede devolver en efectivo', async () => {
  // 700 g de tomate = 1.043 y 1 leche = 1.190.
  const v = (await vender([linea(tomate, 700), linea(leche, 1)], [{ medio: 'debito', monto: 1000 }, { medio: 'efectivo', monto: 1233 }])).j.id, antes = await totales();
  expect(antes).toMatchObject({ debito: 1000, efectivo: 51230 });
  await devolver(v, [[0, 700]], 'debito'); // 1.000 por débito y 43 en efectivo, que se redondea a 40
  expect(await totales()).toMatchObject({ debito: 0, efectivo: 51190 });
  const w = (await vender([linea(leche, 2)], [{ medio: 'credito', monto: 2380 }])).j.id;
  await devolver(w, [[0, 1]], 'efectivo');
  expect(await totales()).toMatchObject({ credito: 2380, efectivo: 50000 });
  for (const a of (await G('/contabilidad?mes=' + mesDe(hoy))).asientos) expect(a.lineas.reduce((s: number, l: any) => s + l.debe - l.haber, 0)).toBe(0);
});
test('una venta con puntos canjeados devuelve los puntos en proporción', async () => {
  await P(`/clientes/${cliente_id}/puntos`, { puntos: 180, motivo: 'Regalo' });
  // 2.380 − 180 = 2.200: gana 22. Al devolver la mitad quedan 11 ganados y 90 usados.
  const v = (await vender([linea(leche, 2)], [{ medio: 'debito', monto: 2200 }], { cliente_id, canje: 180 })).j.id;
  expect(await puntos()).toBe(22);
  await devolver(v, [[0, 1]], 'debito');
  expect(await puntos()).toBe(180 - 90 + 11);
  await devolver(v, [[0, 1]], 'debito');
  expect(await puntos()).toBe(180);
});
