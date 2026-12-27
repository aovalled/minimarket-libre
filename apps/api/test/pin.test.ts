// PIN para cambiar de persona, contra D1 local en memoria.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { sha256 } from '../src/acceso';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno } from './entorno';

let env: Env, cerrar: () => Promise<void>;
const URL0 = 'http://localhost:8790', CLAVE = 'una frase larga de prueba', PIN = '482915', MALO = '111222';
type Equipo = Map<string, string>;
/** Cada equipo guarda sus cookies como un navegador. */
async function llamar(e: Equipo, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await app.request(URL0 + '/api/v1' + ruta, { method: metodo, headers: { origin: URL0, cookie: [...e].map((x) => x.join('=')).join('; ') }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }, env);
  for (const k of (r.headers as unknown as { getSetCookie(): string[] }).getSetCookie()) { const [n, v] = k.split(';')[0].split('='); e.set(n, v); }
  return { s: r.status, j: await r.json<any>() };
}
async function enlace(e: Equipo, usuario: string) {
  const t = crypto.randomUUID().replaceAll('-', '').repeat(2);
  await env.DB.prepare('INSERT INTO invitaciones VALUES (?, ?, ?, NULL)').bind(await sha256(t), usuario, Date.now() + 1e6).run();
  expect((await llamar(e, 'POST', '/auth/clave', { token: t, clave: CLAVE })).s).toBe(200);
}
const U1 = crypto.randomUUID(), U2 = crypto.randomUUID(), tablet: Equipo = new Map(), con = (e: Equipo, usuario_id: string, pin: string) => llamar(e, 'POST', '/auth/pin/entrar', { usuario_id, pin });
beforeAll(async () => {
  const p = await entorno();
  env = p.env; cerrar = p.dispose;
  await env.DB.batch([[U1, 'rosa', 'duena'], [U2, 'luis', 'cajero']].map(([i, u, r]) => env.DB.prepare("INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?, 'tienda', ?, ?, ?, 0)").bind(i, u, u, r)));
}, 60_000);
afterAll(() => cerrar());

test('crear el PIN exige la contraseña y rechaza los obvios', async () => {
  expect((await llamar(tablet, 'GET', '/auth/personas')).j).toEqual([]);
  await enlace(tablet, U2);
  expect((await llamar(new Map(), 'POST', '/auth/pin', { clave: CLAVE, pin: PIN })).s).toBe(401);
  expect((await llamar(tablet, 'POST', '/auth/pin', { clave: 'otra', pin: PIN })).j.codigo).toBe('clave');
  for (const pin of ['111111', '123456', '654321', '121212', '123123', '12345']) expect((await llamar(tablet, 'POST', '/auth/pin', { clave: CLAVE, pin })).s).toBe(400);
  expect((await llamar(tablet, 'POST', '/auth/pin', { clave: CLAVE, pin: PIN })).s).toBe(200);
  await enlace(tablet, U1);
  expect((await llamar(tablet, 'GET', '/auth/personas')).j).toEqual([{ id: U2, nombre: 'luis', pin: 1 }, { id: U1, nombre: 'rosa', pin: 0 }]);
});
test('al cambiar rige el permiso del cajero y se cierra la sesión anterior', async () => {
  const antes = new Map(tablet);
  expect((await llamar(tablet, 'GET', '/productos')).s).toBe(200);
  expect((await con(tablet, U2, PIN)).j).toEqual({ id: U2, usuario: 'luis', nombre: 'luis', rol: 'cajero' });
  expect((await llamar(tablet, 'GET', '/yo')).j.nombre).toBe('luis');
  expect((await llamar(tablet, 'GET', '/productos')).s).toBe(403);
  expect((await llamar(antes, 'GET', '/yo')).s).toBe(401);
});
test('un equipo donde no entró con su contraseña no acepta el PIN', async () => {
  const otro: Equipo = new Map(), a = await con(otro, U2, PIN), b = await con(otro, crypto.randomUUID(), PIN);
  expect([a.s, a.j.mensaje]).toEqual([401, b.j.mensaje]);
  await env.DB.prepare('UPDATE equipos_usuario SET creado_en = creado_en - 91 * 86400000 WHERE usuario_id = ?').bind(U2).run();
  expect((await con(tablet, U2, PIN)).s).toBe(401);
  await env.DB.prepare('UPDATE equipos_usuario SET creado_en = creado_en + 91 * 86400000 WHERE usuario_id = ?').bind(U2).run();
});
test('cinco errores, aunque lleguen juntos, bloquean hasta entrar con la contraseña', async () => {
  for (let i = 0; i < 4; i++) await con(tablet, U2, MALO);
  expect((await con(tablet, U2, PIN)).s).toBe(200); // acertar vuelve a cero
  await Promise.all([1, 2, 3, 4, 5, 6, 7].map(() => con(tablet, U2, MALO)));
  expect((await con(tablet, U2, PIN)).s).toBe(401);
  expect((await llamar(tablet, 'GET', '/auth/personas')).j[0].pin).toBe(0);
  expect((await llamar(tablet, 'POST', '/auth/entrar', { usuario: 'luis', clave: CLAVE })).s).toBe(200);
  expect((await con(tablet, U2, PIN)).s).toBe(200);
}, 30_000);
test('contraseña nueva, cerrar equipos o quitar acceso anulan el PIN en los equipos', async () => {
  const entra = async () => (await con(tablet, U2, PIN)).s, clave = () => llamar(tablet, 'POST', '/auth/entrar', { usuario: 'luis', clave: CLAVE }), pc: Equipo = new Map();
  await enlace(pc, U2);
  expect(await entra()).toBe(401);
  await enlace(pc, U1);
  // El PIN viejo no sobrevive a la contraseña nueva: hay que crear otro.
  await clave(); expect(await entra()).toBe(401);
  expect((await llamar(tablet, 'POST', '/auth/pin', { clave: CLAVE, pin: PIN })).s).toBe(200);
  expect(await entra()).toBe(200);
  expect((await llamar(pc, 'POST', `/usuarios/${U2}/salir`, {})).s).toBe(200);
  expect(await entra()).toBe(401);
  await clave(); expect(await entra()).toBe(200);
  expect((await llamar(pc, 'PUT', `/usuarios/${U2}`, { rol: 'cajero', activo: false })).s).toBe(200);
  expect(await entra()).toBe(401);
}, 30_000);
