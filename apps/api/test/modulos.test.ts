// Módulos de gestión, contra D1 y KV locales en memoria. Los números esperados están calculados a mano.
import { diaCL, mesDe, mesMas } from '#domain';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { nuevoToken, sha256 } from '../src/acceso';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno } from './entorno';

let env: Env, cerrar: () => Promise<void>, escuchan = 1;
const enviados: string[] = [], URL0 = 'http://localhost:8790', id = () => crypto.randomUUID(), hoy = diaCL(), mes = mesDe(hoy), cuentas: Record<string, string> = {};
async function llamar(quien: string | null, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await app.request(URL0 + '/api/v1' + ruta, { method: metodo, headers: { origin: URL0, cookie: quien ? cuentas[quien] : '' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }, env), json = (r.headers.get('content-type') ?? '').includes('json');
  return { s: r.status, j: json ? await r.json<any>() : null, t: json ? '' : new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(await r.arrayBuffer()) };
}
const D = 'duena', uno = <T = number>(sql: string, ...v: unknown[]) => env.DB.prepare(sql).bind(...v).first<T>('x');
const plata = async () => (await llamar(D, 'GET', '/plata')).j, conta = async (m = mes) => (await llamar(D, 'GET', '/contabilidad?mes=' + m)).j, efectivo = async () => (await llamar(D, 'GET', '/turnos/actual')).j.turno.totales.efectivo;
const saldo = (k: any, codigo: string) => { const x = k.cuentas.find((y: any) => y.codigo === codigo); return x.debe - x.haber; };
const prod = async (nombre: string) => (await llamar(D, 'GET', '/productos')).j.productos.find((p: any) => p.nombre === nombre);
let turno: string;
const vender = (lineas: any[], pagos: any[], extra = {}) => llamar(D, 'POST', '/ventas', { id: id(), turno_id: turno, en: Date.now(), lineas, pagos, ...extra });
const linea = (p: any, cantidad = 1) => ({ producto_id: p.id, nombre: p.nombre, cantidad, precio: p.precio });
const mov = (monto: number, clase: string | null, motivo = 'x', quien = D) => ({ quien, cuerpo: { id: id(), turno_id: turno, tipo: 'retiro', monto, motivo, clase, categoria: 'insumos', en: Date.now() } });

beforeAll(async () => {
  const p = await entorno();
  cerrar = p.dispose;
  // El canal en vivo no corre en esta prueba: se anota lo que recibiría.
  env = { ...p.env, CANAL: { idFromName: (x: string) => x, get: () => ({ fetch: async (u: string, i?: RequestInit) => { enviados.push(`${new URL(u).pathname} ${i?.body}`); return new Response(String(escuchan)); } }) } as unknown as DurableObjectNamespace };
  for (const rol of ['duena', 'administrador', 'cajero', 'contador']) {
    const t = nuevoToken();
    await env.DB.batch([env.DB.prepare('INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?, ?, ?, ?, ?, 0)').bind(rol, 'tienda', rol, rol, rol), env.DB.prepare('INSERT INTO sesiones VALUES (?, ?, ?, 0, ?)').bind(await sha256(t), rol, '', Date.now() + 9e12)]);
    cuentas[rol] = `ml_sesion=${t}`;
  }
}, 60_000);
afterAll(() => cerrar());

const cat = '00000000-0000-4000-8000-000000000002';
let factura: any;
test('compra en un paso: crea todo junto, una sola vez, o nada', async () => {
  const nuevo = (nombre: string, por_kilo: boolean, codigos: string[]) => ({ nombre, categoria_id: cat, por_kilo, exento: false, codigos });
  // Arroz: 1 caja de 12 a $12.000 neto. Queso: 2 kg a $5.000 neto. Neto 22.000, IVA 4.180.
  factura = { id: id(), proveedor_id: null, proveedor: { nombre: 'Central', rut: '76.123.456-7' }, tipo: 'factura', folio: '001', fecha: hoy, vence: hoy, con_iva: false, total_impreso: 26_180, lineas: [
    { producto_id: null, nuevo: nuevo('Arroz', false, ['0780000000004', '780000000004']), texto: 'ARROZ GR.2  1KG', precio: 1785, n: 1, por_caja: 12, costo_m: 12_000_000 },
    { producto_id: null, nuevo: nuevo('Queso', true, []), texto: 'QUESO', precio: 9990, n: 2000, por_caja: 1, costo_m: 5_000_000 }] };
  expect((await llamar(D, 'POST', '/compras', { ...factura, total_impreso: 26_000 })).j.codigo).toBe('diferencia');
  expect((await llamar(D, 'POST', '/compras', { ...factura, lineas: [factura.lineas[0], { ...factura.lineas[0], nuevo: nuevo('Otro', false, ['780000000004']) }], total_impreso: 28_560 })).j.codigo).toBe('codigo');
  expect(await uno('SELECT (SELECT count(*) FROM proveedores) + (SELECT count(*) FROM productos) + (SELECT count(*) FROM compras) x')).toBe(0);
  const dos = await Promise.all([llamar(D, 'POST', '/compras', factura), llamar(D, 'POST', '/compras', factura)]);
  expect(dos.every((r) => r.s < 300), JSON.stringify(dos.map((r) => r.j))).toBe(true);
  expect((await llamar(D, 'POST', '/compras', factura)).s).toBe(200);
  const [arroz, queso] = [await prod('Arroz'), await prod('Queso')];
  expect(arroz).toMatchObject({ stock: 12, precio: 1785, ultimo_costo: 1_000_000, codigos: ['780000000004'], por_caja: 12 });
  expect(queso).toMatchObject({ stock: 2000, precio: 9990, costo_prom: 5_000_000, por_kilo: true });
  const provs = (await llamar(D, 'GET', '/proveedores')).j;
  expect(provs).toMatchObject([{ nombre: 'Central', deuda: 26_180, compras: 1 }]);
  expect((await llamar(D, 'GET', `/proveedores/${provs[0].id}/equivalencias`)).j).toContainEqual({ texto: 'arroz gr.2  1kg', producto_id: arroz.id, por_caja: 12, adicional: 0 });
  expect(await uno('SELECT count(*) x FROM precios_historial')).toBe(2);
  // El mismo RUT escrito de otra forma es el mismo proveedor, y el precio nuevo queda en el historial.
  const f2 = { ...factura, id: id(), proveedor: { nombre: 'Central Ltda', rut: '761234567' }, folio: '2', total_impreso: 15_708, lineas: [{ producto_id: arroz.id, texto: 'ARROZ', precio: 1990, n: 1, por_caja: 12, costo_m: 13_200_000 }] };
  expect((await llamar(D, 'POST', '/compras', f2)).s).toBe(201);
  expect((await llamar(D, 'GET', '/proveedores')).j).toHaveLength(1);
  expect(await prod('Arroz')).toMatchObject({ stock: 24, precio: 1990, costo_prom: 1_050_000, ultimo_costo: 1_100_000, costo_anterior: 1_000_000 });
  expect((await llamar(D, 'POST', '/compras', { ...f2, id: id(), folio: '0002' })).j.codigo).toBe('repetida');
});

test('un día completo: la caja, Mi plata y la contabilidad dicen lo mismo', async () => {
  turno = id();
  expect((await llamar(D, 'POST', '/turnos', { id: turno, inicial: 50_000, en: Date.now() })).s).toBe(201);
  const arroz = await prod('Arroz');
  // 3 ventas: efectivo 1.990; débito 3.980; mixta 1.990 = 985 efectivo (se cobra 980) + 1.005 transferencia. Una más en efectivo se anula.
  expect((await vender([linea(arroz)], [{ medio: 'efectivo', monto: 1990 }])).s).toBe(201);
  await vender([linea(arroz, 2)], [{ medio: 'debito', monto: 3980 }]);
  await vender([linea(arroz)], [{ medio: 'efectivo', monto: 985 }, { medio: 'transferencia', monto: 1005 }]);
  const mala = (await vender([linea(arroz)], [{ medio: 'efectivo', monto: 1990 }])).j.id;
  expect((await llamar(D, 'POST', `/ventas/${mala}/anular`, { motivo: 'error' })).s).toBe(200);
  expect(await efectivo()).toBe(52_970);
  // Tres salidas, cada una mandada dos veces.
  for (const m of [mov(2000, 'gasto', 'Bolsas'), mov(5000, 'duena', 'Casa'), mov(10_000, 'guardado', 'Al sobre')]) for (const s of [201, 200]) expect((await llamar(m.quien, 'POST', '/turnos/movimientos', m.cuerpo)).s).toBe(s);
  await llamar(D, 'POST', '/turnos/movimientos', { ...mov(1, null).cuerpo, tipo: 'ingreso', monto: 3000, clase: 'gasto', motivo: 'Sencillo' });
  expect((await env.DB.prepare('SELECT tipo, monto, medio FROM gastos ORDER BY monto').all()).results).toEqual([{ tipo: 'gasto', monto: 2000, medio: 'caja' }, { tipo: 'duena', monto: 5000, medio: 'caja' }]);
  expect(await uno('SELECT count(*) || sum(monto) x FROM traspasos')).toBe('110000');
  // Pago de $6.180 de la primera factura con la caja, y $20.000 por banco.
  const pago = { id: id(), monto: 6180, medio: 'caja' };
  for (const s of [201, 200]) expect((await llamar(D, 'POST', `/compras/${factura.id}/pagos`, pago)).s).toBe(s);
  await llamar(D, 'POST', `/compras/${factura.id}/pagos`, { id: id(), monto: 20_000, medio: 'banco' });
  expect(await efectivo()).toBe(32_790);
  let k = await conta();
  expect(saldo(k, '1101')).toBe(32_790);
  expect((await plata()).datos).toMatchObject({ caja: 32_790, guardado: 10_000, banco: null, mp: null, por_llegar: 3980, deudas30: 15_708 });
  // Se cuentan $200 menos; quedan 30.000 y se guardan 2.590.
  const c = { contado: 32_590, debito: 3980, credito: 0, fondo: 30_000, cierra_dia: false, en: Date.now(), nota: 'Vuelto mal dado' };
  expect((await llamar(D, 'POST', `/turnos/${turno}/cerrar`, c)).s).toBe(200);
  k = await conta();
  expect([saldo(k, '1101'), saldo(k, '1102'), saldo(k, '1103'), saldo(k, '1104'), saldo(k, '2101'), saldo(k, '3101'), saldo(k, '3102')]).toEqual([30_000, 12_590, 1005 - 20_000, 3980, -15_708, -50_000, 5000]);
  for (const a of k.asientos) expect(a.lineas.reduce((s: number, l: any) => s + l.debe - l.haber, 0), a.glosa).toBe(0);
  expect(k.cuentas.reduce((s: number, x: any) => s + x.debe - x.haber, 0)).toBe(0);
  // Mercadería: 22.000 + 13.200 comprados, menos 4 arroces a 1.050.
  expect(saldo(k, '1105')).toBe(35_200 - 4200);
  expect(await plata()).toMatchObject({ datos: { caja: 30_000, guardado: 12_590 } });
});
test('una venta sin internet que sube después del cierre no descuadra la contabilidad', async () => {
  const arroz = await prod('Arroz'), en = (await uno('SELECT cerrado_en x FROM turnos WHERE id = ?', turno))! - 1;
  expect((await vender([linea(arroz)], [{ medio: 'efectivo', monto: 1990 }], { en })).s).toBe(201);
  expect(saldo(await conta(), '1101')).toBe(30_000);
  // Turno 2: se abre con 500 menos de lo que quedó.
  turno = id();
  await llamar(D, 'POST', '/turnos', { id: turno, inicial: 29_500, nota: 'faltaban', en: Date.now() });
  expect(saldo(await conta(), '1101')).toBe(29_500);
});

test('Mi plata: depósitos, saldos, fijos e impuestos con números a mano', async () => {
  expect((await llamar(D, 'POST', '/plata/depositos', { id: id(), monto: 12_591 })).j.codigo).toBe('monto');
  const dep = { id: id(), monto: 10_000 };
  await llamar(D, 'POST', '/plata/saldos', { cuenta: 'banco', monto: 100_000 });
  await llamar(D, 'POST', '/plata/saldos', { cuenta: 'mp', monto: 4000 });
  await new Promise((ok) => setTimeout(ok, 5));
  for (let i = 0; i < 2; i++) expect((await llamar(D, 'POST', '/plata/depositos', dep)).s).toBe(200);
  const fijo = (await llamar(D, 'POST', '/plata/fijos', { nombre: 'Arriendo', categoria: 'arriendo', monto: 300_000, dia: 5 })).j.id;
  await llamar(D, 'POST', '/plata/fijos', { nombre: 'Luz', categoria: 'luz', monto: 30_000, dia: 10 });
  const g = { tipo: 'gasto', categoria: 'arriendo', detalle: 'Arriendo', monto: 300_000, iva: 0, medio: 'banco', fijo_id: fijo, fecha: hoy };
  expect((await llamar(D, 'POST', '/plata/gastos', { ...g, id: id(), medio: 'guardado' })).j.codigo).toBe('monto');
  const luz = { ...g, id: id(), detalle: 'Aseo', monto: 1190, iva: 190, medio: 'guardado', fijo_id: null, categoria: 'otros' };
  for (const x of [{ ...g, id: id() }, luz]) expect((await llamar(D, 'POST', '/plata/gastos', x)).s).toBe(201);
  const x = await plata();
  // Ventas vivas: 5 arroces a 1.990 = 1.672 netos y 318 de IVA cada venta de uno; la de dos, 3.345 y 635.
  const netas = 1672 * 3 + 3345, iva = 318 * 3 + 635 - (4180 + 2508) - 190;
  expect(x.datos).toMatchObject({ caja: 29_500, guardado: 2590 - 1190, banco: 100_000 + 10_000 - 300_000, mp: 4000, por_llegar: 0, fijos_mes: 330_000, fijos_pendientes: 30_000, ventas_netas: netas, costo: 5250, gastos: 2000 + 300_000 + 1000 });
  expect(x.impuestos[0].iva).toBe(iva);
  expect(x).toMatchObject({ apartado: 0, disponible: 29_500 + 1400 - 190_000 + 4000, libre: 29_500 + 1400 - 190_000 + 4000 - 15_708 - 30_000, bruta: netas - 5250, utilidad: netas - 5250 - 303_000, duena: 5000 });
  // Margen (8.361 − 5.250) / 8.361 = 37,2%. Venta mínima: 330.000 / 0,37208… / 30 días.
  expect(x.margen).toBe(37.2);
  expect(x.minima).toBe(Math.round(330_000 / ((netas - 5250) / netas) / 30));
  expect(x.faltan).toEqual(['la tasa de PPM, que la da el contador']);
  await llamar(D, 'PUT', '/plata/impuestos', { mes: mesMas(mes, -1), remanente: 0, declarado: 7000, pagado: false });
  expect((await plata()).apartado).toBe(7000);
  await llamar(D, 'PUT', '/plata/impuestos', { mes: mesMas(mes, -1), remanente: 0, declarado: 7000, pagado: true });
  expect((await plata()).apartado).toBe(0);
  // Un gasto anulado devuelve la plata.
  expect((await llamar(D, 'DELETE', `/plata/gastos/${luz.id}`)).s).toBe(200);
  expect((await plata()).datos.guardado).toBe(2590);
  // Pagado con la caja desde Mi plata: sale una vez del cajón.
  const antes = await efectivo(), gc = { ...g, id: id(), monto: 700, medio: 'caja', fijo_id: null, detalle: 'Hielo' };
  for (const s of [201, 200]) expect((await llamar(D, 'POST', '/plata/gastos', gc)).s).toBe(s);
  expect(await efectivo()).toBe(antes - 700);
  expect(saldo(await conta(), '1101')).toBe(antes - 700);
  expect((await llamar(D, 'GET', '/plata/movimientos')).j.length).toBeGreaterThan(8);
  expect((await llamar(D, 'GET', '/plata/gastos')).j.fijos.map((f: any) => f.pagado)).toEqual([1, 0]);
});

test('puntos: ganar, canjear, anular y vencer, sin saldo negativo al usarlos', async () => {
  const conf = (await llamar(D, 'GET', '/catalogo')).j.config, arroz = await prod('Arroz');
  await llamar(D, 'PUT', '/config', { ...conf, puntos_activo: true, puntos_por: 100, puntos_min: 100, puntos_meses: 12 });
  const ana = { nombre: 'Ana', telefono: '+56 9 1234 5678', acepta: true }, cliente_id = (await llamar('cajero', 'POST', '/clientes', ana)).j.id;
  expect((await llamar(D, 'POST', '/clientes', { ...ana, acepta: false })).s).toBe(400);
  expect((await llamar(D, 'POST', '/clientes', { ...ana, telefono: '912345678' })).j.codigo).toBe('telefono');
  const puntos = async () => (await llamar(D, 'GET', '/clientes?q=9123')).j[0].puntos, venta = (total: number, extra = {}) => vender([linea(arroz)], [{ medio: 'debito', monto: total }], { cliente_id, ...extra });
  await venta(1990);
  expect(await puntos()).toBe(19);
  expect((await llamar('cajero', 'POST', `/clientes/${cliente_id}/puntos`, { puntos: 500, motivo: 'x' })).s).toBe(403);
  expect((await llamar(D, 'POST', `/clientes/${cliente_id}/puntos`, { puntos: -20, motivo: 'x' })).j.codigo).toBe('puntos');
  await llamar(D, 'POST', `/clientes/${cliente_id}/puntos`, { puntos: 181, motivo: 'Regalo' });
  expect((await venta(1940, { canje: 50 })).j.codigo).toBe('puntos'); // bajo el mínimo
  expect((await venta(1690, { canje: 300 })).j.codigo).toBe('puntos'); // más que el saldo
  const dos = await Promise.all([venta(1840, { canje: 150 }), venta(1840, { canje: 150 })]);
  expect(dos.map((r) => r.s).sort()).toEqual([201, 409]);
  expect(await puntos()).toBe(200 - 150 + 18);
  const v = dos.find((r) => r.s === 201)!.j.id;
  expect(await uno('SELECT sum(total) x FROM venta_lineas WHERE venta_id = ?', v)).toBe(1840);
  for (let i = 0; i < 2; i++) await llamar(D, 'POST', `/ventas/${v}/anular`, { motivo: 'x' });
  expect(await puntos()).toBe(200);
  expect((await llamar(D, 'GET', '/clientes/resumen')).j).toMatchObject({ por_canjear: 200, activo: true });
  // 20 puntos ganados hace 13 meses: vencen una vez y no tocan los nuevos.
  await env.DB.prepare("INSERT INTO puntos (cliente_id, tipo, puntos, creado_en) VALUES (?, 'gana', 20, ?)").bind(cliente_id, Date.now() - 400 * 864e5).run();
  for (let i = 0; i < 2; i++) await llamar(D, 'GET', `/clientes/${cliente_id}`);
  expect(await puntos()).toBe(200);
  expect((await llamar(D, 'DELETE', `/clientes/${cliente_id}`)).s).toBe(200);
  expect(await uno('SELECT nombre || coalesce(telefono, 0) x FROM clientes')).toBe('Eliminado0');
});

test('inventario: conteo, merma y vencimientos mueven stock y costo', async () => {
  const arroz = await prod('Arroz'), queso = await prod('Queso'), merc = saldo(await conta(), '1105');
  expect((await llamar(D, 'POST', '/inventario/conteo', { lineas: [{ producto_id: arroz.id, contado: arroz.stock - 2 }, { producto_id: queso.id, contado: 2000 }] })).s).toBe(200);
  expect((await prod('Arroz')).stock).toBe(arroz.stock - 2);
  await llamar(D, 'POST', '/inventario/salidas', { id: id(), producto_id: queso.id, cantidad: 500, clase: 'merma', motivo: 'Se echó a perder' });
  expect((await prod('Queso')).stock).toBe(1500);
  const i = (await llamar(D, 'GET', '/inventario')).j.salidas;
  expect(i).toMatchObject([{ clase: 'merma', cantidad: -500, costo: 2500 }, { clase: 'conteo', cantidad: -2, costo: 2100 }]);
  expect(saldo(await conta(), '1105')).toBe(merc - 4600);
  expect((await plata()).datos.mermas).toBe(2500);
  const rep = { id: id(), producto_id: queso.id, cantidad: 1, clase: 'merma', motivo: 'dos veces' }, stock = async () => (await env.DB.prepare('SELECT stock FROM productos WHERE id = ?').bind(queso.id).first<number>('stock'))!, antes = await stock();
  await llamar(D, 'POST', '/inventario/salidas', rep); await llamar(D, 'POST', '/inventario/salidas', rep); expect(await stock()).toBe(antes - 1);
  expect((await llamar(D, 'POST', '/inventario/salidas', { id: id(), producto_id: id(), cantidad: 1, clase: 'merma', motivo: '' })).s).toBe(404);
  expect((await llamar(D, 'POST', '/inventario/lotes', { id: id(), producto_id: queso.id, vence: hoy, cantidad: 1000 })).s).toBe(201);
});

test('para la casa: queda quién lo sacó, baja el stock una sola vez y el cajero no ve costos', async () => {
  const arroz = await prod('Arroz'), queso = await prod('Queso'), antes = (await plata()).datos.mermas, C = { id: id(), persona: 'Pedro', motivo: 'Almuerzo', lineas: [{ producto_id: arroz.id, cantidad: 2 }, { producto_id: queso.id, cantidad: 500 }] };
  expect((await llamar(null, 'POST', '/casa', C)).s).toBe(401);
  expect((await llamar(D, 'POST', '/casa', { ...C, persona: ' ' })).s).toBe(400);
  expect((await llamar(D, 'POST', '/casa', { ...C, lineas: [C.lineas[0], C.lineas[0]] })).s).toBe(400);
  expect((await llamar(D, 'POST', '/casa', { ...C, lineas: [C.lineas[0], { producto_id: id(), cantidad: 1 }] })).s).toBe(404);
  expect((await prod('Arroz')).stock).toBe(arroz.stock);
  for (let i = 0; i < 2; i++) expect((await llamar('cajero', 'POST', '/casa', C)).s).toBe(201);
  expect([(await prod('Arroz')).stock, (await prod('Queso')).stock]).toEqual([arroz.stock - 2, queso.stock - 500]);
  const v = (await llamar(D, 'GET', '/casa')).j, suyo = v.salidas.filter((x: any) => x.persona === 'Pedro');
  expect(v.personas).toContain('Pedro');
  expect(suyo).toMatchObject([{ nombre: 'Queso', cantidad: -500, motivo: 'Almuerzo' }, { nombre: 'Arroz', cantidad: -2 }]);
  expect((await plata()).datos.mermas).toBe(antes + suyo[0].costo + suyo[1].costo);
  expect((await llamar('cajero', 'GET', '/casa')).j.salidas[0]).not.toHaveProperty('costo');
  expect((await llamar(D, 'GET', '/casa?mes=2020-01')).j.salidas).toEqual([]);
  expect((await llamar('cajero', 'DELETE', '/inventario/salidas/' + suyo[1].id)).s).toBe(403);
  for (const x of suyo) expect((await llamar(D, 'DELETE', '/inventario/salidas/' + x.id)).s).toBe(200);
  expect((await llamar(D, 'GET', '/casa')).j.salidas.filter((x: any) => x.persona === 'Pedro')).toEqual([]);
  expect([(await prod('Arroz')).stock, (await prod('Queso')).stock, (await plata()).datos.mermas]).toEqual([arroz.stock, queso.stock, antes]);
});

test('sin factura: el IVA pasa al costo y el informe dice cuánto se pierde', async () => {
  const cat = (await llamar(D, 'GET', '/productos')).j.categorias[0].id, P = { nombre: 'Queso de campo', categoria_id: cat, por_kilo: false, exento: false, precio: 2500, margen: null, favorito: false, stock_min: 0, codigos: [] }, iva = async () => (await llamar(D, 'GET', '/reportes/iva')).j, antes = await iva(), credito = (await conta()).cuentas.find((x: any) => x.codigo === '1106');
  const x = (await llamar(D, 'POST', '/productos', { ...P, costo_m: 1_190_000, documento: 'nada' })).j.id;
  await llamar(D, 'POST', `/productos/${x}/ajuste`, { stock: 10, motivo: 'Stock inicial' });
  expect((await iva()).productos.find((y: any) => y.id === x)).toMatchObject({ documento: 'nada', costo: 1190, iva: 190, iva_stock: 1900 });
  // Una versión anterior de la página no manda el dato: no se borra.
  await llamar(D, 'PUT', `/productos/${x}`, P); expect((await prod(P.nombre)).documento).toBe('nada');
  const compra = (tipo: string, extra = {}) => ({ id: id(), proveedor_id: null, proveedor: { nombre: 'Feria' }, tipo, folio: '', fecha: hoy, vence: null, con_iva: true, total_impreso: 11900, lineas: [{ producto_id: x, texto: '', n: 10, por_caja: 1, costo_m: 1_190_000 }], ...extra });
  expect((await llamar(D, 'POST', '/compras', compra('boleta'))).j.codigo).toBe('folio');
  const a = compra('nada'), b = compra('nada');
  for (const k of [a, b]) expect((await llamar(D, 'POST', '/compras', k)).s).toBe(201);
  let r = await iva();
  expect(r.compras.length).toBe(antes.compras.length + 2);
  expect(r.compras.find((k: any) => k.id === a.id)).toMatchObject({ proveedor: 'Feria', tipo: 'nada', total: 11900, iva_perdido: 1900 });
  expect((await conta()).cuentas.find((y: any) => y.codigo === '1106')).toEqual(credito);
  expect((await llamar(D, 'GET', '/compras/' + a.id)).j.tipo).toBe('nada');
  expect((await llamar(D, 'GET', '/reportes/csv?tipo=iva&mes=' + mes)).t).toContain('Feria;Sin documento;11900;1900');
  const f = compra('factura', { folio: '77' }); expect((await llamar(D, 'POST', '/compras', f)).s).toBe(201);
  expect(await prod(P.nombre)).toMatchObject({ documento: 'factura', ultimo_costo: 1_000_000 });
  expect((await iva()).productos.some((y: any) => y.id === x)).toBe(false);
  await llamar(D, 'DELETE', '/compras/' + f.id); expect(await prod(P.nombre)).toMatchObject({ documento: 'nada', ultimo_costo: 1_190_000 });
  for (const k of [a, b]) await llamar(D, 'DELETE', '/compras/' + k.id);
  await llamar(D, 'DELETE', '/productos/' + x); r = await iva();
  expect([r.compras.length, r.productos.length]).toEqual([antes.compras.length, antes.productos.length]);
  expect((await llamar('cajero', 'GET', '/reportes/iva')).s).toBe(403);
});

test('pedidos y sugerencias: se calculan, se esconden y se cierran al comprar', async () => {
  const arroz = await prod('Arroz'), queso = await prod('Queso'), prov = (await llamar(D, 'GET', '/proveedores')).j[0].id, ped = async () => (await llamar(D, 'GET', '/pedidos')).j, sug = async () => (await llamar(D, 'GET', '/sugerencias')).j;
  await env.DB.prepare('UPDATE productos SET stock_min = 20 WHERE id = ?').bind(arroz.id).run();
  let p = await ped();
  // Con pocos días de historia: 2 × 20 − lo que queda, en cajas de 12.
  expect(p.conoce).toBe(false);
  expect(p.sugeridos.find((x: any) => x.id === arroz.id).pedir).toBe(Math.ceil((40 - arroz.stock) / 12) * 12);
  const s = await sug(), vence = s.lista.find((x: any) => x.clave.startsWith('vence:'));
  expect(s.lista.length).toBeLessThanOrEqual(3);
  expect(vence).toMatchObject({ nivel: 'r', monto: 5000 });
  expect(s.lista.some((x: any) => x.clave === `reponer:${arroz.id}`)).toBe(true);
  await llamar(D, 'POST', '/sugerencias', { clave: vence.clave, estado: 'despues' });
  expect((await sug()).lista.some((x: any) => x.clave === vence.clave)).toBe(false);
  // Bajo el costo: aparece como urgente y propone un precio con el margen de la categoría (5.000 / 0,7 × 1,19).
  await llamar(D, 'POST', `/productos/${queso.id}/precio`, { precio: 3000 });
  expect((await sug()).lista.find((x: any) => x.clave.startsWith('perdida:'))).toMatchObject({ nivel: 'r', precio: { id: queso.id, valor: 8500 } });
  await llamar(D, 'POST', '/pedidos', { id: id(), proveedor_id: prov, lineas: [{ producto_id: arroz.id, cantidad: 36 }] });
  p = await ped();
  expect(p.abiertos).toHaveLength(1);
  expect(p.sugeridos.find((x: any) => x.id === arroz.id).pedir).toBe(0);
  expect((await llamar(D, 'POST', '/compras', { ...factura, id: id(), proveedor: null, proveedor_id: prov, folio: '3', total_impreso: 14_280, lineas: [{ producto_id: arroz.id, n: 1, por_caja: 12, costo_m: 12_000_000 }] })).s).toBe(201);
  expect((await ped()).abiertos).toHaveLength(0);
  // Con 28 días de ventas ya no depende del mínimo: 1 al día × (2 + 7 + 2) días.
  await env.DB.prepare('INSERT INTO turnos (id, negocio_id, dia, numero, abierto_por, abierto_en, inicial, fondo_anterior, nota_apertura, cerrado_por, cerrado_en, contado, esperado, fondo, retiro, debito, credito) VALUES (?, ?, ?, 9, ?, 1, 1, 1, ?, ?, 2, 1, ?, 1, 0, 0, 0)').bind('viejo', 'tienda', '2020-01-01', D, '', D, '{"efectivo":1}').run();
  const n = (await env.DB.prepare('SELECT coalesce(sum(cantidad), 0) x FROM venta_lineas l LEFT JOIN anulaciones a ON a.venta_id = l.venta_id WHERE producto_id = ? AND a.venta_id IS NULL').bind(arroz.id).first<number>('x'))!;
  await env.DB.batch([env.DB.prepare('INSERT INTO ventas VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, NULL, NULL, 0, ?, 0)').bind('va', 'tienda', 'viejo', D, Date.now() - 27.5 * 864e5), env.DB.prepare('INSERT INTO venta_lineas VALUES (?, 0, ?, ?, ?, 0, 1, 0, 0, 0)').bind('va', arroz.id, 'Arroz', 28 - n)]);
  const q = (await ped()), a = q.sugeridos.find((x: any) => x.id === arroz.id);
  expect(q.conoce).toBe(true);
  expect(a.diario).toBe(1);
  expect(a.pedir).toBe(Math.max(0, Math.ceil((11 - a.stock) / 12) * 12));
});

test('reportes y CSV: suman, y una fórmula queda como texto', async () => {
  const total = 1000;
  await vender([{ producto_id: null, nombre: '=1+1', cantidad: 1, precio: total }], [{ medio: 'debito', monto: total }]);
  const m = mov(100, 'gasto', '=HYPERLINK("http://x";"y")');
  await llamar(D, 'POST', '/turnos/movimientos', m.cuerpo);
  const r = (await llamar('contador', 'GET', `/reportes?desde=${hoy}&hasta=${hoy}`)).j;
  expect(r.resumen.total).toBe(r.dias[0].total);
  expect(r.medios.reduce((s: number, x: any) => s + x.monto, 0)).toBe(r.resumen.total);
  expect(r.horas.reduce((s: number, x: any) => s + x.total, 0)).toBe(r.resumen.total);
  expect(r.resumen.anuladas).toBe(2);
  const csv = await llamar('contador', 'GET', `/reportes/csv?tipo=gastos&mes=${mes}`);
  expect(csv.t.charCodeAt(0)).toBe(0xfeff);
  expect(csv.t).toContain(`"'=HYPERLINK(""http://x"";""y"")"`);
  for (const t of ['ventas', 'compras', 'asientos']) expect((await llamar('contador', 'GET', `/reportes/csv?tipo=${t}&mes=${mes}`)).t.split('\r\n').length).toBeGreaterThan(2);
  expect((await llamar(D, 'GET', '/reportes/metas')).j).toMatchObject({ hoy: r.resumen.total });
});

test('permisos por rol', async () => {
  const g = { id: id(), tipo: 'gasto', categoria: 'otros', detalle: '', monto: 1, iva: 0, medio: 'banco', fecha: hoy };
  for (const ruta of ['/plata', '/plata/gastos', '/inventario', '/pedidos', '/sugerencias', '/reportes', '/reportes/csv', '/contabilidad', '/proveedores', '/clientes/resumen']) expect((await llamar('cajero', 'GET', ruta)).s, ruta).toBe(403);
  expect((await llamar('cajero', 'GET', '/clientes')).s).toBe(200);
  expect((await llamar('cajero', 'POST', '/turnos/movimientos', mov(1, 'duena').cuerpo)).s).toBe(403);
  expect((await llamar('cajero', 'POST', '/turnos/movimientos', mov(1, 'gasto').cuerpo)).s).toBe(201);
  for (const ruta of ['/plata', '/reportes', '/contabilidad']) expect((await llamar('contador', 'GET', ruta)).s, ruta).toBe(200);
  for (const [ruta, b] of [['/plata/gastos', g], ['/plata/saldos', { cuenta: 'banco', monto: 1 }], ['/plata/depositos', { id: id(), monto: 1 }], ['/compras', factura], ['/inventario/conteo', {}], ['/pedidos', {}], ['/sugerencias', {}], ['/clientes', {}], ['/escaner', {}], ['/ventas', {}]] as const) expect((await llamar('contador', 'POST', ruta, b)).s, ruta).toBe(403);
  expect((await llamar('administrador', 'GET', '/contabilidad')).s).toBe(403);
});

test('contabilidad: asiento manual cuadrado y mes cerrado', async () => {
  const pasado = mesMas(mes, -1), a = { id: id(), fecha: `${pasado}-15`, glosa: 'Aporte', lineas: [{ cuenta: '1103', debe: 500, haber: 0 }, { cuenta: '3101', debe: 0, haber: 500 }] };
  expect((await llamar('contador', 'POST', '/contabilidad/asientos', { ...a, lineas: [a.lineas[0], { ...a.lineas[1], haber: 400 }] })).s).toBe(400);
  expect((await llamar('contador', 'POST', '/contabilidad/asientos', { ...a, lineas: [a.lineas[0], { ...a.lineas[1], cuenta: '9999' }] })).j.codigo).toBe('cuenta');
  for (let i = 0; i < 2; i++) expect((await llamar('contador', 'POST', '/contabilidad/asientos', a)).s).toBe(201);
  expect((await conta(pasado)).asientos).toHaveLength(1);
  expect((await llamar(D, 'POST', '/contabilidad/mes', { mes, cerrado: true })).j.codigo).toBe('mes');
  expect((await llamar('contador', 'POST', '/contabilidad/mes', { mes: pasado, cerrado: true })).s).toBe(200);
  expect((await conta(pasado)).cerrado).toBe(true);
  expect((await llamar(D, 'POST', '/contabilidad/asientos', { ...a, id: id() })).j.codigo).toBe('mes_cerrado');
  expect((await llamar(D, 'POST', '/plata/gastos', { id: id(), tipo: 'gasto', categoria: 'otros', detalle: '', monto: 1, iva: 0, medio: 'banco', fecha: a.fecha })).j.codigo).toBe('mes_cerrado');
  expect((await llamar(D, 'POST', '/compras', { ...factura, id: id(), proveedor: { nombre: 'Otro' }, fecha: a.fecha })).j.codigo).toBe('mes_cerrado');
  expect((await llamar(D, 'PUT', '/plata/impuestos', { mes: pasado, remanente: 0, declarado: 7000, pagado: true })).s).toBe(200); // anotar lo que confirmó el contador sí se puede
  expect((await llamar(D, 'POST', '/contabilidad/mes', { mes: pasado, cerrado: false })).j.codigo).toBe('motivo');
  expect((await llamar(D, 'POST', '/contabilidad/mes', { mes: pasado, cerrado: false, motivo: 'Faltó una boleta' })).s).toBe(200);
  await llamar('contador', 'PUT', '/contabilidad/cuentas', { codigo: '1201', nombre: 'Muebles', tipo: 'activo' });
  const k = await conta();
  expect(k.cuentas.some((x: any) => x.codigo === '1201')).toBe(true);
  expect(k.cuentas.reduce((s: number, x: any) => s + x.debe - x.haber, 0)).toBe(0);
  expect(saldo(k, '1101')).toBe(await efectivo());
});

test('celular lector: código de un uso, llave propia y solo para su dueño', async () => {
  const { id: v, url } = (await llamar('cajero', 'POST', '/escaner')).j, codigo = url.split('escaner=')[1];
  expect((await llamar('cajero', 'GET', '/escaner/' + v)).j.listo).toBe(false);
  expect((await llamar(D, 'GET', '/escaner/' + v)).s).toBe(404);
  expect((await llamar(D, 'DELETE', '/escaner/' + v)).s).toBe(404);
  const { llave } = (await llamar(null, 'POST', '/celular/vincular', { codigo })).j;
  expect((await llamar(null, 'POST', '/celular/vincular', { codigo })).j.codigo).toBe('enlace');
  expect((await llamar('cajero', 'GET', '/escaner/' + v)).j.listo).toBe(true);
  // Un UPC leído con cero adelante es el mismo producto.
  expect((await llamar(null, 'POST', '/celular/leer', { llave, codigo: '0780000000004' })).j).toEqual({ nombre: 'Arroz' });
  expect(enviados.at(-1)).toBe('/enviar {"codigo":"780000000004"}');
  expect((await llamar(null, 'POST', '/celular/leer', { llave, codigo: '999' })).j).toEqual({ nombre: null });
  expect((await llamar(null, 'POST', '/celular/leer', { llave: codigo, codigo: '999' })).s).toBe(401);
  escuchan = 0;
  expect((await llamar(null, 'POST', '/celular/leer', { llave, codigo: '999' })).j.codigo).toBe('caja');
  escuchan = 1;
  const otro = (await llamar('cajero', 'POST', '/escaner')).j.url.split('escaner=')[1];
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 6e4 + 1 });
  try {
    expect((await llamar(null, 'POST', '/celular/vincular', { codigo: otro })).j.codigo).toBe('enlace');
    vi.setSystemTime(Date.now() + 12 * 36e5);
    expect((await llamar(null, 'POST', '/celular/leer', { llave, codigo: '999' })).s).toBe(401);
  } finally { vi.useRealTimers(); }
  expect((await llamar('cajero', 'DELETE', '/escaner/' + v)).s).toBe(200);
  expect((await llamar(null, 'POST', '/celular/leer', { llave, codigo: '999' })).s).toBe(401);
});
