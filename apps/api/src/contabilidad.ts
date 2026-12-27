// El libro diario no se escribe: se deduce de ventas, compras y caja. Así cada operación genera su asiento una sola vez y siempre cuadra.
import { AsientoNuevo, Cuenta, MesContable } from '#contracts';
import { asiento, diaCL, mesDe, type Asiento, type LineaAsiento } from '#domain';
import { Hono } from 'hono';
import { Fallo, auditar, exige, mesAbierto, validar, type App, type C } from './base';

/** Motivos con que la página anota lo que la tienda ya tenía al empezar a usar el sistema. */
export const INICIALES = ['Stock inicial', 'Inventario inicial'];
const CUENTA_MEDIO: Record<string, string> = { caja: '1101', guardado: '1102', banco: '1103' };
/** Asientos entre dos meses (incluidos). Las ventas van resumidas por turno. */
async function deducir(c: C, desde: string, hasta: string): Promise<Asiento[]> {
  const db = c.env.DB, n = c.get('yo').negocio_id, a = `${desde}-01`, b = `${hasta}-31`, r: Asiento[] = [];
  const sumas = (donde: string) => `SELECT t.id, t.dia, t.numero, sum(v.total) total, sum(v.neto) neto, sum(v.iva) iva, sum(v.redondeo) redondeo, sum((SELECT coalesce(sum(costo), 0) FROM venta_lineas WHERE venta_id = v.id)) costo,
    sum((SELECT coalesce(sum(monto), 0) FROM pagos WHERE venta_id = v.id AND medio = 'efectivo')) efectivo, sum((SELECT coalesce(sum(monto), 0) FROM pagos WHERE venta_id = v.id AND medio IN ('debito', 'credito'))) tarjeta, sum((SELECT coalesce(sum(monto), 0) FROM pagos WHERE venta_id = v.id AND medio = 'fiado')) fiado, sum((SELECT coalesce(sum(monto), 0) FROM pagos WHERE venta_id = v.id AND medio = 'transferencia')) transferencia
    FROM turnos t CROSS JOIN ${donde} WHERE t.negocio_id = ?1 AND t.dia BETWEEN ?2 AND ?3 GROUP BY t.id ORDER BY t.dia, t.numero`;
  const [ve, an, de, tu, mo, co, pa, ga, tr, st, ma, ab] = await db.batch<any>([
    db.prepare(sumas('ventas v ON v.turno_id = t.id')).bind(n, a, b),
    db.prepare(sumas('anulaciones x ON x.turno_id = t.id JOIN ventas v ON v.id = x.venta_id')).bind(n, a, b),
    db.prepare(`SELECT d.id, t.dia, t.numero, d.neto, d.iva, d.redondeo, (SELECT sum(costo) FROM devolucion_lineas WHERE devolucion_id = d.id) costo, coalesce(sum(CASE WHEN p.medio = 'efectivo' THEN p.monto END), 0) efectivo, coalesce(sum(CASE WHEN p.medio IN ('debito', 'credito') THEN p.monto END), 0) tarjeta, coalesce(sum(CASE WHEN p.medio = 'fiado' THEN p.monto END), 0) fiado, coalesce(sum(CASE WHEN p.medio = 'transferencia' THEN p.monto END), 0) transferencia
      FROM devoluciones d JOIN turnos t ON t.id = d.turno_id LEFT JOIN devolucion_pagos p ON p.devolucion_id = d.id WHERE t.negocio_id = ? AND t.dia BETWEEN ? AND ? GROUP BY d.id`).bind(n, a, b),
    // Lo esperado se recalcula: una venta sin internet puede subir después del cierre y no estaba en lo que se guardó al cerrar.
    db.prepare(`SELECT id, dia, numero, inicial, fondo_anterior, contado, retiro, cerrado_en, inicial
      + (SELECT coalesce(sum(p.monto + v.redondeo), 0) FROM ventas v JOIN pagos p ON p.venta_id = v.id AND p.medio = 'efectivo' WHERE v.turno_id = t.id)
      - (SELECT coalesce(sum(p.monto + v.redondeo), 0) FROM anulaciones x JOIN ventas v ON v.id = x.venta_id JOIN pagos p ON p.venta_id = v.id AND p.medio = 'efectivo' WHERE x.turno_id = t.id)
      - (SELECT coalesce(sum(p.monto + d.redondeo), 0) FROM devoluciones d JOIN devolucion_pagos p ON p.devolucion_id = d.id AND p.medio = 'efectivo' WHERE d.turno_id = t.id)
      + (SELECT coalesce(sum(CASE tipo WHEN 'ingreso' THEN monto ELSE -monto END), 0) FROM movimientos_caja WHERE turno_id = t.id) esperado
      FROM turnos t WHERE negocio_id = ? AND dia BETWEEN ? AND ? ORDER BY dia, numero`).bind(n, a, b),
    db.prepare('SELECT m.id, m.tipo, m.monto, m.motivo, t.dia FROM movimientos_caja m JOIN turnos t ON t.id = m.turno_id WHERE t.negocio_id = ?1 AND t.dia BETWEEN ?2 AND ?3 AND m.id NOT IN (SELECT id FROM pagos_proveedor) AND m.id NOT IN (SELECT id FROM gastos) AND m.id NOT IN (SELECT id FROM traspasos) AND m.id NOT IN (SELECT id FROM abonos) AND NOT EXISTS (SELECT 1 FROM caja_reversos WHERE m.id IN (movimiento_id, reverso_id))').bind(n, a, b),
    db.prepare('SELECT k.id, k.tipo, k.sin_documento, k.folio, k.fecha, k.neto, k.exento, k.iva, k.otros, k.total, k.total_calculado, p.nombre FROM compras k JOIN proveedores p ON p.id = k.proveedor_id WHERE k.negocio_id = ? AND k.fecha BETWEEN ? AND ?').bind(n, a, b),
    db.prepare("SELECT q.compra_id, q.monto, q.medio, q.creado_en, p.nombre, k.folio FROM pagos_proveedor q JOIN compras k ON k.id = q.compra_id JOIN proveedores p ON p.id = k.proveedor_id WHERE k.negocio_id = ?").bind(n),
    db.prepare('SELECT id, tipo, categoria, detalle, monto, iva, medio, fecha FROM gastos WHERE negocio_id = ? AND anulado_en IS NULL AND fecha BETWEEN ? AND ?').bind(n, a, b),
    db.prepare('SELECT id, a, monto, creado_en FROM traspasos WHERE negocio_id = ?').bind(n),
    db.prepare('SELECT m.id, m.clase, m.motivo, m.costo, m.creado_en, p.nombre FROM movimientos_stock m JOIN productos p ON p.id = m.producto_id WHERE m.negocio_id = ? AND m.clase IS NOT NULL AND m.costo <> 0').bind(n),
    db.prepare('SELECT id, fecha, glosa, lineas FROM asientos WHERE negocio_id = ? AND fecha BETWEEN ? AND ?').bind(n, a, b),
    db.prepare('SELECT b.id, b.monto, b.medio, b.creado_en, k.nombre FROM abonos b JOIN clientes k ON k.id = b.cliente_id WHERE b.negocio_id = ?').bind(n),
  ]);
  const dentro = (ms: number) => { const d = diaCL(ms); return d >= a && d <= b; };
  const venta = (v: any, s: 1 | -1): [string, number][] => [['1101', s * (v.efectivo + v.redondeo)], ['1104', s * v.tarjeta], ['1103', s * v.transferencia], ['1107', s * v.fiado], ['4101', -s * v.neto], ['2102', -s * v.iva], ['5301', -s * v.redondeo], ['5101', s * v.costo], ['1105', -s * v.costo]];
  for (const t of tu.results) {
    const dif = t.inicial - (t.fondo_anterior ?? 0);
    if (dif) r.push(asiento(t.dia, 'turno', t.id, t.fondo_anterior == null ? 'Efectivo con que partió la caja' : `Diferencia al abrir turno ${t.numero}`, [['1101', dif], [t.fondo_anterior == null ? '3101' : '5301', -dif]]));
  }
  for (const v of ve.results) r.push(asiento(v.dia, 'ventas', v.id, `Ventas turno ${v.numero}`, venta(v, 1)));
  for (const v of an.results) r.push(asiento(v.dia, 'ventas', v.id, `Ventas anuladas en turno ${v.numero}`, venta(v, -1)));
  for (const v of de.results) r.push(asiento(v.dia, 'ventas', v.id, `Devolución en turno ${v.numero}`, venta(v, -1)));
  for (const m of mo.results) { const s = m.tipo === 'ingreso' ? 1 : -1; r.push(asiento(m.dia, 'caja', m.id, m.motivo, [['1101', s * m.monto], [s > 0 ? '4102' : '5201', -s * m.monto]])); }
  for (const t of tu.results) if (t.cerrado_en) {
    const dif = t.contado - t.esperado;
    if (dif) r.push(asiento(t.dia, 'turno', t.id, `Diferencia al cerrar turno ${t.numero}`, [['1101', dif], ['5301', -dif]]));
    if (t.retiro) r.push(asiento(t.dia, 'turno', t.id, `Retiro al cerrar turno ${t.numero}`, [['1102', t.retiro], ['1101', -t.retiro]]));
  }
  for (const x of ab.results) if (dentro(x.creado_en)) r.push(asiento(diaCL(x.creado_en), 'fiado', x.id, `${x.monto > 0 ? 'Abono' : 'Abono borrado'} de fiado, ${x.nombre}`, [[x.medio === 'efectivo' ? '1101' : '1103', x.monto], ['1107', -x.monto]]));
  // El impuesto adicional de bebidas y alcoholes es parte del costo; es lo que falta para llegar al total calculado.
  // Una boleta de compra no da crédito fiscal: su IVA es costo de la mercadería.
  for (const k of co.results) { const f = k.tipo === 'factura'; r.push(asiento(k.fecha, 'compras', k.id, `${k.sin_documento ? 'Compra sin documento' : f ? 'Factura' : 'Boleta'} ${k.folio}, ${k.nombre}`, [['1105', k.total_calculado - k.otros - (f ? k.iva : 0)], ['1106', f ? k.iva : 0], ['5201', k.otros], ['5301', k.total - k.total_calculado], ['2101', -k.total]])); }
  for (const q of pa.results) if (dentro(q.creado_en)) r.push(asiento(diaCL(q.creado_en), 'compras', q.compra_id, `Pago a ${q.nombre}, folio ${q.folio}`, [['2101', q.monto], [CUENTA_MEDIO[q.medio], -q.monto]]));
  for (const g of ga.results) r.push(asiento(g.fecha, 'gastos', g.id, g.detalle || g.categoria, [[g.tipo === 'duena' ? '3102' : ({ sueldos: '5202', comisiones: '5203', impuestos: '2103' } as Record<string, string>)[g.categoria] ?? '5201', g.monto - g.iva], ['1106', g.iva], [CUENTA_MEDIO[g.medio], -g.monto]]));
  for (const t of tr.results) if (dentro(t.creado_en)) r.push(asiento(diaCL(t.creado_en), 'plata', t.id, t.a === 'banco' ? 'Depósito en el banco' : 'Efectivo guardado', t.a === 'banco' ? [['1103', t.monto], ['1102', -t.monto]] : [['1102', t.monto], ['1101', -t.monto]]));
  // Lo que ya había al partir es aporte de los dueños, no una ganancia del mes.
  for (const m of st.results) if (dentro(m.creado_en)) { const parte = INICIALES.includes(m.motivo); r.push(asiento(diaCL(m.creado_en), 'inventario', String(m.id), `${parte ? 'Inventario inicial' : { merma: 'Merma', consumo: 'Consumo propio', conteo: 'Conteo' }[m.clase as 'merma']}: ${m.nombre}`, [['1105', m.costo], [parte ? '3101' : '5102', -m.costo]])); }
  for (const m of ma.results) r.push({ fecha: m.fecha, origen: 'manual', ref: m.id, glosa: m.glosa, lineas: JSON.parse(m.lineas) });
  return r.sort((x, y) => x.fecha.localeCompare(y.fecha));
}
export const asientosDelMes = (c: C, mes: string) => deducir(c, mes, mes);

export const contabilidad = new Hono<App>();
contabilidad.use(exige('contabilidad'));
contabilidad.get('/', async (c) => {
  const mes = /^\d{4}-\d{2}$/.test(c.req.query('mes') ?? '') ? c.req.query('mes')! : mesDe(diaCL()), db = c.env.DB, n = c.get('yo').negocio_id;
  // shortcut: se recalcula toda la historia para el balance; con más de unos 3 años conviene guardar saldos al cerrar cada año.
  const todos = await deducir(c, '2000-01', mes), delMes = todos.filter((a) => mesDe(a.fecha) === mes), suma = (as: Asiento[]) => { const m = new Map<string, { debe: number; haber: number }>(); for (const a of as) for (const l of a.lineas) { const x = m.get(l.cuenta) ?? { debe: 0, haber: 0 }; x.debe += l.debe; x.haber += l.haber; m.set(l.cuenta, x); } return m; };
  const [cu, ci] = await db.batch<any>([db.prepare('SELECT codigo, nombre, tipo FROM cuentas WHERE negocio_id = ? ORDER BY codigo').bind(n), db.prepare('SELECT 1 FROM meses_cerrados WHERE negocio_id = ? AND mes = ?').bind(n, mes)]);
  const acum = suma(todos), m = suma(delMes), cero = { debe: 0, haber: 0 };
  return c.json({ mes, cerrado: ci.results.length > 0, asientos: delMes, cuentas: cu.results.map((k: any) => ({ ...k, ...(acum.get(k.codigo) ?? cero), mes_debe: (m.get(k.codigo) ?? cero).debe, mes_haber: (m.get(k.codigo) ?? cero).haber })) });
});
contabilidad.post('/asientos', async (c) => {
  const b = await validar(c, AsientoNuevo), yo = c.get('yo'), db = c.env.DB;
  await mesAbierto(c, b.fecha);
  const hay = new Set((await db.prepare('SELECT codigo FROM cuentas WHERE negocio_id = ?').bind(yo.negocio_id).all<{ codigo: string }>()).results.map((x) => x.codigo)), falta = b.lineas.find((l: LineaAsiento) => !hay.has(l.cuenta));
  if (falta) throw new Fallo(400, 'cuenta', `La cuenta ${falta.cuenta} no existe.`);
  await db.batch([db.prepare('INSERT INTO asientos VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(b.id, yo.negocio_id, b.fecha, b.glosa, JSON.stringify(b.lineas), yo.id, Date.now()), auditar(c, 'asiento', { nombre: b.glosa })]);
  return c.json({ ok: true }, 201);
});
contabilidad.put('/cuentas', async (c) => {
  const b = await validar(c, Cuenta), db = c.env.DB, n = c.get('yo').negocio_id;
  await db.batch([db.prepare('INSERT INTO cuentas VALUES (?, ?, ?, ?) ON CONFLICT (negocio_id, codigo) DO UPDATE SET nombre = excluded.nombre').bind(n, b.codigo, b.nombre, b.tipo), auditar(c, 'cuenta', { nombre: `${b.codigo} ${b.nombre}` })]);
  return c.json({ ok: true });
});
contabilidad.post('/mes', async (c) => {
  const b = await validar(c, MesContable), db = c.env.DB, yo = c.get('yo');
  if (b.cerrado && b.mes >= mesDe(diaCL())) throw new Fallo(409, 'mes', 'Solo se puede cerrar un mes que ya terminó.');
  if (!b.cerrado && !b.motivo) throw new Fallo(400, 'motivo', 'Escribe por qué se vuelve a abrir el mes.');
  await db.batch([b.cerrado ? db.prepare('INSERT INTO meses_cerrados VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(yo.negocio_id, b.mes, yo.id, Date.now()) : db.prepare('DELETE FROM meses_cerrados WHERE negocio_id = ? AND mes = ?').bind(yo.negocio_id, b.mes), auditar(c, b.cerrado ? 'cerrar_mes' : 'reabrir_mes', { nombre: b.mes, motivo: b.motivo })]);
  return c.json({ ok: true });
});
