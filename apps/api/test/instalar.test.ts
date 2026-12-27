// Primera vez: crear la tienda con la clave de instalación.
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno } from './entorno';

let env: Env, cerrar: () => Promise<void>;
const O = 'http://localhost:8790', LLAVE = 'clave-de-instalacion-larga', DATOS = { llave: LLAVE, negocio: 'Almacén Don Tito', nombre: 'Rosa', usuario: 'rosa', clave: 'una frase larga de prueba' };
async function llamar(metodo: string, ruta: string, cuerpo?: unknown, e: Partial<Env> = {}, extra: Record<string, string> = {}) {
  const r = await app.request(`${O}/api/v1${ruta}`, { method: metodo, headers: { origin: O, ...extra }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }, { ...env, CLAVE_INSTALACION: LLAVE, ...e });
  return { s: r.status, j: await r.json<any>(), cookie: (r.headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}
const instalar = (cambio: object = {}, e: Partial<Env> = {}) => llamar('POST', '/auth/instalar', { ...DATOS, ...cambio }, e), cuantas = () => env.DB.prepare('SELECT count(*) n FROM usuarios').first<number>('n');
beforeAll(async () => { const p = await entorno(); env = p.env; cerrar = p.dispose; }, 60_000);
beforeEach(() => env.DB.batch(['sesiones', 'equipos_usuario', 'configuracion', 'usuarios', 'intentos'].map((t) => env.DB.prepare(`DELETE FROM ${t}`))));
afterAll(() => cerrar());

test('una tienda nueva parte sin personas, productos ni ventas', async () => {
  for (const t of ['usuarios', 'productos', 'ventas', 'turnos', 'proveedores', 'compras', 'clientes', 'auditoria']) expect([t, await env.DB.prepare(`SELECT count(*) n FROM ${t}`).first('n')]).toEqual([t, 0]);
  expect((await llamar('GET', '/auth/instalar')).j).toEqual({ pendiente: true, llave: true, nombre: 'Minimarket Libre' });
});
test('la bienvenida la ve una sola vez quien crea la tienda, y la entrada muestra su nombre', async () => {
  const { cookie } = await instalar(), ver = async () => (await llamar('GET', '/yo', undefined, {}, { cookie })).j.bienvenida;
  expect(await ver()).toBe(1);
  await llamar('POST', '/bienvenida', undefined, {}, { cookie });
  expect(await ver()).toBe(0);
  expect((await llamar('GET', '/auth/instalar')).j.nombre).toBe('Almacén Don Tito');
});
test('sin clave puesta, muy corta o equivocada no se crea nada', async () => {
  expect((await instalar({}, { CLAVE_INSTALACION: undefined })).j.codigo).toBe('sin_llave');
  expect((await instalar({ llave: 'corta' }, { CLAVE_INSTALACION: 'corta' })).j.codigo).toBe('sin_llave');
  expect((await instalar({ llave: '' })).s).toBe(400);
  expect((await instalar({ llave: LLAVE + 'x' })).j.codigo).toBe('llave');
  expect((await instalar({ clave: '123456789012' })).j.codigo).toBe('debil');
  expect(await cuantas()).toBe(0);
});
test('cinco errores hacen esperar, aunque después venga la clave buena', async () => {
  for (let i = 0; i < 5; i++) expect((await instalar({ llave: 'otra' })).s).toBe(401);
  expect((await instalar()).s).toBe(429);
  expect(await cuantas()).toBe(0);
});
test('con la clave se crea la dueña, queda adentro y la tienda toma su nombre', async () => {
  const r = await instalar({ llave: ` ${LLAVE} ` });
  expect(r.s).toBe(201);
  expect((await llamar('GET', '/yo', undefined, {}, { cookie: r.cookie })).j).toMatchObject({ nombre: 'Rosa', rol: 'duena' });
  expect((await llamar('GET', '/catalogo', undefined, {}, { cookie: r.cookie })).j).toMatchObject({ productos: [], config: { nombre: 'Almacén Don Tito' } });
  expect((await llamar('POST', '/auth/entrar', { usuario: 'rosa', clave: DATOS.clave })).s).toBe(200);
  // Desde aquí la clave de instalación no sirve más, ni siquiera si se borra a la persona.
  expect((await llamar('GET', '/auth/instalar')).j.pendiente).toBe(false);
  expect((await instalar({ usuario: 'otra' })).j.codigo).toBe('instalada');
  await env.DB.prepare('UPDATE usuarios SET activo = 0, borrado_en = 1').run();
  expect((await instalar({ usuario: 'otra' })).j.codigo).toBe('instalada');
});
test('dos instalaciones a la vez: solo una queda', async () => {
  const rs = await Promise.all(['ana', 'beto', 'carla', 'dina'].map((usuario) => instalar({ usuario, negocio: usuario })));
  expect(rs.map((r) => r.s).sort()).toEqual([201, 409, 409, 409]);
  expect(await cuantas()).toBe(1);
  const queda = await env.DB.prepare("SELECT u.usuario, json_extract(c.valor, '$.nombre') tienda, n.nombre negocio FROM usuarios u JOIN configuracion c ON c.negocio_id = u.negocio_id JOIN negocios n ON n.id = u.negocio_id").first<any>();
  expect([queda.tienda, queda.negocio]).toEqual([queda.usuario, queda.usuario]);
});
