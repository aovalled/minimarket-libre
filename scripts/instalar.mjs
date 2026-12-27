// Instala o actualiza la tienda en la cuenta gratis de Cloudflare: npm run instalar
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { pasarDatos } from './anterior.mjs';
import { obligatorio, wrangler } from './wrangler.mjs';

const paso = (t) => console.log(`\n== ${t}`), SECRETO = 'CLAVE_INSTALACION';
if (existsSync('wrangler-anterior.jsonc')) { writeFileSync('wrangler.jsonc', pasarDatos(readFileSync('wrangler-anterior.jsonc', 'utf8'), readFileSync('wrangler.jsonc', 'utf8'))); console.log('Se usarán los datos de tu tienda ya instalada.'); }
paso('1 de 4: tu cuenta de Cloudflare');
const quien = wrangler(['whoami', '--json'], { mudo: true });
let entrar = !quien.bien;
// En un computador prestado podría estar conectada la cuenta de otra persona.
if (!entrar) {
  console.log(`Este computador ya está conectado a esta cuenta: ${JSON.parse(quien.texto).accounts.map((c) => c.name).join(', ')}`);
  const leer = createInterface({ input: process.stdin, output: process.stdout }), r = await leer.question('¿Es la tuya y quieres instalar ahí? Escribe si o no: ');
  leer.close();
  if (!/^s[ií]?$/i.test(r.trim())) { obligatorio(['logout']); entrar = true; }
}
if (entrar) { console.log('Se abre el navegador. Entra a tu cuenta y aprieta Allow o Authorize.'); obligatorio(['login']); }
paso('2 de 4: preparar la página');
await import('./construir.mjs');
paso('3 de 4: publicar. Si pregunta en inglés por un "workers.dev subdomain", responde y y elige un nombre para tu dirección');
await import('./publicar.mjs');
paso('4 de 4: clave de instalación');
const hay = JSON.parse(obligatorio(['secret', 'list', '--format', 'json'], { mudo: true }).texto).some((s) => s.name === SECRETO);
if (hay && !process.argv.includes('clave-nueva')) console.log('Ya estaba puesta. Si la perdiste y todavía no creas tu tienda: npm run instalar -- clave-nueva');
else {
  const clave = randomBytes(10).toString('hex').match(/.{4}/g).join('-');
  obligatorio(['secret', 'put', SECRETO], { mudo: true, entrada: clave });
  console.log(`Tu clave de instalación es:\n\n    ${clave}\n\nAnótala. La página te la pide una sola vez, al crear tu tienda.`);
}
console.log('\nListo. Abre la dirección que termina en .workers.dev, más arriba en esta pantalla.');
