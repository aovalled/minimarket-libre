import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { acceso, conSesion } from './acceso';
import { Fallo, type App } from './base';
import { borrar } from './borrar';
import { turnos, ventas } from './caja';
import { compras, proveedores } from './compras';
import { clientes } from './clientes';
import { contabilidad } from './contabilidad';
import { celular, escaner } from './escaner';
import { gestion } from './gestion';
import { guia } from './guia';
import { imagenes } from './imagenes';
import { casa, inventario, pedidos } from './inventario';
import { plata } from './plata';
import { reportes, sugerencias } from './reportes';
import { catalogo, productos } from './productos';

const app = new Hono<App>().basePath('/api/v1');
app.onError((e, c) => {
  const seguimiento = crypto.randomUUID().slice(0, 8);
  if (e instanceof Fallo) return c.json({ codigo: e.codigo, mensaje: e.message, seguimiento }, e.status);
  console.error('error', seguimiento, e.name, e.message.slice(0, 200)); // sin datos personales
  return c.json({ codigo: 'interno', mensaje: 'Algo falló de nuestro lado. Prueba de nuevo.', seguimiento }, 500);
});
app.notFound((c) => c.json({ codigo: 'ruta', mensaje: 'No existe.', seguimiento: '' }, 404));
app.use(async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('origin') !== new URL(c.req.url).origin) throw new Fallo(403, 'origen', 'Esta acción debe hacerse desde la página de la tienda.');
  await next();
  if (c.res.status === 101) return; // canal en vivo del celular
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'private, no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});
// Antes de entrar solo se aceptan formularios cortos; después, hasta una foto de factura.
const tope = (maxSize: number) => bodyLimit({ maxSize, onError: () => { throw new Fallo(413, 'tamano', 'Lo que enviaste pesa demasiado.'); } });
app.use('/auth/*', tope(10_000));
app.use('/celular/*', tope(10_000));
app.use(tope(11e6));
app.route('/auth', acceso);
app.route('/celular', celular);
app.use(conSesion);
app.route('/', borrar);
app.route('/turnos', turnos);
app.route('/ventas', ventas);
app.route('/catalogo', catalogo);
app.route('/productos', productos);
app.route('/productos', imagenes);
app.route('/escaner', escaner);
app.route('/plata', plata);
app.route('/inventario', inventario);
app.route('/casa', casa);
app.route('/pedidos', pedidos);
app.route('/sugerencias', sugerencias);
app.route('/reportes', reportes);
app.route('/clientes', clientes);
app.route('/guia', guia);
app.route('/contabilidad', contabilidad);
app.route('/proveedores', proveedores);
app.route('/compras', compras);
app.route('/', gestion);
export default app;
