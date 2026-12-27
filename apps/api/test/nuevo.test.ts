// Fiado, planilla, impuesto adicional, ventas que suben tarde y anulaciones entre meses.
import { diaCL, mesDe, mesMas } from '#domain';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { nuevoToken, sha256 } from '../src/acceso';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno } from './entorno';

let env: Env, cerrar: () => Promise<void>, turno: string;
const O = 'http://localhost:8790', id = () => crypto.randomUUID(), sesiones: Record<string, string> = {}, D = 'duena', K = 'cajero', mes = mesDe(diaCL());
async function llamar(quien: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await app.request(`${O}/api/v1${ruta}`, { method: metodo, headers: { origin: O, cookie: sesiones[quien] }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }, env);
  return { s: r.status, j: await r.json<any>() };
}
const G = async (ruta: string, quien = D) => (await llamar(quien, 'GET', ruta)).j, P = (ruta: string, cuerpo: unknown = {}, quien = D) => llamar(quien, 'POST', ruta, cuerpo), B = (ruta: string) => llamar(D, 'DELETE', ruta);
const prod = async (nombre: string) => (await G('/productos')).productos.find((p: any) => p.nombre === nombre);
const vender = (p: any, medio: string, extra: any = {}, quien = K) => P('/ventas', { id: id(), turno_id: turno, en: Date.now(), lineas: [{ producto_id: p.id, nombre: p.nombre, cantidad: 1, precio: extra.precio ?? p.precio }], pagos: [{ medio, monto: extra.precio ?? p.precio }], ...extra }, quien);
const cuenta = async (codigo: string) => { const k = (await G('/contabilidad')).cuentas.find((x: any) => x.codigo === codigo); return k.debe - k.haber; };
const efectivo = async () => (await G('/turnos/actual')).turno.totales.efectivo;

beforeAll(async () => {
  const p = await entorno();
  env = p.env; cerrar = p.dispose;
  for (const rol of [D, K]) {
    const t = nuevoToken();
    await env.DB.batch([env.DB.prepare("INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?1, 'tienda', ?1, ?1, ?2, 0)").bind(rol === D ? D : '00000000-0000-4000-8000-0000000000aa', rol), env.DB.prepare("INSERT INTO sesiones VALUES (?, ?, '', 0, ?)").bind(await sha256(t), rol === D ? D : '00000000-0000-4000-8000-0000000000aa', Date.now() + 9e12)]);
    sesiones[rol] = `ml_sesion=${t}`;
  }
}, 60_000);
afterAll(() => cerrar());

test('planilla: crea productos y categorías, y subirla de nuevo no duplica', async () => {
  const lineas = [{ codigo: '0780001000017', nombre: 'Arroz', categoria: 'Abarrotes', precio: 1500, costo_m: 1_000_000, stock: 10 }, { codigo: '', nombre: 'Galletón', categoria: 'Colaciones', precio: 500, costo_m: 0, stock: 0 }, { codigo: '', nombre: 'arroz', categoria: '', precio: 9, costo_m: 0, stock: 0 }];
  expect((await P('/productos/importar', { lineas }, K)).s).toBe(403);
  expect((await P('/productos/importar', { lineas })).j).toEqual({ creados: 2, saltados: ['arroz'] });
  expect((await P('/productos/importar', { lineas })).j.creados).toBe(0);
  expect(await prod('Arroz')).toMatchObject({ stock: 10, precio: 1500, ultimo_costo: 1_000_000, codigos: ['780001000017'] });
  expect((await G('/catalogo')).categorias.filter((k: any) => k.nombre === 'Colaciones')).toHaveLength(1);
  // Lo que la tienda ya tenía es capital, no ganancia.
  expect([await cuenta('1105'), await cuenta('3101'), await cuenta('5102')]).toEqual([10_000, -10_000, 0]);
});
test('la caja puede partir con $0', async () => {
  turno = id();
  expect((await P('/turnos', { id: turno, inicial: 0, en: Date.now() }, K)).s).toBe(201);
});
test('fiado: la venta sube la deuda, el abono la baja y la caja cuadra', async () => {
  const arroz = await prod('Arroz'), ana = (await P('/clientes', { nombre: 'Ana', telefono: '912345678', acepta: true }, K)).j.id, debe = async () => (await G('/clientes?q=ana')).find((k: any) => k.id === ana).debe;
  expect((await vender(arroz, 'fiado')).s).toBe(400);
  const v = await vender(arroz, 'fiado', { cliente_id: ana });
  expect(v.s).toBe(201);
  await vender(arroz, 'fiado', { cliente_id: ana });
  expect([await debe(), await efectivo(), await cuenta('1107')]).toEqual([3000, 0, 3000]);
  expect((await G('/ventas?pendientes=1')).length).toBe(2);
  // Anular un fiado baja la deuda y no saca plata de la caja.
  await P(`/ventas/${v.j.id}/anular`, { motivo: 'error' });
  expect([await debe(), await efectivo()]).toEqual([1500, 0]);
  const abono = { id: id(), monto: 1000, medio: 'efectivo' };
  expect((await P(`/clientes/${ana}/abonos`, { ...abono, monto: 1501 }, K)).j.codigo).toBe('monto');
  expect((await P(`/clientes/${ana}/abonos`, abono, K)).s).toBe(201);
  expect((await P(`/clientes/${ana}/abonos`, abono, K)).s).toBe(200);
  await P(`/clientes/${ana}/abonos`, { id: id(), monto: 200, medio: 'transferencia' }, K);
  expect([await debe(), await efectivo(), await cuenta('1107'), await cuenta('1101'), await cuenta('1103'), await cuenta('4102')]).toEqual([300, 1000, 300, 1000, 200, 0]);
  expect((await G('/plata')).fiado).toBe(300);
  expect((await G('/clientes?deben=1', K))[0]).toMatchObject({ nombre: 'Ana', telefono: '•••5678' });
  expect((await B(`/clientes/${ana}`)).j.codigo).toBe('debe');
  // Borrar el abono devuelve la deuda y descuadra nada; dos veces no se puede.
  expect((await B(`/clientes/${ana}/abonos/${abono.id}`)).s).toBe(200);
  expect((await B(`/clientes/${ana}/abonos/${abono.id}`)).s).toBe(404);
  expect([await debe(), await efectivo(), await cuenta('1101')]).toEqual([1300, 0, 0]);
  expect((await G(`/clientes/${ana}/fiado`)).movimientos).toHaveLength(3);
});
test('venta que sube tarde: no cambia de fecha, queda anotada y otro no la sube sin permiso', async () => {
  const arroz = await prod('Arroz'), vieja = await vender(arroz, 'debito', { en: 1000 }), t = await env.DB.prepare('SELECT abierto_en x FROM turnos WHERE id = ?').bind(turno).first('x');
  expect(await env.DB.prepare('SELECT creada_en x FROM ventas WHERE id = ?').bind(vieja.j.id).first('x')).toBe(t);
  const cajero = '00000000-0000-4000-8000-0000000000aa', deOtro = await env.DB.prepare("SELECT id FROM usuarios WHERE rol = 'cajero'").first<string>('id');
  expect(deOtro).toBe(cajero);
  expect((await vender(arroz, 'debito', { vendedor_id: id() })).s).toBe(403);
  const r = await vender(arroz, 'debito', { vendedor_id: cajero }, D);
  expect(await env.DB.prepare('SELECT usuario_id x FROM ventas WHERE id = ?').bind(r.j.id).first('x')).toBe(cajero);
  expect((await G('/historial')).filter((h: any) => h.accion === 'venta_atrasada')).toHaveLength(1);
});
test('un precio que ya no rige hace días solo lo usa quien cambia precios', async () => {
  const arroz = await prod('Arroz');
  await P(`/productos/${arroz.id}/precio`, { precio: 1600 });
  expect((await vender(arroz, 'debito', { precio: 1500 })).s).toBe(201);
  await env.DB.prepare('UPDATE precios_historial SET creado_en = creado_en - 864000000 WHERE producto_id = ?').bind(arroz.id).run();
  expect((await vender(arroz, 'debito', { precio: 1500 })).j.codigo).toBe('precio');
  expect((await vender(arroz, 'debito', { precio: 1500 }, D)).s).toBe(201);
});
test('el impuesto adicional de las bebidas es parte del costo', async () => {
  const f = { id: id(), proveedor_id: null, proveedor: { nombre: 'Bebidas SA', rut: '' }, tipo: 'factura', folio: '1', fecha: diaCL(), vence: null, con_iva: false, total_impreso: 13_700,
    lineas: [{ producto_id: null, nuevo: { nombre: 'Bebida', categoria_id: '00000000-0000-4000-8000-000000000003', por_kilo: false, exento: false, codigos: [] }, texto: 'BEB', precio: 2000, n: 10, por_caja: 1, costo_m: 1_000_000, adicional: 180 }] };
  const antes = await cuenta('1105');
  expect((await P('/compras', f)).s).toBe(201); // 10.000 + 1.900 de IVA + 1.800 de adicional
  expect((await prod('Bebida')).ultimo_costo).toBe(1_180_000);
  expect((await cuenta('1105')) - antes).toBe(11_800);
  expect((await G(`/proveedores/${(await G('/proveedores'))[0].id}/equivalencias`))[0].adicional).toBe(180);
});
test('anular una venta de otro mes descuenta el IVA en el mes en que se anula', async () => {
  const pasado = mesMas(mes, -1), iva = async () => (await G('/plata')).impuestos.map((i: any) => i.ventas), antes = await iva();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO turnos (id, negocio_id, dia, numero, abierto_por, abierto_en, inicial, nota_apertura, cerrado_por, cerrado_en, contado, esperado, fondo, retiro) VALUES ('viejo', 'tienda', ?, 1, 'duena', 1, 0, '', 'duena', 2, 0, '{}', 0, 0)").bind(`${pasado}-10`),
    env.DB.prepare("INSERT INTO ventas VALUES ('vieja', 'tienda', 'viejo', 'duena', 1190, 1000, 190, 0, 0, NULL, NULL, 0, 1, 1)"), env.DB.prepare("INSERT INTO pagos VALUES ('vieja', 'debito', 1190)"),
  ]);
  expect(await iva()).toEqual([antes[0], antes[1] + 190]);
  expect((await Promise.all([P('/ventas/vieja/anular', { motivo: 'x' }), P('/ventas/vieja/anular', { motivo: 'x' })])).map((r) => r.s)).toEqual([200, 200]);
  expect(await iva()).toEqual([antes[0] - 190, antes[1] + 190]);
});
test('todas las boletas del día de una vez', async () => {
  expect((await G('/ventas?pendientes=1')).length).toBeGreaterThan(0);
  expect((await P('/ventas/boletas', {}, K)).j.marcadas).toBeGreaterThan(0);
  expect(await G('/ventas?pendientes=1')).toHaveLength(0);
});
test('el cajero no ve la lista de clientes ni los datos de impuestos', async () => {
  expect(await G('/clientes', K)).toEqual([]);
  expect((await G('/catalogo', K)).config).not.toHaveProperty('ppm');
  expect((await G('/catalogo')).config).toHaveProperty('ppm');
});
