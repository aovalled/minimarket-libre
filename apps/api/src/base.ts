import { puede, type Permiso, type Rol } from '#domain';
import type { Context, MiddlewareHandler } from 'hono';
import type { ZodType, output } from 'zod';

export type Env = { DB: D1Database; FOTOS: KVNamespace; CANAL: DurableObjectNamespace; CLAVES: DurableObjectNamespace<Claves>; CLAVE_INSTALACION?: string; URL_CELULAR?: string };
/** Hace el cálculo lento de las contraseñas fuera del pedido web, que en el plan gratis tiene solo 10 ms de CPU. */
export type Claves = Rpc.DurableObjectBranded & { derivar(clave: string, sal: Uint8Array): Promise<Uint8Array> };
/** En internet la dirección nunca es localhost: solo ahí se permite http y cookies sin Secure. */
export const esLocal = (url: string) => new URL(url).hostname === 'localhost';
// shortcut: fotos en KV, gratis hasta 1 GB y 1.000 al día; si se llena, pasar a R2 (pide tarjeta) cambiando estas tres funciones.
export const guardarArchivo = (e: Env, llave: string, datos: Uint8Array, tipo: string) => e.FOTOS.put(llave, datos, { metadata: { tipo } });
export const borrarArchivo = (e: Env, llave: string) => e.FOTOS.delete(llave);
export async function leerArchivo(e: Env, llave: string): Promise<{ body: ReadableStream; tipo?: string } | null> {
  const { value, metadata } = await e.FOTOS.getWithMetadata<{ tipo: string }>(llave, 'stream');
  return value && { body: value, tipo: metadata?.tipo };
}
export type Yo = { id: string; negocio_id: string; usuario: string; nombre: string; rol: Rol };
export type App = { Bindings: Env; Variables: { yo: Yo; seguimiento: string } };
export type C = Context<App>;

export class Fallo extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 429, public codigo: string, mensaje: string) { super(mensaje); }
}
export async function validar<T extends ZodType>(c: C, esquema: T): Promise<output<T>> {
  const r = esquema.safeParse(await c.req.json().catch(() => null));
  if (!r.success) {
    const i = r.error.issues[0];
    throw new Fallo(400, 'datos', i.code === 'custom' || /[.]$/.test(i.message) ? i.message : `Revisa este dato: ${i.path.join(' ') || 'formulario'}.`);
  }
  return r.data;
}
export const exige = (p: Permiso): MiddlewareHandler<App> => async (c, next) => {
  if (!puede(c.get('yo').rol, p)) throw new Fallo(403, 'permiso', 'Tu cuenta no puede hacer esto. Pídelo a la dueña o al dueño.');
  await next();
};
export const auditar = (c: C, accion: string, detalle: Record<string, unknown> = {}, yo = c.get('yo')) =>
  c.env.DB.prepare('INSERT INTO auditoria (negocio_id, usuario_id, accion, detalle, creada_en) VALUES (?, ?, ?, ?, ?)').bind(yo.negocio_id, yo.id, accion, JSON.stringify(detalle), Date.now());
export const esRepetido = (e: unknown) => /UNIQUE constraint/i.test(String((e as Error)?.message));
/** El reloj de la tablet puede estar adelantado: nunca se acepta una hora futura. */
export const horaReal = (ms: number) => Math.min(ms, Date.now());
export async function mesAbierto(c: C, fecha: string) {
  if (await c.env.DB.prepare('SELECT 1 FROM meses_cerrados WHERE negocio_id = ? AND mes = ?').bind(c.get('yo').negocio_id, fecha.slice(0, 7)).first()) throw new Fallo(409, 'mes_cerrado', 'Ese mes ya está cerrado en contabilidad. Usa una fecha de un mes abierto.');
}
