import { GastoFijo, GastoNuevo, Impuesto, Saldo, Traspaso } from '#contracts';
import { diaCL, inicioDia, mesDe, mesMas, miPlata } from '#domain';
import { Hono } from 'hono';
import { Fallo, auditar, exige, mesAbierto, validar, type App, type C } from './base';
import { totalesTurno } from './caja';
import { leerConfig } from './gestion';

/** Ventas vigentes. VIVAS parte de los turnos, para filtrar por t.dia sin leer toda la historia; VIVAS_EN parte de la fecha, para filtrar por v.creada_en. */
export const VIVAS = 'FROM turnos t CROSS JOIN ventas_v v ON v.turno_id = t.id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE t.negocio_id = ?1 AND a.venta_id IS NULL';
export const VIVAS_EN = 'FROM ventas_v v LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE v.negocio_id = ?1 AND a.venta_id IS NULL';
/** Lo que entró por estos medios desde ?2, menos lo devuelto o anulado desde ?2 aunque la venta sea anterior. */
const entro = (medios: string) => `(coalesce((SELECT sum(p.monto) FROM ventas v JOIN pagos p ON p.venta_id = v.id WHERE v.negocio_id = ?1 AND v.creada_en > ?2 AND p.medio IN (${medios})), 0)
  - coalesce((SELECT sum(p.monto) FROM devoluciones d JOIN devolucion_pagos p ON p.devolucion_id = d.id JOIN ventas v ON v.id = d.venta_id WHERE v.negocio_id = ?1 AND d.creada_en > ?2 AND p.medio IN (${medios})), 0)
  - coalesce((SELECT sum(p.monto) FROM anulaciones a JOIN ventas v ON v.id = a.venta_id JOIN pagos p ON p.venta_id = v.id WHERE v.negocio_id = ?1 AND a.creada_en > ?2 AND p.medio IN (${medios})), 0))`;
const uno = async (s: D1PreparedStatement) => (await s.first<number>('x')) ?? 0;

async function ivaDe(c: C, mes: string, ppm: number | null) {
  const db = c.env.DB, n = c.get('yo').negocio_id, m = `${mes}%`;
  const [v, k, g, i] = await db.batch<any>([
    // Anular o devolver algo de otro mes descuenta en el mes en que se hace, como la nota de crédito.
    db.prepare(`SELECT coalesce(sum(iva), 0) iva, coalesce(sum(neto), 0) neto FROM (
      SELECT v.iva, v.neto FROM turnos t CROSS JOIN ventas v ON v.turno_id = t.id WHERE t.negocio_id = ?1 AND t.dia LIKE ?2
      UNION ALL SELECT -v.iva, -v.neto FROM turnos t CROSS JOIN anulaciones a ON a.turno_id = t.id JOIN ventas v ON v.id = a.venta_id WHERE t.negocio_id = ?1 AND t.dia LIKE ?2
      UNION ALL SELECT -d.iva, -d.neto FROM turnos t CROSS JOIN devoluciones d ON d.turno_id = t.id WHERE t.negocio_id = ?1 AND t.dia LIKE ?2)`).bind(n, m),
    db.prepare("SELECT coalesce(sum(iva), 0) x FROM compras WHERE negocio_id = ? AND tipo = 'factura' AND fecha LIKE ?").bind(n, m),
    db.prepare('SELECT coalesce(sum(iva), 0) x FROM gastos WHERE negocio_id = ? AND anulado_en IS NULL AND fecha LIKE ?').bind(n, m),
    db.prepare('SELECT remanente, declarado, pagado FROM impuestos WHERE negocio_id = ? AND mes = ?').bind(n, mes),
  ]);
  const x = i.results[0] ?? { remanente: 0, declarado: null, pagado: 0 }, ventas = v.results[0].iva, compras = k.results[0].x + g.results[0].x, iva = ventas - compras - x.remanente, p = ppm === null ? null : Math.round((v.results[0].neto * ppm) / 100);
  return { mes, ventas, compras, remanente: x.remanente, iva, ppm: p, estimado: Math.max(0, iva) + (p ?? 0), declarado: x.declarado as number | null, pagado: !!x.pagado };
}
/** Plata guardada: lo que se retiró al cerrar o durante el turno y todavía no se deposita ni se gasta. */
export const guardado = (c: C) => uno(c.env.DB.prepare("SELECT coalesce((SELECT sum(retiro) FROM turnos WHERE negocio_id = ?1), 0) + coalesce((SELECT sum(CASE a WHEN 'guardado' THEN monto ELSE -monto END) FROM traspasos WHERE negocio_id = ?1), 0) - coalesce((SELECT sum(monto) FROM gastos WHERE negocio_id = ?1 AND medio = 'guardado' AND anulado_en IS NULL), 0) x").bind(c.get('yo').negocio_id));

const ultimos30 = (c: C) => c.env.DB.prepare(`SELECT coalesce(sum(l.neto), 0) neto, coalesce(sum(l.costo), 0) costo FROM lineas_v l WHERE l.costo > 0 AND l.venta_id IN (SELECT v.id ${VIVAS} AND t.dia >= ?2)`).bind(c.get('yo').negocio_id, diaCL(Date.now() - 30 * 864e5));
const diasAtencion = (d: number) => Math.round((d * 30) / 7);
export async function calcularPlata(c: C) {
  const n = c.get('yo').negocio_id, db = c.env.DB, hoy = diaCL(), mes = mesDe(hoy), conf = await leerConfig(c);
  const [tu, ult, sal, deu, fij, res, r30, gas, mer, ptos, fia] = await db.batch<any>([
    db.prepare('SELECT id, inicial, dia, abierto_en FROM turnos WHERE negocio_id = ? AND cerrado_en IS NULL').bind(n),
    db.prepare('SELECT fondo, cerrado_en FROM turnos WHERE negocio_id = ? AND cerrado_en IS NOT NULL ORDER BY cerrado_en DESC LIMIT 1').bind(n),
    db.prepare('SELECT cuenta, monto, creado_en FROM saldos_cuenta WHERE id IN (SELECT max(id) FROM saldos_cuenta WHERE negocio_id = ? GROUP BY cuenta)').bind(n),
    db.prepare('SELECT coalesce(sum(total - (SELECT coalesce(sum(monto), 0) FROM pagos_proveedor WHERE compra_id = compras.id)), 0) x FROM compras WHERE negocio_id = ? AND (vence IS NULL OR vence <= ?)').bind(n, diaCL(Date.now() + 30 * 864e5)),
    db.prepare("SELECT coalesce(sum(monto), 0) total, coalesce(sum(CASE WHEN NOT EXISTS (SELECT 1 FROM gastos WHERE fijo_id = f.id AND anulado_en IS NULL AND fecha LIKE ?2) THEN monto ELSE 0 END), 0) pend FROM gastos_fijos f WHERE negocio_id = ?1 AND activo = 1").bind(n, `${mes}%`),
    db.prepare(`SELECT coalesce(sum(l.neto), 0) neto, coalesce(sum(l.costo), 0) costo, coalesce(sum(l.costo = 0), 0) sin_costo FROM lineas_v l WHERE l.venta_id IN (SELECT v.id ${VIVAS} AND t.dia LIKE ?2)`).bind(n, `${mes}%`),
    ultimos30(c),
    db.prepare("SELECT coalesce(sum(CASE WHEN tipo = 'gasto' AND categoria <> 'impuestos' THEN monto - iva ELSE 0 END), 0) gastos, coalesce(sum(CASE WHEN tipo = 'duena' THEN monto ELSE 0 END), 0) duena FROM gastos WHERE negocio_id = ? AND anulado_en IS NULL AND fecha LIKE ?").bind(n, `${mes}%`),
    db.prepare("SELECT coalesce(-sum(costo), 0) x FROM movimientos_stock WHERE negocio_id = ? AND clase IN ('merma', 'consumo') AND creado_en > ?").bind(n, inicioDia(`${mes}-01`) - 1),
    db.prepare('SELECT coalesce(sum(puntos), 0) x FROM puntos p JOIN clientes k ON k.id = p.cliente_id WHERE k.negocio_id = ?').bind(n),
    db.prepare('SELECT coalesce(sum(f.monto), 0) x FROM fiado_v f JOIN clientes k ON k.id = f.cliente_id WHERE k.negocio_id = ?').bind(n),
  ]);
  const t = tu.results[0], caja = t ? (await totalesTurno(db, t)).efectivo : (ult.results[0]?.fondo ?? 0);
  const cta = (k: string) => sal.results.find((s: any) => s.cuenta === k) as { monto: number; creado_en: number } | undefined, b = cta('banco'), mp = cta('mp');
  // Saldo del banco: el último que escribiste más lo que el sistema sabe que entró o salió después.
  const banco = b ? b.monto + (await uno(db.prepare(`SELECT coalesce((SELECT sum(monto) FROM traspasos WHERE negocio_id = ?1 AND a = 'banco' AND creado_en > ?2), 0) + ${entro("'transferencia'")} + coalesce((SELECT sum(monto) FROM abonos WHERE negocio_id = ?1 AND medio = 'transferencia' AND creado_en > ?2), 0)
    - coalesce((SELECT sum(monto) FROM gastos WHERE negocio_id = ?1 AND medio = 'banco' AND anulado_en IS NULL AND creado_en > ?2), 0) - coalesce((SELECT sum(q.monto) FROM pagos_proveedor q JOIN compras k ON k.id = q.compra_id WHERE k.negocio_id = ?1 AND q.medio = 'banco' AND q.creado_en > ?2), 0) x`).bind(n, b.creado_en))) : null;
  // Lo de tarjetas llega en días: nunca se busca más atrás de 35, aunque el saldo no se haya escrito.
  const por_llegar = await uno(db.prepare(`SELECT ${entro("'debito', 'credito'")} x`).bind(n, Math.max(mp?.creado_en ?? 0, Date.now() - 35 * 864e5)));
  const [este, pasado] = [await ivaDe(c, mes, conf.ppm), await ivaDe(c, mesMas(mes, -1), conf.ppm)], debe = (x: typeof este) => (x.pagado ? 0 : (x.declarado ?? x.estimado));
  const datos = { caja, guardado: await guardado(c), banco, mp: mp?.monto ?? null, por_llegar, iva: debe(este) + debe(pasado), ppm: null, deudas30: deu.results[0].x, fijos_mes: fij.results[0].total, fijos_pendientes: fij.results[0].pend,
    ventas_netas: res.results[0].neto, costo: res.results[0].costo, gastos: gas.results[0].gastos, mermas: mer.results[0].x, dias_atencion: diasAtencion(conf.dias_atencion) };
  const m30 = miPlata({ ...datos, ventas_netas: r30.results[0].neto, costo: r30.results[0].costo });
  const faltan = [banco === null && 'el saldo del banco', mp === undefined && 'el saldo de la máquina de tarjetas', !datos.fijos_mes && 'los gastos fijos del mes', conf.ppm === null && 'la tasa de PPM, que la da el contador', res.results[0].sin_costo > 0 && 'el costo de algunos productos vendidos'].filter(Boolean);
  return { mes, datos, ...miPlata(datos), margen: m30.margen, minima: m30.minima, minima_con_iva: m30.minima_con_iva, duena: gas.results[0].duena, puntos: ptos.results[0].x, fiado: fia.results[0].x as number, impuestos: [este, pasado], dia_impuesto: conf.dia_impuesto, contado_en: t?.abierto_en ?? ult.results[0]?.cerrado_en ?? null, banco_en: b?.creado_en ?? null, mp_en: mp?.creado_en ?? null, faltan, por_confirmar: !!t && t.dia < hoy };
}

export const plata = new Hono<App>();
plata.use(exige('ver_plata'));
plata.get('/', async (c) => c.json(await calcularPlata(c)));
/** Solo la venta mínima del día: la pide Inicio y no necesita lo demás. */
plata.get('/meta', async (c) => {
  const [r, f] = await c.env.DB.batch<any>([ultimos30(c), c.env.DB.prepare('SELECT coalesce(sum(monto), 0) x FROM gastos_fijos WHERE negocio_id = ? AND activo = 1').bind(c.get('yo').negocio_id)]);
  const nada = { caja: 0, guardado: 0, banco: 0, mp: 0, por_llegar: 0, iva: 0, ppm: 0, deudas30: 0, fijos_pendientes: 0, gastos: 0, mermas: 0 };
  return c.json({ minima_con_iva: miPlata({ ...nada, fijos_mes: f.results[0].x, ventas_netas: r.results[0].neto, costo: r.results[0].costo, dias_atencion: diasAtencion((await leerConfig(c)).dias_atencion) }).minima_con_iva });
});
/** Los movimientos detrás de la caja, lo guardado y el banco. */
plata.get('/movimientos', async (c) => {
  const db = c.env.DB, n = c.get('yo').negocio_id;
  // Los abonos van aparte: D1 no acepta más de cinco consultas unidas.
  const [m, a] = await db.batch<{ en: number }>([db.prepare(`SELECT * FROM (
    SELECT cerrado_en en, 'Retiro al cerrar turno ' || numero que, 'Guardado' donde, retiro monto, NULL borra FROM turnos WHERE negocio_id = ?1 AND retiro > 0
    UNION ALL SELECT creado_en, CASE a WHEN 'banco' THEN 'Depósito en el banco' ELSE 'Guardado desde la caja' END, CASE a WHEN 'banco' THEN 'Banco' ELSE 'Guardado' END, monto, CASE a WHEN 'banco' THEN 'plata/depositos/' ELSE 'turnos/movimientos/' END || id FROM traspasos WHERE negocio_id = ?1
    UNION ALL SELECT creado_en, CASE tipo WHEN 'duena' THEN 'Retiro personal' ELSE detalle END, CASE medio WHEN 'caja' THEN 'Caja' WHEN 'guardado' THEN 'Guardado' ELSE 'Banco' END, -monto, 'plata/gastos/' || id FROM gastos WHERE negocio_id = ?1 AND anulado_en IS NULL
    UNION ALL SELECT q.creado_en, 'Pago a ' || p.nombre || ', folio ' || k.folio, CASE q.medio WHEN 'caja' THEN 'Caja' ELSE 'Banco' END, -q.monto, 'compras/' || k.id || '/pagos/' || q.id FROM pagos_proveedor q JOIN compras k ON k.id = q.compra_id JOIN proveedores p ON p.id = k.proveedor_id WHERE k.negocio_id = ?1
    UNION ALL SELECT creado_en, 'Saldo que escribiste', CASE cuenta WHEN 'banco' THEN 'Banco' ELSE 'Tarjetas' END, monto, 'plata/saldos/' || id FROM saldos_cuenta WHERE negocio_id = ?1) ORDER BY en DESC LIMIT 100`).bind(n),
    db.prepare("SELECT b.creado_en en, 'Abono de fiado: ' || k.nombre que, 'Banco' donde, b.monto, CASE WHEN b.anula IS NULL AND NOT EXISTS (SELECT 1 FROM abonos x WHERE x.anula = b.id) THEN 'clientes/' || k.id || '/abonos/' || b.id END borra FROM abonos b JOIN clientes k ON k.id = b.cliente_id WHERE b.negocio_id = ? AND b.medio = 'transferencia' ORDER BY b.creado_en DESC LIMIT 100").bind(n)]);
  return c.json([...m.results, ...a.results].sort((x, y) => y.en - x.en).slice(0, 100));
});
plata.post('/saldos', exige('anotar_plata'), async (c) => {
  const b = await validar(c, Saldo), yo = c.get('yo');
  await c.env.DB.batch([c.env.DB.prepare('INSERT INTO saldos_cuenta (negocio_id, cuenta, monto, usuario_id, creado_en) VALUES (?, ?, ?, ?, ?)').bind(yo.negocio_id, b.cuenta, b.monto, yo.id, Date.now()), auditar(c, 'saldo', { nombre: b.cuenta === 'banco' ? 'Banco' : 'Tarjetas', monto: b.monto })]);
  return c.json({ ok: true });
});
plata.post('/depositos', exige('anotar_plata'), async (c) => {
  const b = await validar(c, Traspaso), yo = c.get('yo');
  if (await c.env.DB.prepare('SELECT 1 FROM traspasos WHERE id = ?').bind(b.id).first()) return c.json({ ok: true });
  if (b.monto > (await guardado(c))) throw new Fallo(409, 'monto', 'No hay tanta plata guardada para depositar.');
  await c.env.DB.batch([c.env.DB.prepare("INSERT INTO traspasos VALUES (?, ?, 'banco', ?, ?, ?)").bind(b.id, yo.negocio_id, b.monto, yo.id, Date.now()), auditar(c, 'deposito', { monto: b.monto })]);
  return c.json({ ok: true });
});
plata.put('/impuestos', exige('anotar_plata'), async (c) => {
  const b = await validar(c, Impuesto);
  await c.env.DB.batch([c.env.DB.prepare('INSERT INTO impuestos VALUES (?, ?, ?, ?, ?) ON CONFLICT (negocio_id, mes) DO UPDATE SET remanente = excluded.remanente, declarado = excluded.declarado, pagado = excluded.pagado').bind(c.get('yo').negocio_id, b.mes, b.remanente, b.declarado, +b.pagado), auditar(c, 'impuesto', { nombre: b.mes, monto: b.declarado })]);
  return c.json({ ok: true });
});

plata.get('/gastos', async (c) => {
  const mes = c.req.query('mes') ?? mesDe(diaCL()), n = c.get('yo').negocio_id, db = c.env.DB;
  const [g, f] = await db.batch<any>([
    db.prepare('SELECT g.id, g.tipo, g.categoria, g.detalle, g.monto, g.iva, g.medio, g.fecha, u.nombre FROM gastos g JOIN usuarios u ON u.id = g.usuario_id WHERE g.negocio_id = ? AND g.anulado_en IS NULL AND g.fecha LIKE ? ORDER BY g.fecha DESC, g.creado_en DESC').bind(n, `${mes}%`),
    db.prepare('SELECT f.id, f.nombre, f.categoria, f.monto, f.dia, f.activo, EXISTS (SELECT 1 FROM gastos WHERE fijo_id = f.id AND anulado_en IS NULL AND fecha LIKE ?2) pagado FROM gastos_fijos f WHERE f.negocio_id = ?1 AND (f.activo = 1 OR pagado) ORDER BY f.dia').bind(n, `${mes}%`),
  ]);
  return c.json({ gastos: g.results, fijos: f.results });
});
plata.post('/gastos', exige('anotar_plata'), async (c) => {
  const b = await validar(c, GastoNuevo), yo = c.get('yo'), db = c.env.DB, ahora = Date.now();
  if (await db.prepare('SELECT 1 FROM gastos WHERE id = ?').bind(b.id).first()) return c.json({ ok: true });
  await mesAbierto(c, b.fecha);
  if (b.fijo_id && !(await db.prepare('SELECT 1 FROM gastos_fijos WHERE id = ? AND negocio_id = ?').bind(b.fijo_id, yo.negocio_id).first())) throw new Fallo(400, 'fijo', 'No encontramos ese gasto fijo.');
  if (b.medio === 'guardado' && b.monto > (await guardado(c))) throw new Fallo(409, 'monto', 'No hay tanta plata guardada.');
  const t = b.medio === 'caja' ? await db.prepare('SELECT id FROM turnos WHERE negocio_id = ? AND cerrado_en IS NULL').bind(yo.negocio_id).first<string>('id') : null;
  if (b.medio === 'caja' && !t) throw new Fallo(409, 'turno', 'Abre un turno para pagar con plata de la caja.');
  await db.batch([
    db.prepare('INSERT INTO gastos (id, negocio_id, tipo, categoria, detalle, monto, iva, medio, fijo_id, fecha, usuario_id, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(b.id, yo.negocio_id, b.tipo, b.categoria, b.detalle, b.monto, b.iva, b.medio, b.fijo_id, b.fecha, yo.id, ahora),
    ...(t ? [db.prepare("INSERT INTO movimientos_caja VALUES (?, ?, 'retiro', ?, ?, ?, ?)").bind(b.id, t, b.monto, b.detalle || 'Gasto', yo.id, ahora)] : []),
    auditar(c, 'gasto', { nombre: b.detalle, monto: b.monto }),
  ]);
  return c.json({ ok: true }, 201);
});
plata.post('/fijos', exige('anotar_plata'), async (c) => {
  const b = await validar(c, GastoFijo), id = crypto.randomUUID();
  await c.env.DB.prepare('INSERT INTO gastos_fijos VALUES (?, ?, ?, ?, ?, ?, 1)').bind(id, c.get('yo').negocio_id, b.nombre, b.categoria, b.monto, b.dia).run();
  return c.json({ id }, 201);
});
plata.put('/fijos/:id', exige('anotar_plata'), async (c) => {
  const b = await validar(c, GastoFijo);
  const r = await c.env.DB.prepare('UPDATE gastos_fijos SET nombre = ?, categoria = ?, monto = ?, dia = ?, activo = ? WHERE id = ? AND negocio_id = ?').bind(b.nombre, b.categoria, b.monto, b.dia, +b.activo, c.req.param('id'), c.get('yo').negocio_id).run();
  if (!r.meta.changes) throw new Fallo(404, 'fijo', 'No encontramos ese gasto fijo.');
  return c.json({ ok: true });
});
