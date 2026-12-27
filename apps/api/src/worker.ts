import { DurableObject } from 'cloudflare:workers';
import { nombreTienda } from './acceso';
import { esLocal, type Env } from './base';
import { derivarClave } from './claves';
import app from './index';

/** Canal en vivo entre el celular y la caja. Solo reenvía códigos: no guarda nada. */
export class Canal extends DurableObject {
  async fetch(r: Request) {
    if (new URL(r.url).pathname === '/enviar') {
      const cajas = this.ctx.getWebSockets(), texto = await r.text();
      for (const w of cajas) w.send(texto);
      return new Response(String(cajas.length));
    }
    if (new URL(r.url).pathname === '/cerrar') {
      for (const w of this.ctx.getWebSockets()) w.close(1000, 'fin');
      return new Response('0');
    }
    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor);
    return new Response(null, { status: 101, webSocket: cliente });
  }
  webSocketMessage() { /* la caja solo escucha */ }
}
/** Revisar una contraseña usa unos 150 ms de CPU: el plan gratis da 10 ms a un pedido web, pero 30 s a un Durable Object. No guarda nada. */
export class Claves extends DurableObject {
  derivar(clave: string, sal: Uint8Array) { return derivarClave(clave, sal); }
}
export default {
  // La contraseña nunca viaja sin cifrar: http pasa a https antes de mostrar nada.
  async fetch(r: Request, env: Env & { ASSETS: Fetcher }, ctx: ExecutionContext) {
    const u = new URL(r.url);
    if (!esLocal(r.url) && u.protocol === 'http:') { u.protocol = 'https:'; return Response.redirect(u.href, 308); }
    // Al instalar la página como aplicación, el ícono lleva el nombre de la tienda.
    if (u.pathname === '/manifest.webmanifest') {
      const m = await (await env.ASSETS.fetch(new Request(u))).json<object>(), name = await nombreTienda(env.DB);
      return Response.json({ ...m, name, short_name: name.slice(0, 20) }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' } });
    }
    return u.pathname === '/' ? env.ASSETS.fetch(r) : app.fetch(r, env, ctx);
  },
};
