import { Lectura, Vincular } from '#contracts';
import { Hono } from 'hono';
import { nuevoToken, sha256 } from './acceso';
import { Fallo, exige, validar, type App, type C, type Env } from './base';

const HORAS = 12 * 36e5, MINUTOS = 2 * 6e4;
const canal = (env: Env, id: string, ruta: string, cuerpo?: string) => { const n = env.CANAL; return n.get(n.idFromName(id)).fetch(`https://canal/${ruta}`, cuerpo === undefined ? undefined : { method: 'POST', body: cuerpo }); };

/** Lado de la caja: con sesión. */
export const escaner = new Hono<App>();
escaner.use(async (c, next) => exige(c.get('yo').rol === 'contador' ? 'comprar' : 'vender')(c, next));
escaner.post('/', async (c) => {
  const yo = c.get('yo'), id = crypto.randomUUID(), codigo = nuevoToken(), ahora = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM vinculos WHERE vence_en < ? OR (llave IS NULL AND codigo_vence < ?)').bind(ahora, ahora),
    c.env.DB.prepare('INSERT INTO vinculos VALUES (?, ?, ?, ?, ?, NULL, ?)').bind(id, yo.negocio_id, yo.id, await sha256(codigo), ahora + MINUTOS, ahora + HORAS),
  ]);
  return c.json({ id, url: `${c.env.URL_CELULAR || new URL(c.req.url).origin}/#escaner=${codigo}` }, 201);
});
const propio = async (c: C) => {
  const v = await c.env.DB.prepare('SELECT id, llave IS NOT NULL listo FROM vinculos WHERE id = ? AND negocio_id = ? AND usuario_id = ? AND vence_en > ?').bind(c.req.param('id') ?? '', c.get('yo').negocio_id, c.get('yo').id, Date.now()).first<{ id: string; listo: number }>();
  if (!v) throw new Fallo(404, 'vinculo', 'Ese celular ya no está conectado.');
  return v;
};
escaner.get('/:id', async (c) => c.json({ listo: !!(await propio(c)).listo }));
escaner.get('/:id/canal', async (c) => {
  const v = await propio(c), o = c.req.header('origin');
  if (c.req.header('upgrade') !== 'websocket') throw new Fallo(400, 'canal', 'Este enlace solo sirve para la caja.');
  if (o && o !== new URL(c.req.url).origin) throw new Fallo(403, 'origen', 'Esta acción debe hacerse desde la página de la tienda.');
  const n = c.env.CANAL;
  return n.get(n.idFromName(v.id)).fetch(c.req.raw);
});
escaner.delete('/:id', async (c) => {
  const v = await propio(c);
  await c.env.DB.prepare('DELETE FROM vinculos WHERE id = ?').bind(v.id).run();
  await canal(c.env, v.id, 'cerrar');
  return c.json({ ok: true });
});

/** Lado del celular: sin sesión. Su llave solo permite enviar códigos. */
export const celular = new Hono<App>();
celular.post('/vincular', async (c) => {
  const b = await validar(c, Vincular), llave = nuevoToken(), db = c.env.DB;
  const v = await db.prepare('UPDATE vinculos SET llave = ? WHERE codigo = ? AND llave IS NULL AND codigo_vence > ? RETURNING id').bind(await sha256(llave), await sha256(b.codigo), Date.now()).first<string>('id');
  if (!v) throw new Fallo(400, 'enlace', 'Este código QR ya se usó o venció. Muestra uno nuevo en la caja.');
  await canal(c.env, v, 'enviar', JSON.stringify({ listo: true }));
  return c.json({ llave });
});
celular.post('/leer', async (c) => {
  const b = await validar(c, Lectura);
  const v = await c.env.DB.prepare('SELECT v.id, v.negocio_id FROM vinculos v JOIN usuarios u ON u.id = v.usuario_id WHERE v.llave = ? AND v.vence_en > ? AND u.activo = 1').bind(await sha256(b.llave), Date.now()).first<{ id: string; negocio_id: string }>();
  if (!v) throw new Fallo(401, 'vinculo', 'La caja cerró la conexión. Vuelve a leer el código QR.');
  const nombre = await c.env.DB.prepare('SELECT p.nombre FROM codigos_producto k JOIN productos p ON p.id = k.producto_id WHERE k.negocio_id = ? AND k.codigo = ? AND p.activo = 1').bind(v.negocio_id, b.codigo).first<string>('nombre');
  const cajas = +(await (await canal(c.env, v.id, 'enviar', JSON.stringify({ codigo: b.codigo }))).text());
  if (!cajas) throw new Fallo(409, 'caja', 'La caja no está escuchando. Abre la tienda en la tablet.');
  return c.json({ nombre });
});
