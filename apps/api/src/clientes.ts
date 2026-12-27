import { Abono, AjustePuntos, Cliente } from '#contracts';
import { diaCL, plano, puede } from '#domain';
import { Hono } from 'hono';
import { Fallo, auditar, esRepetido, exige, mesAbierto, validar, type App, type C } from './base';
import { leerConfig } from './gestion';

/** Lo ganado hace más de N meses y no usado se descuenta con un movimiento. Los puntos se gastan del más antiguo al más nuevo; una venta anulada no cuenta. */
export async function vencerPuntos(db: D1Database, de: { cliente?: string; negocio: string }, meses: number) {
  const f = new Date(); f.setUTCMonth(f.getUTCMonth() - meses);
  await db.prepare(`INSERT INTO puntos (cliente_id, tipo, puntos, creado_en) SELECT cliente_id, 'vence', -s, ?3 FROM (SELECT cliente_id, sum(CASE WHEN puntos > 0 AND creado_en < ?2 THEN puntos WHEN puntos < 0 THEN puntos ELSE 0 END) s FROM puntos
    WHERE cliente_id IN (SELECT id FROM clientes WHERE negocio_id = ?4 AND (?1 IS NULL OR id = ?1)) AND (venta_id IS NULL OR venta_id NOT IN (SELECT venta_id FROM anulaciones)) GROUP BY cliente_id) WHERE s > 0`).bind(de.cliente ?? null, f.getTime(), Date.now(), de.negocio).run();
}
export const clientes = new Hono<App>();
clientes.use(exige('vender'));
/** Lo que debe un cliente por fiado: ventas menos abonos. */
const DEBE = '(SELECT coalesce(sum(monto), 0) FROM fiado_v WHERE cliente_id = k.id)';
/** El cajero busca por nombre o número y ve solo el final del teléfono: no necesita la lista completa. */
clientes.get('/', async (c) => {
  const q = plano(c.req.query('q') ?? ''), n = c.get('yo').negocio_id, deben = c.req.query('deben') === '1', todo = puede(c.get('yo').rol, 'anotar_plata'), conf = await leerConfig(c);
  if (!todo && !deben && q.length < 3) return c.json([]);
  if (conf.puntos_activo) await vencerPuntos(c.env.DB, { negocio: n }, conf.puntos_meses);
  const { results } = await c.env.DB.prepare(`SELECT k.id, k.nombre, k.telefono, k.acepto_en, ${DEBE} debe, coalesce((SELECT sum(puntos) FROM puntos WHERE cliente_id = k.id), 0) puntos, (SELECT count(*) FROM venta_cliente WHERE cliente_id = k.id) compras, (SELECT max(v.creada_en) FROM venta_cliente x JOIN ventas v ON v.id = x.venta_id WHERE x.cliente_id = k.id) ultima
    FROM clientes k WHERE k.negocio_id = ? AND k.activo = 1 ${deben ? 'AND debe > 0' : ''} ORDER BY ultima DESC LIMIT 2000`).bind(n).all<{ nombre: string; telefono: string }>();
  return c.json(results.filter((k) => !q || plano(k.nombre).includes(q) || (k.telefono ?? '').includes(q.replace(/\D/g, '') || '-')).slice(0, 100).map((k) => (todo || !k.telefono ? k : { ...k, telefono: `•••${k.telefono.slice(-4)}` })));
});
clientes.get('/resumen', exige('ver_plata'), async (c) => {
  const n = c.get('yo').negocio_id, db = c.env.DB, conf = await leerConfig(c);
  const p = await db.prepare('SELECT coalesce(sum(puntos), 0) s FROM puntos p JOIN clientes k ON k.id = p.cliente_id WHERE k.negocio_id = ?').bind(n).first<number>('s');
  const v = await db.prepare('SELECT coalesce(sum(l.total), 0) total, coalesce(sum(CASE WHEN l.costo > 0 THEN l.neto - l.costo ELSE 0 END), 0) gana, coalesce(sum(l.neto), 0) neto FROM lineas_v l JOIN ventas v ON v.id = l.venta_id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE v.negocio_id = ? AND a.venta_id IS NULL AND v.creada_en > ?').bind(n, Date.now() - 30 * 864e5).first<{ total: number; gana: number; neto: number }>();
  return c.json({ por_canjear: p, ventas: v!.total, costaria: Math.floor(v!.total / conf.puntos_por), gana: v!.gana, neto: v!.neto, activo: conf.puntos_activo });
});
clientes.post('/', async (c) => {
  const b = await validar(c, Cliente), id = crypto.randomUUID();
  try {
    await c.env.DB.batch([c.env.DB.prepare('INSERT INTO clientes (id, negocio_id, nombre, telefono, acepto_en) VALUES (?, ?, ?, ?, ?)').bind(id, c.get('yo').negocio_id, b.nombre, b.telefono, Date.now()), auditar(c, 'inscribir_cliente')]);
  } catch (e) { if (esRepetido(e)) throw new Fallo(409, 'telefono', 'Ese teléfono ya está inscrito. Búscalo por el número.'); throw e; }
  return c.json({ id }, 201);
});
const de = async (c: C) => {
  const k = await c.env.DB.prepare('SELECT id FROM clientes WHERE id = ? AND negocio_id = ? AND activo = 1').bind(c.req.param('id') ?? '', c.get('yo').negocio_id).first<string>('id');
  if (!k) throw new Fallo(404, 'cliente', 'No encontramos a ese cliente.');
  return k;
};
clientes.get('/:id', async (c) => {
  const k = await de(c);
  await vencerPuntos(c.env.DB, { cliente: k, negocio: c.get('yo').negocio_id }, (await leerConfig(c)).puntos_meses);
  return c.json((await c.env.DB.prepare('SELECT tipo, puntos, motivo, creado_en FROM puntos WHERE cliente_id = ? ORDER BY id DESC LIMIT 100').bind(k).all()).results);
});
clientes.put('/:id', exige('anotar_plata'), async (c) => {
  const k = await de(c), b = await validar(c, Cliente);
  try { await c.env.DB.batch([c.env.DB.prepare('UPDATE clientes SET nombre = ?, telefono = ? WHERE id = ?').bind(b.nombre, b.telefono, k), auditar(c, 'editar_cliente', { cliente: k })]); } catch (e) { if (esRepetido(e)) throw new Fallo(409, 'telefono', 'Ese teléfono ya está inscrito.'); throw e; }
  return c.json({ ok: true });
});
const deudaDe = async (c: C, k: string) => (await c.env.DB.prepare(`SELECT ${DEBE} d FROM clientes k WHERE k.id = ?`).bind(k).first<number>('d')) ?? 0;
/** Fiado de un cliente: qué se le fió, qué se le devolvió y qué abonó. */
clientes.get('/:id/fiado', async (c) => {
  const k = await de(c);
  const { results } = await c.env.DB.prepare(`SELECT * FROM (
      SELECT v.id, 'fio' tipo, p.monto, v.creada_en creado_en, (SELECT group_concat(nombre, ', ') FROM venta_lineas WHERE venta_id = v.id) detalle, 0 borrado FROM venta_cliente x JOIN ventas v ON v.id = x.venta_id JOIN pagos p ON p.venta_id = v.id AND p.medio = 'fiado' WHERE x.cliente_id = ?1 AND NOT EXISTS (SELECT 1 FROM anulaciones WHERE venta_id = v.id)
      UNION ALL SELECT d.id, 'devolvio', -p.monto, d.creada_en, d.motivo, 0 FROM venta_cliente x JOIN devoluciones d ON d.venta_id = x.venta_id JOIN devolucion_pagos p ON p.devolucion_id = d.id AND p.medio = 'fiado' WHERE x.cliente_id = ?1
      UNION ALL SELECT a.id, 'abono', -a.monto, a.creado_en, a.medio, EXISTS (SELECT 1 FROM abonos b WHERE b.anula = a.id) FROM abonos a WHERE a.cliente_id = ?1 AND a.anula IS NULL
    ) ORDER BY creado_en DESC LIMIT 200`).bind(k).all();
  return c.json({ debe: await deudaDe(c, k), movimientos: results });
});
/** En efectivo entra al turno abierto con el mismo id, para que la caja cuadre. */
clientes.post('/:id/abonos', async (c) => {
  const k = await de(c), b = await validar(c, Abono), db = c.env.DB, yo = c.get('yo'), ahora = Date.now();
  if (await db.prepare('SELECT 1 FROM abonos WHERE id = ?').bind(b.id).first()) return c.json({ ok: true });
  const debe = await deudaDe(c, k);
  if (b.monto > debe) throw new Fallo(400, 'monto', debe > 0 ? `Debe $${debe.toLocaleString('es-CL')}. El abono no puede ser mayor.` : 'Este cliente no debe nada.');
  await mesAbierto(c, diaCL(ahora));
  const t = b.medio === 'efectivo' ? await db.prepare('SELECT id FROM turnos WHERE negocio_id = ? AND cerrado_en IS NULL').bind(yo.negocio_id).first<string>('id') : null;
  if (b.medio === 'efectivo' && !t) throw new Fallo(409, 'turno', 'Abre un turno antes: esa plata entra a la caja.');
  const nombre = await db.prepare('SELECT nombre FROM clientes WHERE id = ?').bind(k).first<string>('nombre');
  await db.batch([
    db.prepare('INSERT INTO abonos VALUES (?, ?, ?, ?, ?, NULL, ?, ?)').bind(b.id, yo.negocio_id, k, b.monto, b.medio, yo.id, ahora),
    ...(t ? [db.prepare("INSERT INTO movimientos_caja VALUES (?, ?, 'ingreso', ?, ?, ?, ?)").bind(b.id, t, b.monto, `Abono de fiado: ${nombre}`, yo.id, ahora)] : []),
    auditar(c, 'abono', { nombre, monto: b.monto, medio: b.medio }),
  ]);
  return c.json({ ok: true }, 201);
});
/** Eliminar borra los datos personales; las ventas quedan sin nombre. */
clientes.delete('/:id', exige('anotar_plata'), async (c) => {
  const k = await de(c), debe = await deudaDe(c, k);
  if (debe > 0) throw new Fallo(409, 'debe', `Todavía debe $${debe.toLocaleString('es-CL')}. Anota su abono antes de eliminarlo.`);
  await c.env.DB.batch([c.env.DB.prepare("UPDATE clientes SET nombre = 'Eliminado', telefono = NULL, activo = 0 WHERE id = ?").bind(k), auditar(c, 'eliminar_cliente', { dia: diaCL() })]);
  return c.json({ ok: true });
});
clientes.post('/:id/puntos', exige('anotar_plata'), async (c) => {
  const k = await de(c), b = await validar(c, AjustePuntos), db = c.env.DB, yo = c.get('yo');
  const r = await db.prepare("INSERT INTO puntos (cliente_id, tipo, puntos, motivo, usuario_id, creado_en) SELECT ?1, 'ajuste', ?2, ?3, ?4, ?5 WHERE ?2 + (SELECT coalesce(sum(puntos), 0) FROM puntos WHERE cliente_id = ?1) >= 0").bind(k, b.puntos, b.motivo, yo.id, Date.now()).run();
  if (!r.meta.changes) throw new Fallo(409, 'puntos', 'El saldo no puede quedar bajo cero.');
  await auditar(c, 'ajustar_puntos', { puntos: b.puntos, motivo: b.motivo }).run();
  return c.json({ ok: true });
});
