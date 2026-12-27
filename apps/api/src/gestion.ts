import { CONFIG_INICIAL, Categoria, Config, ConClave, Descarte, EditarUsuario, Usuario } from '#contracts';
import { diaCL, puede } from '#domain';
import { Hono } from 'hono';
import { cerrarEquipos, conClave, invitar } from './acceso';
import { Fallo, auditar, esRepetido, exige, validar, type App, type C } from './base';

export async function leerConfig(c: C): Promise<Config> {
  const v = await c.env.DB.prepare('SELECT valor FROM configuracion WHERE negocio_id = ?').bind(c.get('yo').negocio_id).first<string>('valor');
  return { ...CONFIG_INICIAL, ...(v ? JSON.parse(v) : {}) };
}
export const gestion = new Hono<App>();
/** bienvenida: 1 mientras quien creó la tienda no ha visto el saludo. */
gestion.get('/yo', async (c) => c.json({ ...c.get('yo'), bienvenida: await c.env.DB.prepare('SELECT bienvenida FROM usuarios WHERE id = ?').bind(c.get('yo').id).first('bienvenida') }));
gestion.post('/bienvenida', async (c) => { await c.env.DB.prepare('UPDATE usuarios SET bienvenida = 0 WHERE id = ?').bind(c.get('yo').id).run(); return c.json({ ok: true }); });

/** Las boletas pendientes se buscan solo en este plazo: revisar toda la historia gastaría el cupo gratis. */
export const DIAS_BOLETA = 45;
gestion.get('/inicio', exige('vender'), async (c) => {
  const n = c.get('yo').negocio_id, dia = diaCL(), db = c.env.DB, ve = puede(c.get('yo').rol, 'ver_costos');
  const vivas = 'FROM turnos t CROSS JOIN ventas_v v ON v.turno_id = t.id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE t.negocio_id = ?1 AND t.dia = ?2 AND a.venta_id IS NULL';
  const [tot, med, gan, tur, bol, sto, fac] = await db.batch<any>([
    db.prepare(`SELECT coalesce(sum(v.total > 0), 0) n, coalesce(sum(v.total), 0) total ${vivas}`).bind(n, dia),
    db.prepare(`SELECT p.medio, sum(p.monto) monto FROM pagos_v p WHERE p.venta_id IN (SELECT v.id ${vivas}) GROUP BY p.medio`).bind(n, dia),
    db.prepare(`SELECT coalesce(sum(neto - costo), 0) gana, coalesce(sum(costo = 0), 0) sin_costo FROM lineas_v WHERE venta_id IN (SELECT v.id ${vivas})`).bind(n, dia),
    db.prepare('SELECT t.numero, t.abierto_en, t.cerrado_en, u.nombre FROM turnos t JOIN usuarios u ON u.id = t.abierto_por WHERE t.negocio_id = ? AND t.dia = ? ORDER BY numero').bind(n, dia),
    db.prepare('SELECT count(*) n FROM ventas_v v LEFT JOIN boletas b ON b.venta_id = v.id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE v.negocio_id = ? AND v.necesita_boleta = 1 AND v.creada_en > ? AND b.venta_id IS NULL AND a.venta_id IS NULL AND v.total > 0').bind(n, Date.now() - DIAS_BOLETA * 864e5),
    db.prepare('SELECT nombre, stock, por_kilo FROM productos WHERE negocio_id = ? AND activo = 1 AND (stock < 0 OR (stock_min > 0 AND stock <= stock_min)) ORDER BY stock LIMIT 5').bind(n),
    db.prepare('SELECT k.id, k.vence, p.nombre proveedor, k.total - coalesce((SELECT sum(monto) FROM pagos_proveedor WHERE compra_id = k.id), 0) debe FROM compras k JOIN proveedores p ON p.id = k.proveedor_id WHERE k.negocio_id = ? AND k.vence IS NOT NULL AND k.vence <= ? AND debe > 0 ORDER BY k.vence LIMIT 5').bind(n, diaCL(Date.now() + 5 * 864e5)),
  ]);
  return c.json({ dia, ventas: tot.results[0], medios: med.results, ganancia: ve ? gan.results[0] : null, turnos: tur.results, boletas: bol.results[0].n, stock: sto.results, facturas: ve ? fac.results : [] });
});

gestion.get('/usuarios', exige('usuarios'), async (c) => c.json((await c.env.DB.prepare('SELECT id, usuario, nombre, rol, activo, clave IS NOT NULL listo, (SELECT count(*) FROM sesiones WHERE usuario_id = usuarios.id AND vence_en > ?) sesiones FROM usuarios WHERE negocio_id = ? AND borrado_en IS NULL ORDER BY nombre').bind(Date.now(), c.get('yo').negocio_id).all()).results));
gestion.post('/usuarios', exige('usuarios'), async (c) => {
  const b = await validar(c, Usuario), id = crypto.randomUUID();
  await conClave(c, c.get('yo').usuario, b.mi_clave);
  const i = await invitar(c, id);
  try {
    await c.env.DB.batch([c.env.DB.prepare('INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?, ?, ?, ?, ?, ?)').bind(id, c.get('yo').negocio_id, b.usuario, b.nombre, b.rol, Date.now()), ...i.sql, auditar(c, 'crear_usuario', { usuario: b.usuario, rol: b.rol })]);
  } catch (e) {
    if (esRepetido(e)) throw new Fallo(409, 'usuario', 'Ese nombre de usuario ya existe.');
    throw e;
  }
  return c.json({ id, enlace: i.enlace }, 201);
});
export const usuarioDe = async (c: C) => {
  const u = await c.env.DB.prepare('SELECT id, usuario, rol, activo FROM usuarios WHERE id = ? AND negocio_id = ? AND borrado_en IS NULL').bind(c.req.param('id') ?? '', c.get('yo').negocio_id).first<{ id: string; usuario: string; rol: string; activo: number }>();
  if (!u) throw new Fallo(404, 'usuario', 'No encontramos a esa persona.');
  return u;
};
gestion.put('/usuarios/:id', exige('usuarios'), async (c) => {
  const b = await validar(c, EditarUsuario), u = await usuarioDe(c), db = c.env.DB;
  if (b.rol !== u.rol || (b.activo && !u.activo)) await conClave(c, c.get('yo').usuario, b.mi_clave ?? '');
  // La condición va en la misma sentencia para que nunca quede el negocio sin dueña.
  const r = await db.prepare("UPDATE usuarios SET rol = ?1, activo = ?2 WHERE id = ?3 AND (rol <> 'duena' OR (?1 = 'duena' AND ?2 = 1) OR (SELECT count(*) FROM usuarios WHERE negocio_id = ?4 AND rol = 'duena' AND activo = 1 AND id <> ?3) > 0)").bind(b.rol, +b.activo, u.id, c.get('yo').negocio_id).run();
  if (!r.meta.changes) throw new Fallo(409, 'duena', 'Siempre debe quedar al menos una dueña o dueño con acceso.');
  await db.batch([...(b.activo ? [] : cerrarEquipos(db, u.id)), auditar(c, 'editar_usuario', { usuario: u.usuario, rol: b.rol, activo: b.activo })]);
  return c.json({ ok: true });
});
gestion.post('/usuarios/:id/enlace', exige('usuarios'), async (c) => {
  const b = await validar(c, ConClave), u = await usuarioDe(c);
  await conClave(c, c.get('yo').usuario, b.mi_clave);
  const i = await invitar(c, u.id);
  await c.env.DB.batch([...i.sql, auditar(c, 'enlace_clave', { usuario: u.usuario })]);
  return c.json({ enlace: i.enlace });
});
gestion.post('/usuarios/:id/salir', exige('usuarios'), async (c) => {
  const u = await usuarioDe(c);
  await c.env.DB.batch([...cerrarEquipos(c.env.DB, u.id), auditar(c, 'cerrar_sesiones', { usuario: u.usuario })]);
  return c.json({ ok: true });
});

gestion.put('/config', exige('configurar'), async (c) => {
  const b = await validar(c, Config), antes = await leerConfig(c);
  await c.env.DB.batch([c.env.DB.prepare('INSERT INTO configuracion VALUES (?, ?) ON CONFLICT (negocio_id) DO UPDATE SET valor = excluded.valor').bind(c.get('yo').negocio_id, JSON.stringify(b)), auditar(c, 'configurar', { antes, ahora: b })]);
  return c.json({ ok: true });
});
gestion.post('/categorias', exige('configurar'), async (c) => {
  const b = await validar(c, Categoria), id = crypto.randomUUID();
  await c.env.DB.batch([c.env.DB.prepare('INSERT INTO categorias (id, negocio_id, nombre, margen, dibujo, orden) VALUES (?, ?, ?, ?, ?, 50)').bind(id, c.get('yo').negocio_id, b.nombre, b.margen, b.dibujo), auditar(c, 'crear_categoria', { nombre: b.nombre })]);
  return c.json({ id }, 201);
});
gestion.put('/categorias/:id', exige('configurar'), async (c) => {
  const b = await validar(c, Categoria);
  const r = await c.env.DB.prepare('UPDATE categorias SET nombre = ?, margen = ?, dibujo = ? WHERE id = ? AND negocio_id = ?').bind(b.nombre, b.margen, b.dibujo, c.req.param('id'), c.get('yo').negocio_id).run();
  if (!r.meta.changes) throw new Fallo(404, 'categoria', 'No encontramos esa categoría.');
  await auditar(c, 'margen_categoria', { nombre: b.nombre, margen: b.margen }).run();
  return c.json({ ok: true });
});
/** Algo que quedó rechazado en un equipo y no se va a subir: se deja escrito qué era antes de borrarlo de ahí. */
gestion.post('/pendientes/descartar', exige('anular'), async (c) => { const b = await validar(c, Descarte); await auditar(c, 'descartar_pendiente', b).run(); return c.json({ ok: true }); });
gestion.get('/historial', exige('historial'), async (c) => c.json((await c.env.DB.prepare('SELECT a.id, a.accion, a.detalle, a.creada_en, u.nombre FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id WHERE a.negocio_id = ? ORDER BY a.id DESC LIMIT 200').bind(c.get('yo').negocio_id).all()).results));
