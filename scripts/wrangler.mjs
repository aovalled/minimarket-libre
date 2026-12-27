// Llama a wrangler, el programa de Cloudflare, igual en Windows, Mac y Linux.
import { spawnSync } from 'node:child_process';

/** mudo: no muestra nada y no hace preguntas; sirve para consultar. */
export function wrangler(args, { mudo = false, entrada } = {}) {
  const r = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], { encoding: 'utf8', input: entrada, stdio: mudo ? 'pipe' : [entrada === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', ...(mudo ? { CI: 'true' } : {}) } });
  return { bien: r.status === 0, texto: r.stdout ?? '', error: r.stderr ?? '' };
}
export function obligatorio(args, opciones) {
  const r = wrangler(args, opciones);
  if (!r.bien) { console.error(`\n${r.error}\nNo se pudo terminar. Copia el mensaje de arriba y busca en GUIA-INSTALACION.md, sección "Si algo falla".`); process.exit(1); }
  return r;
}
