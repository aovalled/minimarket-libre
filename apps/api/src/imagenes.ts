import { Hono } from 'hono';
import { Fallo, auditar, borrarArchivo, exige, guardarArchivo, leerArchivo, type App, type C } from './base';

// El tipo se decide por los primeros bytes, no por lo que diga el navegador. El XML se entrega como texto para que nunca se ejecute.
export function tipoReal(b: Uint8Array) {
  const s = String.fromCharCode(...b.subarray(0, 12));
  return b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : s.startsWith('\x89PNG') ? 'image/png' : s.startsWith('RIFF') && s.endsWith('WEBP') ? 'image/webp' : s.startsWith('%PDF') ? 'application/pdf' : /^(\xef\xbb\xbf)?<\?xml|^<(EnvioDTE|DTE)/.test(s) ? 'text/plain; charset=utf-8' : null;
}
const FUENTE = 'https://world.openfoodfacts.org/api/v2/product/', FOTOS = 'https://images.openfoodfacts.org/';
type Publico = { nombre: string; foto: string | null; categorias: string[] };
/** Base pública y gratuita de códigos. Solo se envía el código de barra, ningún dato de la tienda. */
async function buscarPublico(codigo: string): Promise<Publico | null> {
  if (!/^\d{8,14}$/.test(codigo)) return null;
  const r = await fetch(`${FUENTE}${codigo}.json?fields=product_name_es,product_name,brands,quantity,image_front_small_url,categories_tags`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; barcode-lookup)' }, signal: AbortSignal.timeout(5000) });
  const p = r.ok ? (await r.json<any>()).product : null, base = String(p?.product_name_es || p?.product_name || '').trim();
  if (!base) return null;
  const marca = String(p.brands ?? '').split(',')[0].trim(), junta = (a: string, x: string) => (x && !a.toLowerCase().includes(x.toLowerCase()) ? `${a} ${x}` : a);
  const foto = String(p.image_front_small_url ?? '');
  return { nombre: junta(junta(base, marca), String(p.quantity ?? '').trim()).slice(0, 120), foto: foto.startsWith(FOTOS) ? foto : null, categorias: (p.categories_tags ?? []).slice(0, 20).map(String) };
}
async function ponerFoto(c: C, id: string, datos: Uint8Array) {
  const tipo = tipoReal(datos);
  if (!tipo?.startsWith('image/') || datos.length > 3e6) throw new Fallo(400, 'foto', 'Usa una foto JPG, PNG o WebP de hasta 3 MB.');
  const llave = `${c.get('yo').negocio_id}/productos/${id}/${crypto.randomUUID()}`;
  await guardarArchivo(c.env, llave, datos, tipo);
  await cambiarFoto(c, id, llave);
}
/** La foto anterior se borra: si no, se acumula en el espacio gratis. */
async function cambiarFoto(c: C, id: string, llave: string | null) {
  const db = c.env.DB, n = c.get('yo').negocio_id, vieja = await db.prepare('SELECT foto FROM productos WHERE id = ? AND negocio_id = ?').bind(id, n).first<string>('foto');
  await db.prepare('UPDATE productos SET foto = ? WHERE id = ? AND negocio_id = ?').bind(llave, id, n).run();
  if (vieja) await borrarArchivo(c.env, vieja).catch(() => {});
}
export const imagenes = new Hono<App>();
imagenes.get('/publico/:codigo', exige('editar_productos'), async (c) => c.json((await buscarPublico(c.req.param('codigo')).catch(() => null)) ?? { nombre: null }));
// La foto pasa por aquí para que el navegador no hable con otros sitios. La persona la ve y decide si la usa.
imagenes.get('/publico/:codigo/foto', exige('editar_productos'), async (c) => {
  const foto = (await buscarPublico(c.req.param('codigo')).catch(() => null))?.foto, r = foto ? await fetch(foto, { signal: AbortSignal.timeout(8000) }).catch(() => null) : null, datos = r?.ok ? new Uint8Array(await r.arrayBuffer()) : null, tipo = datos && tipoReal(datos);
  if (!datos || !tipo?.startsWith('image/') || datos.length > 3e6) throw new Fallo(404, 'foto', 'No encontramos una foto en internet.');
  return c.body(datos, 200, { 'Content-Type': tipo });
});
imagenes.get('/:id/foto', async (c) => {
  const llave = await c.env.DB.prepare('SELECT foto FROM productos WHERE id = ? AND negocio_id = ?').bind(c.req.param('id'), c.get('yo').negocio_id).first<string>('foto'), o = llave && (await leerArchivo(c.env, llave));
  if (!o) throw new Fallo(404, 'foto', 'Este producto no tiene foto.');
  return c.body(o.body, 200, { 'Content-Type': o.tipo ?? 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
});
const existe = async (c: C) => {
  const p = await c.env.DB.prepare('SELECT id, nombre FROM productos WHERE id = ? AND negocio_id = ?').bind(c.req.param('id') ?? '', c.get('yo').negocio_id).first<{ id: string; nombre: string }>();
  if (!p) throw new Fallo(404, 'producto', 'No encontramos ese producto.');
  return p;
};
imagenes.put('/:id/foto', exige('editar_productos'), async (c) => {
  const p = await existe(c);
  if (Number(c.req.header('content-length') ?? 0) > 3e6) throw new Fallo(413, 'foto', 'La foto pesa más de 3 MB.');
  await ponerFoto(c, p.id, new Uint8Array(await c.req.arrayBuffer()));
  await auditar(c, 'foto_producto', { producto: p.nombre }).run();
  return c.json({ ok: true });
});
imagenes.delete('/:id/foto', exige('editar_productos'), async (c) => {
  const p = await existe(c);
  await cambiarFoto(c, p.id, null);
  return c.json({ ok: true });
});
