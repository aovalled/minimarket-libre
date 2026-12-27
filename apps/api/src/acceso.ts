import { randomBytes, timingSafeEqual } from 'node:crypto';
import { CONFIG_INICIAL, CrearClave, CrearPin, Entrar, EntrarPin, Instalar } from '#contracts';
import { SISTEMA } from '#domain';
import { Hono, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { Fallo, auditar, esLocal, validar, type App, type C, type Yo } from './base';

const hex = (b: ArrayBuffer) => Buffer.from(b).toString('hex');
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export const nuevoToken = () => randomBytes(32).toString('hex');

/** quien: solo reparte el trabajo, para que muchos intentos contra una persona no demoren a las demás. */
const derivar = async (c: C, quien: string, clave: string, sal: Buffer) => Buffer.from(await c.env.CLAVES.get(c.env.CLAVES.idFromName(quien)).derivar(clave, sal));
async function hashClave(c: C, quien: string, clave: string) {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}$${(await derivar(c, quien, clave, sal)).toString('hex')}`;
}
async function claveCorrecta(c: C, quien: string, clave: string, guardada: string) {
  const [sal, h] = guardada.split('$');
  return timingSafeEqual(await derivar(c, quien, clave, Buffer.from(sal, 'hex')), Buffer.from(h, 'hex'));
}
const NADIE = `${'0'.repeat(32)}$${'0'.repeat(64)}`;
const COMUNES = ['123456789012', 'password', 'contrasena', 'contraseña', 'qwertyuiop', 'minimarket'];
function claveDebil(clave: string, u: Yo) {
  const c = clave.toLowerCase();
  return new Set(c).size < 5 || COMUNES.some((x) => c.startsWith(x)) || c.replace(/[^a-z]/g, '') === u.usuario.toLowerCase();
}

const debil = () => new Fallo(400, 'debil', 'Esa contraseña es fácil de adivinar. Prueba con una frase de varias palabras.');

const DIAS = 30;
// __Host- exige HTTPS; en local se usa http://localhost.
const galleta = (c: C) => (esLocal(c.req.url) ? 'ml_sesion' : '__Host-ml');
async function abrirSesion(c: C, yo: Yo, accion: string) {
  const t = nuevoToken(), ahora = Date.now(), anterior = getCookie(c, galleta(c));
  await c.env.DB.batch([
    ...(anterior ? [c.env.DB.prepare('DELETE FROM sesiones WHERE hash = ?').bind(await sha256(anterior))] : []),
    c.env.DB.prepare('DELETE FROM sesiones WHERE vence_en < ?').bind(ahora),
    c.env.DB.prepare('INSERT INTO sesiones VALUES (?, ?, ?, ?, ?)').bind(await sha256(t), yo.id, (c.req.header('user-agent') ?? '').slice(0, 200), ahora, ahora + DIAS * 864e5),
    auditar(c, accion, {}, yo),
  ]);
  setCookie(c, galleta(c), t, { httpOnly: true, secure: !esLocal(c.req.url), sameSite: 'Strict', path: '/', maxAge: DIAS * 86400 });
}

const DIAS_EQUIPO = 90, FALLOS_PIN = 5;
const galletaEquipo = (c: C) => (esLocal(c.req.url) ? 'ml_equipo' : '__Host-ml-equipo');
const equipoDe = async (c: C) => sha256(getCookie(c, galletaEquipo(c)) ?? '');
/** Entró con su contraseña: desde ahora su PIN sirve en este equipo. */
async function recordarEquipo(c: C, usuarioId: string) {
  const g = getCookie(c, galletaEquipo(c)), t = g && /^[0-9a-f]{64}$/.test(g) ? g : nuevoToken(), ahora = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM equipos_usuario WHERE creado_en < ?').bind(ahora - DIAS_EQUIPO * 864e5),
    c.env.DB.prepare('INSERT INTO equipos_usuario VALUES (?, ?, 0, ?) ON CONFLICT DO UPDATE SET fallos = 0, creado_en = excluded.creado_en').bind(await sha256(t), usuarioId, ahora),
  ]);
  setCookie(c, galletaEquipo(c), t, { httpOnly: true, secure: !esLocal(c.req.url), sameSite: 'Strict', path: '/', maxAge: 400 * 86400 });
}
/** Cierra todo lo que esa persona tiene abierto: sesiones, PIN en equipos y celulares lectores. */
export const cerrarEquipos = (db: D1Database, usuarioId: string) => ['sesiones', 'equipos_usuario', 'vinculos'].map((t) => db.prepare(`DELETE FROM ${t} WHERE usuario_id = ?`).bind(usuarioId));

export const conSesion: MiddlewareHandler<App> = async (c, next) => {
  const t = getCookie(c, galleta(c));
  const yo = t && (await c.env.DB.prepare('SELECT u.id, u.negocio_id, u.usuario, u.nombre, u.rol FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.hash = ? AND s.vence_en > ? AND u.activo = 1').bind(await sha256(t), Date.now()).first<Yo>());
  if (!yo) throw new Fallo(401, 'sesion', 'Tu sesión terminó. Vuelve a entrar.');
  c.set('yo', yo);
  await next();
};

/** Cuenta el intento antes de revisar la contraseña: aunque lleguen muchos juntos, no pasan del límite. Desde el quinto error, 1, 2, 4... minutos, con tope de 1 hora por conexión y de `tope` minutos por persona. */
async function contarIntento(c: C, que: string, tope = 60) {
  const db = c.env.DB, ip = `ip:${c.req.header('cf-connecting-ip') ?? 'local'}`, claves = JSON.stringify([que, ip]), ahora = Date.now();
  // Si una de las dos está en espera no se cuenta ninguna: una conexión bloqueada no bloquea a la persona.
  const { results } = await db.prepare(`INSERT INTO intentos (clave, fallos, hasta, ultimo) SELECT value, 1, 0, ?2 FROM json_each(?1) WHERE NOT EXISTS (SELECT 1 FROM intentos WHERE clave IN (SELECT value FROM json_each(?1)) AND hasta > ?2)
    ON CONFLICT (clave) DO UPDATE SET fallos = CASE WHEN ultimo < ?2 - 86400000 THEN 1 ELSE fallos + 1 END, ultimo = ?2,
    hasta = CASE WHEN ultimo >= ?2 - 86400000 AND fallos >= 4 THEN ?2 + 60000 * min(CASE WHEN clave = ?3 THEN ?4 ELSE 60 END, 1 << min(fallos - 4, 6)) ELSE 0 END RETURNING clave, hasta`).bind(claves, ahora, que, tope).all<{ clave: string; hasta: number }>();
  if (!results.length) {
    const hasta = (await db.prepare('SELECT max(hasta) h FROM intentos WHERE clave IN (?, ?)').bind(que, ip).first<number>('h')) ?? 0;
    throw new Fallo(429, 'espera', `Demasiados intentos. Espera ${Math.max(1, Math.ceil((hasta - ahora) / 6e4))} min y prueba de nuevo.`);
  }
  /** Acertó: la persona parte de cero y a la conexión solo se le descuenta este intento. */
  return () => db.batch([
    db.prepare('DELETE FROM intentos WHERE clave = ?').bind(que),
    db.prepare('DELETE FROM intentos WHERE ultimo < ?').bind(ahora - 864e5),
    db.prepare('UPDATE intentos SET fallos = max(0, fallos - 1), hasta = CASE WHEN hasta = ?2 THEN 0 ELSE hasta END WHERE clave = ?1').bind(ip, results.find((x) => x.clave === ip)!.hasta),
  ]);
}

/** Revisa la contraseña con el límite de intentos por persona y por conexión. Un equipo donde ya entró lleva su propia cuenta: quien adivina desde afuera no deja a la tienda sin entrar. */
export async function conClave(c: C, usuario: string, clave: string) {
  const db = c.env.DB, equipo = await equipoDe(c);
  const conocido = await db.prepare('SELECT 1 FROM equipos_usuario e JOIN usuarios u ON u.id = e.usuario_id WHERE e.equipo = ? AND e.creado_en > ? AND u.usuario = ?').bind(equipo, Date.now() - DIAS_EQUIPO * 864e5, usuario).first();
  const acerto = await contarIntento(c, `u:${usuario.toLowerCase()}${conocido ? `:${equipo}` : ''}`);
  const u = await db.prepare('SELECT id, negocio_id, usuario, nombre, rol, clave FROM usuarios WHERE usuario = ? AND activo = 1').bind(usuario).first<Yo & { clave: string | null }>();
  // Mismo trabajo y mismo mensaje exista o no el usuario.
  const bien = await claveCorrecta(c, usuario.toLowerCase(), clave, u?.clave ?? NADIE);
  if (!u?.clave || !bien) throw new Fallo(401, 'clave', 'El usuario o la contraseña no coinciden.');
  await acerto();
  return u;
}

export const acceso = new Hono<App>();
acceso.post('/entrar', async (c) => {
  const b = await validar(c, Entrar), u = await conClave(c, b.usuario, b.clave);
  await abrirSesion(c, u, 'entrar');
  await recordarEquipo(c, u.id);
  return c.json({ ok: true });
});
acceso.post('/pin', conSesion, async (c) => {
  const b = await validar(c, CrearPin), u = await conClave(c, c.get('yo').usuario, b.clave);
  await c.env.DB.batch([c.env.DB.prepare('UPDATE usuarios SET pin = ? WHERE id = ?').bind(await hashClave(c, u.id, b.pin), u.id), auditar(c, 'crear_pin')]);
  await recordarEquipo(c, u.id);
  return c.json({ ok: true });
});
/** Primera vez: quien instaló demuestra que es suyo con la llave que puso en Cloudflare. Con la primera persona creada, esto no sirve más. */
const hayPersonas = (db: D1Database) => db.prepare('SELECT 1 FROM usuarios LIMIT 1').first();
const yaInstalada = () => new Fallo(409, 'instalada', 'Esta tienda ya tiene dueña o dueño. Entra con tu usuario y contraseña.');
const llaveDe = (c: C) => { const l = (c.env.CLAVE_INSTALACION ?? '').trim(); return l.length < 12 ? null : l; };
/** Nombre de la tienda para la pestaña, el ícono del celular y la pantalla de entrada. */
export const nombreTienda = async (db: D1Database) => (await db.prepare("SELECT json_extract(valor, '$.nombre') n FROM configuracion LIMIT 1").first<string>('n')) ?? SISTEMA;
acceso.get('/instalar', async (c) => c.json({ pendiente: !(await hayPersonas(c.env.DB)), llave: !!llaveDe(c), nombre: await nombreTienda(c.env.DB) }));
acceso.post('/instalar', async (c) => {
  const b = await validar(c, Instalar), db = c.env.DB, llave = llaveDe(c);
  if (await hayPersonas(db)) throw yaInstalada();
  if (!llave) throw new Fallo(409, 'sin_llave', 'Falta poner la clave de instalación en Cloudflare, de 12 letras o más. La guía explica cómo.');
  const acerto = await contarIntento(c, 'instalacion', 1);
  // Se comparan resúmenes del mismo largo, para no revelar nada por el tiempo que demora.
  if (!timingSafeEqual(Buffer.from(await sha256(b.llave)), Buffer.from(await sha256(llave)))) throw new Fallo(401, 'llave', 'La clave de instalación no coincide. Cópiala igual a como quedó en Cloudflare.');
  await acerto();
  const yo: Yo = { id: crypto.randomUUID(), negocio_id: 'tienda', usuario: b.usuario, nombre: b.nombre, rol: 'duena' };
  if (claveDebil(b.clave, yo)) throw debil();
  const clave = await hashClave(c, yo.id, b.clave);
  // La condición va en la misma sentencia: si dos personas instalan a la vez, solo una queda. Lo demás depende de esa fila.
  const [r] = await db.batch([
    db.prepare("INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, clave, creado_en, bienvenida) SELECT ?, ?, ?, ?, 'duena', ?, ?, 1 WHERE NOT EXISTS (SELECT 1 FROM usuarios)").bind(yo.id, yo.negocio_id, yo.usuario, yo.nombre, clave, Date.now()),
    db.prepare('INSERT INTO configuracion SELECT negocio_id, ? FROM usuarios WHERE id = ?').bind(JSON.stringify({ ...CONFIG_INICIAL, nombre: b.negocio }), yo.id),
    db.prepare('UPDATE negocios SET nombre = ? WHERE id = (SELECT negocio_id FROM usuarios WHERE id = ?)').bind(b.negocio, yo.id),
  ]);
  if (!r.meta.changes) throw yaInstalada();
  await abrirSesion(c, yo, 'instalar');
  await recordarEquipo(c, yo.id);
  return c.json({ ok: true }, 201);
});
/** Personas que ya entraron con su contraseña en este equipo. */
acceso.get('/personas', async (c) => c.json((await c.env.DB.prepare('SELECT u.id, u.nombre, u.pin IS NOT NULL AND e.fallos < ? pin FROM equipos_usuario e JOIN usuarios u ON u.id = e.usuario_id WHERE e.equipo = ? AND e.creado_en > ? AND u.activo = 1 ORDER BY u.nombre')
  .bind(FALLOS_PIN, await equipoDe(c), Date.now() - DIAS_EQUIPO * 864e5).all()).results));
const pinMalo = () => new Fallo(401, 'pin', 'El PIN no coincide. Con 5 errores se pide la contraseña.');
acceso.post('/pin/entrar', async (c) => {
  const b = await validar(c, EntrarPin), db = c.env.DB, equipo = await equipoDe(c);
  // El error se cuenta antes de revisar: varios intentos a la vez no pasan del límite.
  const puedeProbar = await db.prepare('UPDATE equipos_usuario SET fallos = fallos + 1 WHERE equipo = ? AND usuario_id = ? AND fallos < ? AND creado_en > ? RETURNING fallos').bind(equipo, b.usuario_id, FALLOS_PIN, Date.now() - DIAS_EQUIPO * 864e5).first();
  // Equipo desconocido: se responde sin hacer el cálculo lento, para que nadie gaste el cupo gratis desde afuera.
  if (!puedeProbar) throw pinMalo();
  const u = await db.prepare('SELECT id, negocio_id, usuario, nombre, rol, pin FROM usuarios WHERE id = ? AND activo = 1').bind(b.usuario_id).first<Yo & { pin: string | null }>();
  const bien = await claveCorrecta(c, b.usuario_id, b.pin, u?.pin ?? NADIE);
  if (!u || !u.pin || !bien) throw pinMalo();
  await db.batch([
    db.prepare('UPDATE equipos_usuario SET fallos = 0 WHERE equipo = ? AND usuario_id = ?').bind(equipo, u.id),
    // El celular que leía para la persona anterior deja de servir.
    db.prepare('DELETE FROM vinculos WHERE usuario_id = (SELECT usuario_id FROM sesiones WHERE hash = ?)').bind(await sha256(getCookie(c, galleta(c)) ?? '')),
  ]);
  await abrirSesion(c, u, 'cambiar_persona');
  return c.json({ id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol });
});
acceso.post('/clave', async (c) => {
  const b = await validar(c, CrearClave), db = c.env.DB, h = await sha256(b.token), ahora = Date.now();
  const u = await db.prepare('SELECT u.id, u.negocio_id, u.usuario, u.nombre, u.rol FROM invitaciones i JOIN usuarios u ON u.id = i.usuario_id WHERE i.hash = ? AND i.usada_en IS NULL AND i.vence_en > ? AND u.activo = 1').bind(h, ahora).first<Yo>();
  if (!u) throw new Fallo(400, 'enlace', 'Este enlace ya se usó o venció. Pide uno nuevo.');
  if (claveDebil(b.clave, u)) throw debil();
  const nueva = await hashClave(c, u.id, b.clave);
  const usado = await db.prepare('UPDATE invitaciones SET usada_en = ? WHERE hash = ? AND usada_en IS NULL').bind(ahora, h).run();
  if (!usado.meta.changes) throw new Fallo(400, 'enlace', 'Este enlace ya se usó o venció. Pide uno nuevo.');
  // Quien pierde su contraseña también crea un PIN nuevo: el viejo pudo verlo otra persona.
  await db.batch([db.prepare('UPDATE usuarios SET clave = ?, pin = NULL WHERE id = ?').bind(nueva, u.id), ...cerrarEquipos(db, u.id)]);
  await abrirSesion(c, u, 'crear_clave');
  await recordarEquipo(c, u.id);
  return c.json({ ok: true });
});
acceso.post('/salir', async (c) => {
  const t = getCookie(c, galleta(c));
  if (t) await c.env.DB.prepare('DELETE FROM sesiones WHERE hash = ?').bind(await sha256(t)).run();
  deleteCookie(c, galleta(c), { path: '/', secure: !esLocal(c.req.url) });
  return c.json({ ok: true });
});
/** Devuelve la sentencia y el enlace; el token solo se ve una vez. */
export async function invitar(c: C, usuarioId: string) {
  const t = nuevoToken();
  return { enlace: `${new URL(c.req.url).origin}/#clave=${t}`, sql: [
    c.env.DB.prepare('UPDATE invitaciones SET usada_en = ? WHERE usuario_id = ? AND usada_en IS NULL').bind(Date.now(), usuarioId),
    c.env.DB.prepare('INSERT INTO invitaciones (hash, usuario_id, vence_en) VALUES (?, ?, ?)').bind(await sha256(t), usuarioId, Date.now() + 864e5),
  ] };
}
