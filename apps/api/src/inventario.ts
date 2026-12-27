import { Conteo, Lote, ParaCasa, Pedido, Salida } from '#contracts';
import { cantidadPedido, diaCL, mesDe, puede } from '#domain';
import { Hono } from 'hono';
import { Fallo, auditar, exige, validar, type App, type C } from './base';

const SALE = "INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, usuario_id, creado_en, clase, ref, costo) SELECT negocio_id, id, ?1, 'ajuste', ?2, ?3, ?4, ?5, ?8, CAST(round(1.0 * ?1 * costo_prom / (CASE por_kilo WHEN 1 THEN 1000000 ELSE 1000 END)) AS INTEGER) FROM productos WHERE id = ?6 AND negocio_id = ?7";
export const inventario = new Hono<App>();
inventario.use(exige('editar_productos'));
inventario.get('/', async (c) => {
  const n = c.get('yo').negocio_id, db = c.env.DB;
  const [l, s] = await db.batch<any>([
    db.prepare('SELECT l.id, l.vence, l.cantidad, p.nombre, p.por_kilo, p.stock FROM lotes l JOIN productos p ON p.id = l.producto_id WHERE l.negocio_id = ? AND l.listo = 0 ORDER BY l.vence LIMIT 100').bind(n),
    db.prepare("SELECT m.id, m.clase, m.cantidad, m.motivo, m.persona, -m.costo costo, m.creado_en, p.nombre, p.por_kilo, u.nombre quien FROM movimientos_stock m JOIN productos p ON p.id = m.producto_id LEFT JOIN usuarios u ON u.id = m.usuario_id WHERE m.negocio_id = ? AND m.clase IS NOT NULL AND coalesce(substr(m.ref, 1, 6), '') <> 'borra:' AND NOT EXISTS (SELECT 1 FROM movimientos_stock r WHERE r.ref = 'borra:' || m.id AND substr(r.ref, 1, 6) = 'borra:') ORDER BY m.id DESC LIMIT 60").bind(n),
  ]);
  return c.json({ lotes: l.results, salidas: s.results });
});
inventario.post('/conteo', async (c) => {
  const b = await validar(c, Conteo), yo = c.get('yo'), db = c.env.DB, ahora = Date.now();
  await db.batch([
    ...b.lineas.map((l) => db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, usuario_id, creado_en, clase, costo) SELECT negocio_id, id, ?1 - stock, 'ajuste', 'Conteo', ?2, ?3, 'conteo', CAST(round(1.0 * (?1 - stock) * costo_prom / (CASE por_kilo WHEN 1 THEN 1000000 ELSE 1000 END)) AS INTEGER) FROM productos WHERE id = ?4 AND negocio_id = ?5 AND stock <> ?1").bind(l.contado, yo.id, ahora, l.producto_id, yo.negocio_id)),
    auditar(c, 'conteo', { nombre: `${b.lineas.length} productos` }),
  ]);
  return c.json({ ok: true });
});
inventario.post('/salidas', async (c) => {
  const b = await validar(c, Salida), yo = c.get('yo');
  if (await c.env.DB.prepare('SELECT 1 FROM movimientos_stock WHERE producto_id = ? AND ref = ?').bind(b.producto_id, b.id).first()) return c.json({ ok: true });
  const r = await c.env.DB.prepare(SALE).bind(-b.cantidad, b.motivo, yo.id, Date.now(), b.clase, b.producto_id, yo.negocio_id, b.id).run();
  if (!r.meta.changes) throw new Fallo(404, 'producto', 'No encontramos ese producto.');
  await auditar(c, b.clase, { nombre: b.motivo, cantidad: b.cantidad }).run();
  return c.json({ ok: true }, 201);
});
inventario.post('/lotes', async (c) => {
  const b = await validar(c, Lote);
  if (await c.env.DB.prepare('SELECT 1 FROM lotes WHERE id = ?').bind(b.id).first()) return c.json({ ok: true });
  const r = await c.env.DB.prepare('INSERT INTO lotes (id, negocio_id, producto_id, vence, cantidad, creado_en) SELECT ?, negocio_id, id, ?, ?, ? FROM productos WHERE id = ? AND negocio_id = ?').bind(b.id, b.vence, b.cantidad, Date.now(), b.producto_id, c.get('yo').negocio_id).run();
  if (!r.meta.changes) throw new Fallo(404, 'producto', 'No encontramos ese producto.');
  return c.json({ ok: true }, 201);
});
inventario.post('/lotes/:id/listo', async (c) => {
  await c.env.DB.prepare('UPDATE lotes SET listo = 1 WHERE id = ? AND negocio_id = ?').bind(c.req.param('id'), c.get('yo').negocio_id).run();
  return c.json({ ok: true });
});

/** Lo que la familia saca para su casa. Lo anota cualquiera que venda; el costo solo lo ve quien puede ver costos. */
export const casa = new Hono<App>();
casa.use(exige('vender'));
casa.get('/', async (c) => {
  const yo = c.get('yo'), db = c.env.DB, mes = /^\d{4}-\d{2}$/.test(c.req.query('mes') ?? '') ? c.req.query('mes')! : mesDe(diaCL()), desde = Date.parse(`${mes}-01T00:00:00Z`);
  const [s, q] = await db.batch<any>([
    // Un poco más que el mes en hora universal; después se recorta con la hora de Chile.
    db.prepare("SELECT m.id, m.cantidad, m.motivo, m.persona, -m.costo costo, m.creado_en, p.nombre, p.por_kilo, u.nombre quien FROM movimientos_stock m JOIN productos p ON p.id = m.producto_id LEFT JOIN usuarios u ON u.id = m.usuario_id WHERE m.negocio_id = ? AND m.clase = 'consumo' AND m.creado_en BETWEEN ? AND ? AND coalesce(substr(m.ref, 1, 6), '') <> 'borra:' AND NOT EXISTS (SELECT 1 FROM movimientos_stock r WHERE r.ref = 'borra:' || m.id AND substr(r.ref, 1, 6) = 'borra:') ORDER BY m.id DESC").bind(yo.negocio_id, desde, desde + 32 * 864e5),
    db.prepare("SELECT nombre FROM usuarios WHERE negocio_id = ?1 AND activo = 1 AND rol <> 'contador' UNION SELECT persona FROM movimientos_stock WHERE negocio_id = ?1 AND clase = 'consumo' AND persona IS NOT NULL ORDER BY 1 LIMIT 20").bind(yo.negocio_id),
  ]);
  const ve = puede(yo.rol, 'ver_costos');
  return c.json({ mes, personas: q.results.map((x: any) => x.nombre), salidas: s.results.filter((m: any) => mesDe(diaCL(m.creado_en)) === mes).map(({ costo, ...m }: any) => (ve ? { ...m, costo } : m)) });
});
casa.post('/', async (c) => {
  const b = await validar(c, ParaCasa), yo = c.get('yo'), db = c.env.DB, ahora = Date.now();
  const hay = await db.prepare('SELECT count(*) x FROM productos WHERE negocio_id = ?1 AND activo = 1 AND id IN (SELECT value FROM json_each(?2))').bind(yo.negocio_id, JSON.stringify(b.lineas.map((l) => l.producto_id))).first<number>('x');
  if (hay !== b.lineas.length) throw new Fallo(404, 'producto', 'Uno de los productos ya no existe. Quítalo y prueba de nuevo.');
  // Todas las líneas comparten ref: repetir el envío no descuenta dos veces.
  const r = await db.batch(b.lineas.map((l) => db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, persona, usuario_id, creado_en, clase, ref, costo) SELECT negocio_id, id, -?1, 'ajuste', ?2, ?3, ?4, ?5, 'consumo', ?6, CAST(round(-1.0 * ?1 * costo_prom / (CASE por_kilo WHEN 1 THEN 1000000 ELSE 1000 END)) AS INTEGER) FROM productos WHERE id = ?7 AND negocio_id = ?8 AND NOT EXISTS (SELECT 1 FROM movimientos_stock WHERE producto_id = ?7 AND ref = ?6)").bind(l.cantidad, b.motivo, b.persona, yo.id, ahora, b.id, l.producto_id, yo.negocio_id)));
  if (r.some((x) => x.meta.changes)) await auditar(c, 'consumo', { nombre: b.persona, motivo: b.motivo, productos: b.lineas.length }).run();
  return c.json({ ok: true }, 201);
});

export type Ritmo = { id: string; nombre: string; por_kilo: number; exento: number; precio: number; margen: number; stock: number; stock_min: number; costo_prom: number; ultimo_costo: number; costo_anterior: number; por_caja: number; proveedor_id: string | null; proveedor: string | null; dias_entrega: number; dias_pedido: number; vendido: number; plata: number; ultima: number | null; nacio: number | null; en_camino: number; diario: number };
/** Cuánto se vende de cada producto por día, en los últimos 28 días o desde que se empezó a usar el sistema. */
export async function ritmo(c: C) {
  const n = c.get('yo').negocio_id, db = c.env.DB, ahora = Date.now(), d28 = ahora - 28 * 864e5;
  const primera = await db.prepare('SELECT min(creada_en) x FROM ventas WHERE negocio_id = ?').bind(n).first<number | null>('x'), dias = primera ? Math.max(1, Math.min(28, Math.ceil((ahora - primera) / 864e5))) : 0;
  const { results } = await db.prepare(`SELECT p.id, p.nombre, p.por_kilo, p.exento, p.precio, coalesce(p.margen, k.margen) margen, p.stock, p.stock_min, p.costo_prom, p.ultimo_costo, p.costo_anterior, p.por_caja, p.proveedor_id, r.nombre proveedor, coalesce(r.dias_entrega, 2) dias_entrega, coalesce(r.dias_pedido, 7) dias_pedido,
      coalesce(v.vendido, 0) vendido, coalesce(v.plata, 0) plata, v.ultima, (SELECT min(creado_en) FROM precios_historial WHERE producto_id = p.id) nacio,
      coalesce((SELECT sum(json_extract(j.value, '$.cantidad')) FROM pedidos o, json_each(o.lineas) j WHERE o.negocio_id = ?1 AND o.recibido_en IS NULL AND o.creado_en > ?3 AND json_extract(j.value, '$.producto_id') = p.id), 0) en_camino
    FROM productos p JOIN categorias k ON k.id = p.categoria_id LEFT JOIN proveedores r ON r.id = p.proveedor_id
    LEFT JOIN (SELECT l.producto_id, sum(l.cantidad) vendido, sum(l.total) plata, max(v.creada_en) ultima FROM lineas_v l JOIN ventas v ON v.id = l.venta_id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE v.negocio_id = ?1 AND v.creada_en > ?2 AND a.venta_id IS NULL GROUP BY l.producto_id) v ON v.producto_id = p.id
    WHERE p.negocio_id = ?1 AND p.activo = 1`).bind(n, d28, ahora - 14 * 864e5).all<Ritmo>();
  return { dias, conoce: dias >= 14, productos: results.map((p) => ({ ...p, diario: dias ? p.vendido / dias : 0 })) };
}
/** Con menos de 14 días de ventas se repone hasta el doble del mínimo que indicó la persona. */
export const pedirDe = (p: Ritmo, conoce: boolean) => conoce ? cantidadPedido({ venta: p.diario, dias_entrega: p.dias_entrega, dias_pedido: p.dias_pedido, seguridad: 2, stock: p.stock, en_camino: p.en_camino, por_caja: p.por_caja })
  : p.stock_min > 0 && p.stock + p.en_camino <= p.stock_min ? Math.ceil((p.stock_min * 2 - Math.max(0, p.stock) - p.en_camino) / p.por_caja) * p.por_caja : 0;

export const pedidos = new Hono<App>();
pedidos.use(exige('comprar'));
pedidos.get('/', async (c) => {
  const r = await ritmo(c), n = c.get('yo').negocio_id;
  const abiertos = await c.env.DB.prepare('SELECT o.id, o.creado_en, o.proveedor_id, p.nombre proveedor, json_array_length(o.lineas) productos FROM pedidos o JOIN proveedores p ON p.id = o.proveedor_id WHERE o.negocio_id = ? AND o.recibido_en IS NULL ORDER BY o.creado_en DESC').bind(n).all();
  return c.json({ conoce: r.conoce, abiertos: abiertos.results, sugeridos: r.productos.map((p) => ({ id: p.id, nombre: p.nombre, por_kilo: p.por_kilo, stock: p.stock, por_caja: p.por_caja, costo: p.ultimo_costo, proveedor_id: p.proveedor_id, proveedor: p.proveedor, diario: p.diario, pedir: pedirDe(p, r.conoce) })) });
});
pedidos.post('/', async (c) => {
  const b = await validar(c, Pedido), yo = c.get('yo'), db = c.env.DB;
  if (!(await db.prepare('SELECT 1 FROM proveedores WHERE id = ? AND negocio_id = ?').bind(b.proveedor_id, yo.negocio_id).first())) throw new Fallo(400, 'proveedor', 'Elige un proveedor.');
  await db.prepare('INSERT INTO pedidos VALUES (?, ?, ?, ?, ?, ?, NULL) ON CONFLICT DO NOTHING').bind(b.id, yo.negocio_id, b.proveedor_id, JSON.stringify(b.lineas), yo.id, Date.now()).run();
  return c.json({ dia: diaCL() }, 201);
});
pedidos.delete('/:id', async (c) => {
  await c.env.DB.prepare('UPDATE pedidos SET recibido_en = ? WHERE id = ? AND negocio_id = ?').bind(Date.now(), c.req.param('id'), c.get('yo').negocio_id).run();
  return c.json({ ok: true });
});
