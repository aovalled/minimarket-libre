import { Ajuste, Favorito, Importar, Precio, Producto } from '#contracts';
import { plano, puede } from '#domain';
import { Hono } from 'hono';
import { Fallo, auditar, esRepetido, exige, validar, type App, type C } from './base';
import { leerConfig } from './gestion';

const COLS = 'id, nombre, categoria_id, por_kilo, exento, precio, margen, stock, stock_min, favorito, activo, dibujo, foto, por_caja';
async function listar(c: C, costos: boolean) {
  const n = c.get('yo').negocio_id;
  const [p, k] = await c.env.DB.batch<any>([
    c.env.DB.prepare(`SELECT ${COLS}${costos ? ', costo_prom, ultimo_costo, costo_anterior, documento' : ''} FROM productos WHERE negocio_id = ? AND activo = 1 ORDER BY nombre`).bind(n),
    c.env.DB.prepare('SELECT codigo, producto_id FROM codigos_producto WHERE negocio_id = ?').bind(n),
  ]);
  const cod = Map.groupBy(k.results, (x: any) => x.producto_id);
  return p.results.map((x: any) => ({ ...x, foto: x.foto?.slice(-12) ?? null, por_kilo: !!x.por_kilo, exento: !!x.exento, favorito: !!x.favorito, activo: !!x.activo, codigos: (cod.get(x.id) ?? []).map((y: any) => y.codigo) }));
}
/** Lo que la tablet guarda para vender sin internet: sin costos, márgenes ni usuarios. */
export const catalogo = new Hono<App>().get('/', async (c) => {
  const cat = await c.env.DB.prepare('SELECT id, nombre, dibujo FROM categorias WHERE negocio_id = ? ORDER BY orden').bind(c.get('yo').negocio_id).all();
  const { ppm, dia_impuesto, ...config } = await leerConfig(c);
  return c.json({ productos: (await listar(c, false)).map(({ margen: _, ...p }: any) => p), categorias: cat.results, config: puede(c.get('yo').rol, 'configurar') ? { ...config, ppm, dia_impuesto } : config });
});

export const productos = new Hono<App>();
/** Ventas rápidas de los últimos 30 días que todavía no son un producto. */
productos.get('/por-completar', exige('editar_productos'), async (c) => c.json((await c.env.DB.prepare(`SELECT l.nombre, count(*) veces, max(l.precio) precio FROM lineas_v l JOIN ventas v ON v.id = l.venta_id LEFT JOIN anulaciones a ON a.venta_id = v.id
  WHERE v.negocio_id = ?1 AND v.creada_en > ?2 AND l.producto_id IS NULL AND a.venta_id IS NULL AND l.nombre <> 'Venta rápida' AND NOT EXISTS (SELECT 1 FROM productos p WHERE p.negocio_id = ?1 AND (lower(p.nombre) = lower(l.nombre) OR 'Código ' || (SELECT codigo FROM codigos_producto WHERE producto_id = p.id AND 'Código ' || codigo = l.nombre) = l.nombre)) GROUP BY l.nombre ORDER BY veces DESC LIMIT 30`).bind(c.get('yo').negocio_id, Date.now() - 30 * 864e5).all()).results));
productos.get('/', exige('ver_costos'), async (c) => c.json({ productos: await listar(c, true), categorias: (await c.env.DB.prepare('SELECT id, nombre, dibujo, margen FROM categorias WHERE negocio_id = ? ORDER BY orden').bind(c.get('yo').negocio_id).all()).results }));

const actual = async (c: C) => {
  const p = await c.env.DB.prepare(`SELECT ${COLS} FROM productos WHERE id = ? AND negocio_id = ?`).bind(c.req.param('id') ?? '', c.get('yo').negocio_id).first<{ id: string; nombre: string; precio: number; stock: number; por_kilo: number }>();
  if (!p) throw new Fallo(404, 'producto', 'No encontramos ese producto.');
  return p;
};
const precioNuevo = (c: C, id: string, precio: number) => c.env.DB.prepare('INSERT INTO precios_historial (producto_id, precio, usuario_id, creado_en) VALUES (?, ?, ?, ?)').bind(id, precio, c.get('yo').id, Date.now());
async function guardar(c: C, id: string, sql: D1PreparedStatement[]) {
  try { await c.env.DB.batch(sql); } catch (e) {
    if (esRepetido(e)) throw new Fallo(409, 'codigo', 'Ese código ya pertenece a otro producto.');
    throw e;
  }
  return c.json({ id });
}
async function categoriaPropia(c: C, id: string) {
  if (!(await c.env.DB.prepare('SELECT 1 FROM categorias WHERE id = ? AND negocio_id = ?').bind(id, c.get('yo').negocio_id).first())) throw new Fallo(400, 'categoria', 'Elige una categoría.');
}
productos.post('/', exige('editar_productos'), async (c) => {
  const b = await validar(c, Producto), n = c.get('yo').negocio_id, id = crypto.randomUUID(), db = c.env.DB;
  await categoriaPropia(c, b.categoria_id);
  const r = await guardar(c, id, [
    db.prepare('INSERT INTO productos (id, negocio_id, nombre, categoria_id, por_kilo, exento, precio, margen, stock_min, favorito, dibujo, por_caja, costo_prom, ultimo_costo, documento) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, n, b.nombre, b.categoria_id, +b.por_kilo, +b.exento, b.precio, b.margen, b.stock_min, +b.favorito, b.dibujo, b.por_caja, b.costo_m ?? 0, b.costo_m ?? 0, b.documento ?? ''),
    ...[...new Set(b.codigos)].map((k) => db.prepare('INSERT INTO codigos_producto VALUES (?, ?, ?)').bind(n, k, id)),
    precioNuevo(c, id, b.precio), auditar(c, 'crear_producto', { producto: b.nombre, precio: b.precio, ...(b.costo_m ? { costo: Math.round(b.costo_m / 1000) } : {}) }),
  ]);
  return r;
});
/** Productos de una planilla. Los que ya existen por código o nombre no se tocan, así que subirla dos veces no duplica ni cambia nada. */
productos.post('/importar', exige('editar_productos'), async (c) => {
  const b = await validar(c, Importar), yo = c.get('yo'), n = yo.negocio_id, db = c.env.DB, ahora = Date.now();
  const [ps, ks, cs] = await db.batch<any>([db.prepare('SELECT nombre FROM productos WHERE negocio_id = ? AND activo = 1').bind(n), db.prepare('SELECT codigo FROM codigos_producto WHERE negocio_id = ?').bind(n), db.prepare('SELECT id, nombre FROM categorias WHERE negocio_id = ?').bind(n)]);
  const nombres = new Set(ps.results.map((p: any) => plano(p.nombre))), codigos = new Set(ks.results.map((k: any) => k.codigo)), cats = new Map<string, string>(cs.results.map((k: any) => [plano(k.nombre), k.id])), categorias: { id: string; nombre: string }[] = [], saltados: string[] = [];
  const nuevos = b.lineas.flatMap((l) => {
    if (nombres.has(plano(l.nombre)) || (l.codigo && codigos.has(l.codigo))) { saltados.push(l.nombre); return []; }
    nombres.add(plano(l.nombre)); if (l.codigo) codigos.add(l.codigo);
    const nombre = l.categoria || 'Otros';
    if (!cats.has(plano(nombre))) { const id = crypto.randomUUID(); cats.set(plano(nombre), id); categorias.push({ id, nombre }); }
    return [{ ...l, id: crypto.randomUUID(), categoria_id: cats.get(plano(nombre)) }];
  });
  if (!nuevos.length) return c.json({ creados: 0, saltados });
  const j = JSON.stringify(nuevos), v = (k: string) => `value ->> '${k}'`;
  try {
    await db.batch([
      db.prepare(`INSERT INTO categorias (id, negocio_id, nombre, margen, dibujo, orden) SELECT ${v('id')}, ?1, ${v('nombre')}, 30, 'caja', 50 FROM json_each(?2)`).bind(n, JSON.stringify(categorias)),
      db.prepare(`INSERT INTO productos (id, negocio_id, nombre, categoria_id, por_kilo, exento, precio, costo_prom, ultimo_costo) SELECT ${v('id')}, ?1, ${v('nombre')}, ${v('categoria_id')}, 0, 0, ${v('precio')}, ${v('costo_m')}, ${v('costo_m')} FROM json_each(?2)`).bind(n, j),
      db.prepare(`INSERT INTO codigos_producto SELECT ?1, ${v('codigo')}, ${v('id')} FROM json_each(?2) WHERE ${v('codigo')} <> ''`).bind(n, j),
      db.prepare(`INSERT INTO precios_historial (producto_id, precio, usuario_id, creado_en) SELECT ${v('id')}, ${v('precio')}, ?1, ?2 FROM json_each(?3)`).bind(yo.id, ahora, j),
      db.prepare(`INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, usuario_id, creado_en, clase, costo) SELECT ?1, ${v('id')}, ${v('stock')}, 'ajuste', 'Stock inicial', ?2, ?3, 'conteo', CAST(round(1.0 * (${v('stock')}) * (${v('costo_m')}) / 1000) AS INTEGER) FROM json_each(?4) WHERE ${v('stock')} > 0`).bind(n, yo.id, ahora, j),
      auditar(c, 'importar_productos', { productos: nuevos.length }),
    ]);
  } catch (e) { if (esRepetido(e)) throw new Fallo(409, 'codigo', 'Un código de la planilla ya pertenece a otro producto. Súbela de nuevo.'); throw e; }
  return c.json({ creados: nuevos.length, saltados }, 201);
});
productos.put('/:id', exige('editar_productos'), async (c) => {
  const b = await validar(c, Producto), n = c.get('yo').negocio_id, p = await actual(c), db = c.env.DB;
  await categoriaPropia(c, b.categoria_id);
  // Cambiar entre unidad y kilo cambiaría el significado del stock y del historial.
  if (!!p.por_kilo !== b.por_kilo && (await db.prepare('SELECT 1 FROM movimientos_stock WHERE producto_id = ? LIMIT 1').bind(p.id).first())) throw new Fallo(409, 'por_kilo', 'Este producto ya tiene movimientos. Crea uno nuevo para venderlo de otra forma.');
  // Con facturas, el costo promedio lo mandan las compras y aquí solo cambia "Te cuesta". Sin ellas, lo escrito es el costo
  // de lo que hay, y la diferencia queda anotada para que el inventario cuadre en la contabilidad.
  const manual = !!b.costo_m && !(await db.prepare("SELECT 1 FROM compra_lineas WHERE producto_id = ? LIMIT 1").bind(p.id).first());
  return guardar(c, p.id, [
    ...(manual ? [
      db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, usuario_id, creado_en, clase, costo) SELECT negocio_id, id, 0, 'ajuste', 'Cambio de costo', ?2, ?3, 'conteo', CAST(round(1.0 * stock * (?1 - costo_prom) / (CASE por_kilo WHEN 1 THEN 1000000 ELSE 1000 END)) AS INTEGER) FROM productos WHERE id = ?4 AND stock <> 0 AND costo_prom <> ?1").bind(b.costo_m, c.get('yo').id, Date.now(), p.id),
      db.prepare('UPDATE productos SET costo_prom = ? WHERE id = ?').bind(b.costo_m, p.id),
    ] : []),
    ...(b.costo_m ? [db.prepare('UPDATE productos SET costo_anterior = CASE WHEN ultimo_costo <> ?1 THEN ultimo_costo ELSE costo_anterior END, ultimo_costo = ?1 WHERE id = ?2').bind(b.costo_m, p.id)] : []),
    db.prepare('UPDATE productos SET nombre = ?, categoria_id = ?, por_kilo = ?, exento = ?, precio = ?, margen = ?, stock_min = ?, favorito = ?, activo = ?, dibujo = ?, por_caja = ?, documento = coalesce(?, documento) WHERE id = ?').bind(b.nombre, b.categoria_id, +b.por_kilo, +b.exento, b.precio, b.margen, b.stock_min, +b.favorito, +b.activo, b.dibujo, b.por_caja, b.documento, p.id),
    db.prepare('DELETE FROM codigos_producto WHERE producto_id = ?').bind(p.id),
    ...[...new Set(b.codigos)].map((k) => db.prepare('INSERT INTO codigos_producto VALUES (?, ?, ?)').bind(n, k, p.id)),
    ...(p.precio !== b.precio ? [precioNuevo(c, p.id, b.precio)] : []), auditar(c, 'editar_producto', { producto: b.nombre, precio_antes: p.precio, precio: b.precio, activo: b.activo, ...(b.costo_m ? { costo: Math.round(b.costo_m / 1000) } : {}) }),
  ]);
});
productos.post('/:id/precio', exige('editar_productos'), async (c) => {
  const b = await validar(c, Precio), p = await actual(c);
  return guardar(c, p.id, [c.env.DB.prepare('UPDATE productos SET precio = ? WHERE id = ?').bind(b.precio, p.id), precioNuevo(c, p.id, b.precio), auditar(c, 'cambiar_precio', { producto: p.nombre, precio_antes: p.precio, precio: b.precio })]);
});
productos.post('/:id/favorito', exige('editar_productos'), async (c) => {
  const b = await validar(c, Favorito), p = await actual(c);
  await c.env.DB.prepare('UPDATE productos SET favorito = ? WHERE id = ?').bind(+b.favorito, p.id).run();
  return c.json({ ok: true });
});
productos.post('/:id/ajuste', exige('editar_productos'), async (c) => {
  const b = await validar(c, Ajuste), p = await actual(c), yo = c.get('yo');
  // La diferencia se calcula dentro de la base por si alguien vende al mismo tiempo.
  return guardar(c, p.id, [
    c.env.DB.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, usuario_id, creado_en, clase, costo) SELECT negocio_id, id, ?1 - stock, 'ajuste', ?2, ?3, ?4, 'conteo', CAST(round(1.0 * (?1 - stock) * costo_prom / (CASE por_kilo WHEN 1 THEN 1000000 ELSE 1000 END)) AS INTEGER) FROM productos WHERE id = ?5").bind(b.stock, b.motivo, yo.id, Date.now(), p.id),
    auditar(c, 'ajustar_stock', { producto: p.nombre, antes: p.stock, ahora: b.stock, motivo: b.motivo }),
  ]);
});
