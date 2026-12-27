import { afterAll, beforeAll, expect, test } from 'vitest';
import { nuevoToken, sha256 } from '../src/acceso';
import type { Env } from '../src/base';
import app from '../src/index';
import { entorno } from './entorno';

let env: Env, cerrar: () => Promise<void>;
const O = 'http://localhost:8790', cuentas: Record<string, string> = {};
async function llamar(quien: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await app.request(`${O}/api/v1${ruta}`, { method: metodo, headers: { origin: O, cookie: cuentas[quien] }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }, env);
  return { s: r.status, j: await r.json<any>() };
}
const hechos = async (quien: string) => { const { j } = await llamar(quien, 'GET', '/guia'); return [j.activa, j.pasos.filter((p: any) => p.hecho).map((p: any) => p.id).join()]; };
beforeAll(async () => {
  const p = await entorno();
  cerrar = p.dispose; env = p.env;
  for (const rol of ['duena', 'cajero', 'contador']) {
    const t = nuevoToken();
    await env.DB.batch([env.DB.prepare('INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?1, ?2, ?1, ?1, ?1, 0)').bind(rol, 'tienda'), env.DB.prepare('INSERT INTO sesiones VALUES (?, ?, ?, 0, ?)').bind(await sha256(t), rol, '', Date.now() + 9e12)]);
    cuentas[rol] = `ml_sesion=${t}`;
  }
}, 60_000);
afterAll(() => cerrar());

test('la guía avanza con lo que pasa en la tienda, se marca a mano, se salta y se repite', async () => {
  const nueva = await llamar('duena', 'GET', '/guia');
  expect(nueva.j).toEqual({ activa: true, pasos: ['datos', 'productos', 'turno', 'venta', 'cierre'].map((id) => ({ id, hecho: false })) });
  expect((await llamar('cajero', 'GET', '/guia')).j.pasos.map((p: any) => p.id)).toEqual(['turno', 'venta', 'cierre']);
  expect((await llamar('contador', 'GET', '/guia')).s).toBe(403);

  await llamar('duena', 'POST', '/turnos', { id: crypto.randomUUID(), inicial: 10_000, en: Date.now() });
  expect(await hechos('duena')).toEqual([true, 'turno']);
  expect(await hechos('cajero')).toEqual([true, '']); // lo abrió otra persona
  await llamar('duena', 'PUT', '/guia', { accion: 'marcar', paso: 'datos' });
  expect(await hechos('duena')).toEqual([true, 'datos,turno']);

  await llamar('duena', 'PUT', '/guia', { accion: 'cerrar' });
  expect((await hechos('duena'))[0]).toBe(false);
  expect((await hechos('cajero'))[0]).toBe(true); // cada persona tiene la suya
  await llamar('duena', 'PUT', '/guia', { accion: 'repetir' });
  expect(await hechos('duena')).toEqual([true, '']);
  expect((await llamar('duena', 'PUT', '/guia', { accion: 'marcar' })).s).toBe(400);
});
