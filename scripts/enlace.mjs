// Para quien perdió su contraseña y no tiene a otra dueña o dueño que le haga un enlace.
// Uso: npm run enlace -- <usuario> https://tu-direccion.workers.dev
import { createHash, randomBytes } from 'node:crypto';
import { obligatorio } from './wrangler.mjs';

const [usuario, sitio, donde = '--remote'] = process.argv.slice(2);
if (!/^[a-z0-9._-]{3,40}$/.test(usuario ?? '') || !/^https?:\/\/[^/]+$/.test(sitio ?? '')) { console.error('Uso: npm run enlace -- <usuario> https://tu-direccion.workers.dev'); process.exit(1); }
const t = randomBytes(32).toString('hex'), sql = `INSERT INTO invitaciones (hash, usuario_id, vence_en) SELECT '${createHash('sha256').update(t).digest('hex')}', id, ${Date.now() + 864e5} FROM usuarios WHERE usuario = '${usuario}' AND activo = 1 RETURNING usuario_id`;
const r = JSON.parse(obligatorio(['d1', 'execute', 'DB', donde, '--json', '--command', sql], { mudo: true }).texto);
if (!r[0].results.length) { console.error(`No hay una persona con acceso que se llame "${usuario}".`); process.exit(1); }
console.log(`${sitio}/#clave=${t}\n\nSirve una vez y vence en 24 horas. Ábrelo solo tú: con él se crea la contraseña nueva.`);
