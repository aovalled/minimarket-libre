// Base local en memoria, con las mismas migraciones que internet.
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler';
import type { Env } from '../src/base';
import { derivarClave } from '../src/claves';

export async function entorno() {
  const p = await getPlatformProxy<Env>({ configPath: 'wrangler.jsonc', persist: false });
  // Los Durable Objects no corren en esta prueba: el cálculo de la contraseña es el mismo, sin el viaje.
  const env = { ...p.env, CLAVES: { idFromName: (x: string) => x, get: () => ({ derivar: async (clave: string, sal: Uint8Array) => derivarClave(clave, sal) }) } } as unknown as Env;
  for (const f of readdirSync('migrations').sort()) await env.DB.batch(unstable_splitSqlQuery(readFileSync(`migrations/${f}`, 'utf8')).map((q) => env.DB.prepare(q)));
  return { env, dispose: p.dispose };
}
/** Una contraseña guardada como lo hace la API, para personas creadas directo en la base. */
export const guardada = async (clave: string) => { const sal = Buffer.alloc(16, 7); return `${sal.toString('hex')}$${Buffer.from(await derivarClave(clave, sal)).toString('hex')}`; };
