import { EstadoSugerencia } from '#contracts';
import { NOMBRE_DOCUMENTO, NOMBRE_MEDIO, costoLinea, diaCL, diasDelMes, ivaPerdido, mesDe, neto, precioPropuesto, type Documento, type Medio } from '#domain';
import { Hono } from 'hono';
import { exige, validar, type App, type C } from './base';
import { asientosDelMes } from './contabilidad';
import { leerConfig } from './gestion';
import { pedirDe, ritmo } from './inventario';
import { VIVAS, VIVAS_EN, calcularPlata } from './plata';

const pesos = (n: number) => '$' + Math.round(n).toLocaleString('es-CL');
type Sugerencia = { clave: string; nivel: 'r' | 'w'; que: string; porque: string; monto: number; ir: string; accion: string; precio?: { id: string; valor: number } };
/** Reglas sobre los datos de la tienda. Cada una exige información suficiente; si no la hay, no aparece. */
async function calcular(c: C): Promise<{ conoce: boolean; lista: Sugerencia[] }> {
  const n = c.get('yo').negocio_id, db = c.env.DB, hoy = diaCL(), ahora = Date.now(), r = await ritmo(c), s: Sugerencia[] = [], estrellas = new Set([...r.productos].sort((a, b) => b.plata - a.plata).slice(0, 20).filter((p) => p.plata > 0).map((p) => p.id));
  for (const p of r.productos) {
    const costo = p.ultimo_costo / 1000, sin = neto(p.precio, !!p.exento), mensual = (r.conoce ? p.diario * 30 : 0) / (p.por_kilo ? 1000 : 1), sugerido = p.ultimo_costo ? precioPropuesto(p.ultimo_costo, p.margen, !!p.exento) : 0, ir = `productos/${p.id}`, precio = { id: p.id, valor: sugerido };
    if (p.ultimo_costo && sin < costo) s.push({ clave: `perdida:${p.id}:${p.precio}`, nivel: 'r', que: `Vendes ${p.nombre} con pérdida`, porque: `Te cuesta ${pesos(costo)} sin IVA y lo vendes a ${pesos(sin)} sin IVA.`, monto: Math.max(1, (costo - sin) * Math.max(1, mensual)), ir, accion: `Subir a ${pesos(sugerido)}`, precio });
    else if (p.costo_anterior && p.ultimo_costo >= p.costo_anterior * 1.03 && p.precio < sugerido) s.push({ clave: `subio:${p.id}:${p.ultimo_costo}`, nivel: 'w', que: `Subió el costo de ${p.nombre}`, porque: `Pasó de ${pesos(p.costo_anterior / 1000)} a ${pesos(costo)} sin IVA. Tu precio quedó corto.`, monto: (neto(sugerido, !!p.exento) - sin) * Math.max(1, mensual), ir, accion: `Subir a ${pesos(sugerido)}`, precio });
    else if (p.ultimo_costo && r.conoce && p.precio < sugerido * 0.97 && p.vendido > 0) s.push({ clave: `margen:${p.id}:${p.precio}`, nivel: 'w', que: `${p.nombre} deja poco margen`, porque: `Ganas ${Math.round((1 - costo / sin) * 100)}% y tu meta es ${p.margen}%.`, monto: (neto(sugerido, !!p.exento) - sin) * mensual, ir, accion: `Subir a ${pesos(sugerido)}`, precio });
    const pedir = pedirDe(p, r.conoce), dias = p.diario ? p.stock / p.diario : null;
    if (pedir > 0 && (dias === null || dias <= p.dias_entrega + 2 || !r.conoce)) s.push({ clave: `reponer:${p.id}`, nivel: estrellas.has(p.id) && p.stock <= 0 ? 'r' : 'w', que: `${estrellas.has(p.id) && r.conoce ? 'Se acaba uno de tus más vendidos: ' : 'Repón '}${p.nombre}`, porque: r.conoce && dias !== null ? `Queda para ${Math.max(0, Math.floor(dias))} días y el proveedor demora ${p.dias_entrega}.` : 'Llegó al mínimo que indicaste. Todavía estoy conociendo el negocio.', monto: Math.max(1, (p.plata / Math.max(1, r.dias)) * p.dias_pedido), ir: 'mas/pedidos', accion: 'Ver pedido' });
    if (r.conoce && r.dias >= 28 && p.stock > 0 && !p.vendido && (p.nacio ?? ahora) < ahora - 30 * 864e5) { const m = costoLinea(p.costo_prom, p.stock, !!p.por_kilo); if (m > 0) s.push({ clave: `detenido:${p.id}`, nivel: 'w', que: `${p.nombre} no se vende hace un mes`, porque: 'Rebájalo, muévelo a un lugar visible o no lo compres más.', monto: m, ir, accion: 'Ver producto' }); }
  }
  const ps = new Map(r.productos.map((p) => [p.id, p]));
  const [lot, dif, par, prov, cli, hor, gas] = await db.batch<any>([
    db.prepare('SELECT id, producto_id, vence, cantidad FROM lotes WHERE negocio_id = ? AND listo = 0 AND vence <= ?').bind(n, diaCL(ahora + 14 * 864e5)),
    db.prepare("SELECT count(*) x, sum(abs(contado - json_extract(esperado, '$.efectivo'))) m FROM turnos WHERE negocio_id = ? AND cerrado_en > ? AND contado <> json_extract(esperado, '$.efectivo')").bind(n, ahora - 14 * 864e5),
    db.prepare(`WITH l AS (SELECT DISTINCT x.venta_id, x.producto_id FROM lineas_v x JOIN ventas v ON v.id = x.venta_id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE v.negocio_id = ?1 AND v.creada_en > ?2 AND a.venta_id IS NULL AND x.producto_id IS NOT NULL ORDER BY v.creada_en DESC LIMIT 6000), t AS (SELECT producto_id, count(*) c FROM l GROUP BY producto_id)
      SELECT a.producto_id a, b.producto_id b, count(*) x, 1.0 * count(*) * (SELECT count(DISTINCT venta_id) FROM l) / (ta.c * tb.c) lift FROM l a JOIN l b ON a.venta_id = b.venta_id AND a.producto_id < b.producto_id JOIN t ta ON ta.producto_id = a.producto_id JOIN t tb ON tb.producto_id = b.producto_id GROUP BY 1, 2 HAVING x >= 10 AND x >= 0.3 * min(ta.c, tb.c) AND lift >= 1.5 ORDER BY x DESC LIMIT 1`).bind(n, ahora - 60 * 864e5),
    db.prepare(`SELECT l.producto_id, k.proveedor_id, p.nombre proveedor, l.costo_unit FROM compra_lineas l JOIN compras k ON k.id = l.compra_id JOIN proveedores p ON p.id = k.proveedor_id WHERE k.negocio_id = ? AND k.creada_en > ? ORDER BY k.creada_en DESC LIMIT 2000`).bind(n, ahora - 90 * 864e5),
    db.prepare(`SELECT k.id, k.nombre, count(*) x, min(v.creada_en) desde, max(v.creada_en) ultima, sum(v.total) total FROM clientes k JOIN venta_cliente x ON x.cliente_id = k.id JOIN ventas_v v ON v.id = x.venta_id WHERE k.negocio_id = ?1 AND k.activo = 1 GROUP BY k.id HAVING x >= 4 AND ultima < ?2 - 2.0 * (ultima - desde) / (x - 1) AND ultima < ?2 - 604800000 ORDER BY total DESC LIMIT 1`).bind(n, ahora),
    db.prepare(`SELECT ${HORA} ${VIVAS_EN} AND v.creada_en > ?2 GROUP BY 1`).bind(n, ahora - 28 * 864e5),
    db.prepare("SELECT categoria, sum(CASE WHEN fecha LIKE ?2 THEN monto ELSE 0 END) este, sum(CASE WHEN fecha LIKE ?2 THEN 0 ELSE monto END) / 3.0 prom, count(DISTINCT CASE WHEN fecha LIKE ?2 THEN NULL ELSE substr(fecha, 1, 7) END) meses FROM gastos WHERE negocio_id = ?1 AND tipo = 'gasto' AND anulado_en IS NULL AND fecha >= ?3 GROUP BY categoria HAVING meses = 3 AND este > prom * 1.2").bind(n, `${mesDe(hoy)}%`, `${mesDe(diaCL(Date.parse(`${mesDe(hoy)}-15T12:00:00Z`) - 92 * 864e5))}-01`),
  ]);
  for (const l of lot.results) {
    const p = ps.get(l.producto_id); if (!p) continue;
    const dias = Math.max(0, Math.round((Date.parse(l.vence) - Date.parse(hoy)) / 864e5)), sobra = Math.min(l.cantidad, Math.max(0, p.stock)) - p.diario * dias;
    if (sobra > 0) s.push({ clave: `vence:${l.id}`, nivel: dias <= 2 ? 'r' : 'w', que: l.vence < hoy ? `${p.nombre} ya venció` : `${p.nombre} vence en ${dias} ${dias === 1 ? 'día' : 'días'}`, porque: l.vence < hoy ? 'Sácalo de la venta y anótalo como merma.' : 'Al ritmo actual no se alcanza a vender. Haz una oferta.', monto: Math.max(1, costoLinea(p.costo_prom, Math.round(sobra), !!p.por_kilo)), ir: 'mas/inventario', accion: 'Ver vencimientos' });
  }
  if (dif.results[0].x >= 3) s.push({ clave: 'diferencias', nivel: 'w', que: 'La caja no cuadró varias veces', porque: `Hubo ${dif.results[0].x} diferencias en 14 días. Revisen juntos cómo se anotan los retiros y vueltos.`, monto: dif.results[0].m, ir: 'mas/historial', accion: 'Revisar cierres' });
  const x = par.results[0], pa = x && ps.get(x.a), pb = x && ps.get(x.b);
  if (pa && pb) s.push({ clave: `juntos:${x.a}:${x.b}`, nivel: 'w', que: `${pa.nombre} y ${pb.nombre} se llevan juntos`, porque: `Pasó en ${x.x} ventas. Ponlos cerca o arma una oferta.`, monto: Math.max(1, (pa.precio + pb.precio) / 10), ir: 'mas/reportes', accion: 'Ver ventas' });
  const barato = new Map<string, any>();
  for (const l of prov.results) { const p = ps.get(l.producto_id); if (p?.proveedor_id && l.proveedor_id !== p.proveedor_id && l.costo_unit < p.ultimo_costo * 0.97 && !barato.has(p.id)) barato.set(p.id, l); }
  for (const [id, l] of barato) { const p = ps.get(id)!; s.push({ clave: `proveedor:${id}:${l.costo_unit}`, nivel: 'w', que: `${l.proveedor} vendió más barato ${p.nombre}`, porque: `Allá costó ${pesos(l.costo_unit / 1000)} y ahora pagas ${pesos(p.ultimo_costo / 1000)}, sin IVA.`, monto: Math.max(1, ((p.ultimo_costo - l.costo_unit) / 1000) * ((p.diario * 30) / (p.por_kilo ? 1000 : 1))), ir: 'mas/pedidos', accion: 'Comparar' }); }
  if (cli.results[0]) s.push({ clave: `cliente:${cli.results[0].id}:${mesDe(hoy)}`, nivel: 'w', que: `Hace días que no viene ${cli.results[0].nombre}`, porque: 'Compraba seguido. Salúdalo con cariño cuando vuelva.', monto: cli.results[0].total / cli.results[0].x, ir: 'mas/clientes', accion: 'Ver cliente' });
  if (r.conoce && hor.results.reduce((t: number, y: any) => t + y.n, 0) >= 100) {
    const h = porHora(hor.results), total = h.reduce((t, y) => t + y.total, 0), m = h.reduce((a, b) => (b.total > a.total ? b : a)), activas = h.filter((y) => y.total).length;
    if (m.total > (total / activas) * 1.8) s.push({ clave: `horario:${m.hora}:${mesDe(hoy)}`, nivel: 'w', que: `Entre ${m.hora}:00 y ${m.hora + 1}:00 vendes más que nunca`, porque: 'Ten el stock repuesto y evita hacer pedidos a esa hora.', monto: (m.total / r.dias) * 0.05, ir: 'mas/reportes', accion: 'Ver horarios' });
  }
  for (const g of gas.results) s.push({ clave: `gasto:${g.categoria}:${mesDe(hoy)}`, nivel: 'w', que: 'Un gasto subió más de lo normal', porque: `Este mes van ${pesos(g.este)} y el promedio era ${pesos(g.prom)}.`, monto: g.este - g.prom, ir: 'plata/gastos', accion: 'Ver gastos' });
  const pl = await calcularPlata(c), [este, pasado] = pl.impuestos, d = +hoy.slice(8);
  if (!pasado.pagado && (pasado.declarado ?? pasado.estimado) > 0 && d >= pl.dia_impuesto - 7) s.push({ clave: `impuesto:${pasado.mes}`, nivel: d > pl.dia_impuesto ? 'r' : 'w', que: 'Se acerca el pago de impuestos', porque: `Es una estimación. El contador confirma el monto final antes del día ${pl.dia_impuesto}.`, monto: pasado.declarado ?? pasado.estimado, ir: 'plata/impuestos', accion: 'Ver impuestos' });
  if (pl.libre < 0 && pl.datos.banco !== null) s.push({ clave: `caja:${hoy}`, nivel: 'r', que: 'Lo comprometido supera la plata disponible', porque: 'Paga primero lo que vence antes y compra solo lo que más se vende.', monto: -pl.libre, ir: 'plata', accion: 'Ver mi plata' });
  void este;
  return { conoce: r.conoce, lista: s };
}
/** La base suma por hora y aquí solo se pasa a hora de Chile: así un mes de ventas no gasta el cálculo gratis. */
const HORA = 'v.creada_en / 3600000 * 3600000 en, sum(v.total) total, count(*) n';
const porHora = (vs: { en: number; total: number; n: number }[]) => { const h = Array.from({ length: 24 }, (_, hora) => ({ hora, total: 0, n: 0 })), f = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', hourCycle: 'h23' }); for (const v of vs) { const x = h[+f.format(v.en)]; x.total += v.total; x.n += v.n; } return h; };

export const sugerencias = new Hono<App>();
sugerencias.use(exige('anotar_plata'));
sugerencias.get('/', async (c) => {
  const r = await calcular(c), ocultas = new Set((await c.env.DB.prepare('SELECT clave FROM sugerencias WHERE negocio_id = ? AND hasta >= ?').bind(c.get('yo').negocio_id, diaCL()).all<{ clave: string }>()).results.map((x) => x.clave));
  const vivas = r.lista.filter((x) => !ocultas.has(x.clave)).sort((a, b) => (a.nivel === b.nivel ? b.monto - a.monto : a.nivel === 'r' ? -1 : 1));
  // No repetir el mismo tipo tres veces: primero la más importante de cada uno.
  const tipos = new Set<string>(), una = vivas.filter((x) => { const t = x.clave.split(':')[0]; return !tipos.has(t) && tipos.add(t); });
  return c.json({ conoce: r.conoce, lista: [...una, ...vivas.filter((x) => !una.includes(x))].slice(0, 3).map((x) => ({ ...x, monto: Math.round(x.monto) })) });
});
sugerencias.post('/', async (c) => {
  const b = await validar(c, EstadoSugerencia), dias = b.estado === 'despues' ? 1 : b.estado === 'hecha' ? 7 : 90;
  await c.env.DB.prepare('INSERT INTO sugerencias VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (negocio_id, clave) DO UPDATE SET estado = excluded.estado, hasta = excluded.hasta, usuario_id = excluded.usuario_id, creado_en = excluded.creado_en').bind(c.get('yo').negocio_id, b.clave, b.estado, diaCL(Date.now() + dias * 864e5 - (b.estado === 'despues' ? 864e5 : 0)), c.get('yo').id, Date.now()).run();
  return c.json({ ok: true });
});

export const reportes = new Hono<App>();
reportes.use(exige('ver_plata'));
const DIA = /^\d{4}-\d{2}-\d{2}$/;
reportes.get('/', async (c) => {
  const hoy = diaCL(), q = (k: string, d: string) => { const x = c.req.query(k) ?? ''; return DIA.test(x) ? x : d; }, a = q('desde', hoy), b = q('hasta', hoy), n = c.get('yo').negocio_id, db = c.env.DB, R = `${VIVAS} AND t.dia BETWEEN ?2 AND ?3`;
  const [d, m, p, k, h, s] = await db.batch<any>([
    db.prepare(`SELECT t.dia, count(*) n, sum(v.total) total ${R} GROUP BY t.dia ORDER BY t.dia`).bind(n, a, b),
    db.prepare(`SELECT p.medio, sum(p.monto) monto FROM pagos_v p WHERE p.venta_id IN (SELECT v.id ${R}) GROUP BY p.medio`).bind(n, a, b),
    db.prepare(`SELECT l.producto_id id, max(l.nombre) nombre, l.por_kilo, sum(l.cantidad) cantidad, sum(l.total) total, sum(l.neto) neto, sum(l.costo) costo, sum(l.costo = 0) sin_costo FROM lineas_v l WHERE l.venta_id IN (SELECT v.id ${R}) GROUP BY coalesce(l.producto_id, l.nombre) ORDER BY total DESC LIMIT 200`).bind(n, a, b),
    db.prepare(`SELECT coalesce(k.nombre, 'Sin producto') nombre, sum(l.total) total, sum(l.neto - l.costo) gana FROM lineas_v l LEFT JOIN productos p ON p.id = l.producto_id LEFT JOIN categorias k ON k.id = p.categoria_id WHERE l.venta_id IN (SELECT v.id ${R}) GROUP BY k.id ORDER BY total DESC`).bind(n, a, b),
    db.prepare(`SELECT ${HORA} ${R} GROUP BY 1`).bind(n, a, b),
    db.prepare(`SELECT coalesce(sum(v.total > 0), 0) n, coalesce(sum(v.total), 0) total, coalesce(sum(v.neto), 0) neto, coalesce(sum(v.iva), 0) iva, coalesce(sum(v.descuento), 0) descuento, (SELECT coalesce(sum(costo), 0) FROM lineas_v WHERE venta_id IN (SELECT v.id ${R})) costo, (SELECT count(*) FROM turnos t CROSS JOIN ventas v ON v.turno_id = t.id JOIN anulaciones x ON x.venta_id = v.id WHERE t.negocio_id = ?1 AND t.dia BETWEEN ?2 AND ?3) anuladas ${R}`).bind(n, a, b),
  ]);
  return c.json({ dias: d.results, medios: m.results, productos: p.results, categorias: k.results, horas: porHora(h.results), resumen: s.results[0] });
});
/** El IVA de lo comprado sin factura: lo registrado en el mes y lo que viene dentro de la mercadería que queda hoy. */
async function sinFactura(c: C, mes: string) {
  const n = c.get('yo').negocio_id, db = c.env.DB;
  const [k, p, f] = await db.batch<any>([
    db.prepare("SELECT k.id, k.fecha, p.nombre proveedor, CASE k.sin_documento WHEN 1 THEN 'nada' ELSE k.tipo END tipo, k.total, k.iva iva_perdido FROM compras k JOIN proveedores p ON p.id = k.proveedor_id WHERE k.negocio_id = ? AND k.tipo = 'boleta' AND k.iva > 0 AND k.fecha LIKE ? ORDER BY k.fecha DESC, k.creada_en DESC").bind(n, `${mes}%`),
    db.prepare("SELECT id, nombre, por_kilo, stock, documento, ultimo_costo FROM productos WHERE negocio_id = ? AND activo = 1 AND exento = 0 AND ultimo_costo > 0 AND documento IN ('boleta', 'nada')").bind(n),
    db.prepare("SELECT count(*) x FROM productos WHERE negocio_id = ? AND activo = 1 AND documento = ''").bind(n),
  ]);
  const productos = p.results.map(({ ultimo_costo: u, ...x }: any) => { const queda = costoLinea(u, Math.max(0, x.stock), !!x.por_kilo); return { ...x, costo: Math.round(u / 1000), iva: ivaPerdido(u, x.documento, false), iva_stock: queda - neto(queda) }; });
  return { mes, compras: k.results as { id: string; fecha: string; proveedor: string; tipo: Documento; total: number; iva_perdido: number }[], productos: productos.sort((a: any, b: any) => b.iva_stock - a.iva_stock || b.iva - a.iva), sin_decir: f.results[0].x as number };
}
reportes.get('/iva', async (c) => c.json(await sinFactura(c, /^\d{4}-\d{2}$/.test(c.req.query('mes') ?? '') ? c.req.query('mes')! : mesDe(diaCL()))));
// Un texto que parte con = + - @ podría ejecutarse como fórmula en Excel.
const celda = (x: unknown) => { const s = x == null ? '' : typeof x === 'number' ? String(x) : String(x).replace(/^(?=[=+\-@\t\r])/, "'"); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
reportes.get('/csv', async (c) => {
  const mes = /^\d{4}-\d{2}$/.test(c.req.query('mes') ?? '') ? c.req.query('mes')! : mesDe(diaCL()), tipo = c.req.query('tipo') ?? 'ventas', n = c.get('yo').negocio_id, db = c.env.DB, m = `${mes}%`;
  let filas: Record<string, unknown>[];
  if (tipo === 'compras') filas = (await db.prepare("SELECT k.fecha, CASE k.sin_documento WHEN 1 THEN 'sin documento' ELSE k.tipo END tipo, k.folio, p.nombre proveedor, p.rut, k.neto, k.exento, k.iva, k.otros, k.total, k.vence FROM compras k JOIN proveedores p ON p.id = k.proveedor_id WHERE k.negocio_id = ? AND k.fecha LIKE ? ORDER BY k.fecha").bind(n, m).all()).results;
  else if (tipo === 'iva') filas = (await sinFactura(c, mes)).compras.map(({ id: _, ...k }) => ({ ...k, tipo: NOMBRE_DOCUMENTO[k.tipo] }));
  else if (tipo === 'gastos') filas = (await db.prepare('SELECT fecha, tipo, categoria, detalle, monto, iva, medio FROM gastos WHERE negocio_id = ? AND anulado_en IS NULL AND fecha LIKE ? ORDER BY fecha').bind(n, m).all()).results;
  else if (tipo === 'asientos') filas = (await asientosDelMes(c, mes)).flatMap((a) => a.lineas.map((l) => ({ fecha: a.fecha, origen: a.origen, glosa: a.glosa, cuenta: l.cuenta, debe: l.debe, haber: l.haber })));
  else filas = (await db.prepare(`SELECT t.dia fecha, t.numero turno, v.id, v.neto, v.iva, v.total, v.descuento, v.redondeo, (SELECT group_concat(medio || ' ' || m, ', ') FROM (SELECT medio, sum(monto) m FROM pagos_v WHERE venta_id = v.id GROUP BY medio HAVING m <> 0)) pagos, b.folio boleta, CASE WHEN a.venta_id IS NOT NULL THEN 'anulada: ' || a.motivo ELSE coalesce((SELECT 'devuelto ' || sum(total) || ': ' || group_concat(motivo, ', ') FROM devoluciones WHERE venta_id = v.id), '') END estado FROM turnos t CROSS JOIN ventas_v v ON v.turno_id = t.id LEFT JOIN boletas b ON b.venta_id = v.id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE t.negocio_id = ? AND t.dia LIKE ? ORDER BY v.creada_en`).bind(n, m).all<any>()).results.map((v) => ({ ...v, pagos: String(v.pagos).replace(/efectivo|debito|credito|transferencia|fiado/g, (x) => NOMBRE_MEDIO[x as Medio]) }));
  const cab = filas.length ? Object.keys(filas[0]) : ['sin datos'];
  return c.body('\ufeff' + [cab, ...filas.map((f) => cab.map((k) => f[k]))].map((f) => f.map(celda).join(';')).join('\r\n'), 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${/^\w+$/.test(tipo) ? tipo : 'ventas'}-${mes}.csv"` });
});
reportes.get('/metas', async (c) => {
  const n = c.get('yo').negocio_id, hoy = diaCL(), mes = mesDe(hoy), pl = await calcularPlata(c), conf = await leerConfig(c);
  const v = (await c.env.DB.prepare(`SELECT t.dia, sum(v.total) total ${VIVAS} AND t.dia LIKE ?2 GROUP BY t.dia`).bind(n, `${mes}%`).all<{ dia: string; total: number }>()).results, dias = Math.round((diasDelMes(mes) * conf.dias_atencion) / 7);
  return c.json({ diaria: pl.minima_con_iva, mensual: pl.minima_con_iva === null ? null : pl.minima_con_iva * dias, hoy: v.find((x) => x.dia === hoy)?.total ?? 0, mes: v.reduce((s, x) => s + x.total, 0), dias, faltan: pl.faltan });
});
