// Un código leído (celular, cámara o lector) llega a la pantalla que está arriba.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { normCodigo } from '#domain';
import { ErrorApi } from './api';
import { alSalir, escribir, leer, pedir } from './tienda';

type F = (codigo: string) => void;
const pila: F[] = [];
export function emitir(c: string) {
  const k = normCodigo(c);
  dispatchEvent(new Event('ml-codigo'));
  if (pila.length) return pila[pila.length - 1](k);
  location.hash = 'vender';
  setTimeout(() => pila.at(-1)?.(k), 500);
}
export function useCodigo(f: F) {
  const r = useRef(f);
  r.current = f;
  useEffect(() => { const g: F = (c) => r.current(c); pila.push(g); return () => { pila.splice(pila.indexOf(g), 1); }; }, []);
}
// Lector físico sin un campo elegido: escribe rápido y termina en Enter.
let junto = '', ultima = 0;
addEventListener('keydown', (e) => {
  if ((document.activeElement as HTMLElement | null)?.matches('input,select,textarea') || e.ctrlKey || e.metaKey || e.altKey) { junto = ''; return; }
  if (e.timeStamp - ultima > 120) junto = '';
  ultima = e.timeStamp;
  if (e.key === 'Enter' && junto.length >= 6) { e.preventDefault(); const c = junto; junto = ''; emitir(c); }
  else if (/^[\x21-\x7e]$/.test(e.key)) junto += e.key;
});

type Estado = 'no' | 'esperando' | 'listo';
let estado: Estado = 'no', id: string | null = null, ws: WebSocket | null = null;
const oyentes = new Set<() => void>(), poner = (x: Estado) => { estado = x; oyentes.forEach((f) => f()); };
export const useCelular = () => useSyncExternalStore((f) => (oyentes.add(f), () => oyentes.delete(f)), () => estado);

function abrir() {
  const mio = id!, w = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/escaner/${mio}/canal`);
  ws?.close(); ws = w;
  w.onopen = () => void pedir('GET', '/escaner/' + mio).then((r) => { if (id === mio && r.listo) poner('listo'); }, () => {});
  w.onmessage = (e) => { const m = JSON.parse(e.data as string) as { listo?: boolean; codigo?: string }; poner('listo'); if (m.codigo) emitir(m.codigo); };
  w.onclose = () => { if (ws === w && id === mio) setTimeout(() => void seguir(mio), 2000); };
}
/** Vuelve a escuchar después de recargar o de un corte. Si el servidor ya olvidó el celular, se desconecta. */
async function seguir(k: string) {
  if (id !== k) return;
  try { const r = await pedir('GET', '/escaner/' + k); if (id === k) { poner(r.listo ? 'listo' : 'esperando'); abrir(); } } catch (e) {
    if (e instanceof ErrorApi && [401, 403, 404].includes(e.estado)) olvidar(); else setTimeout(() => void seguir(k), 5000);
  }
}
function olvidar() { id = null; ws?.close(); ws = null; poner('no'); void escribir('escaner', null); }
export async function conectar(): Promise<string> {
  await desconectar();
  const r = await pedir<{ id: string; url: string }>('POST', '/escaner');
  id = r.id; await escribir('escaner', id); poner('esperando'); abrir();
  return r.url;
}
export async function desconectar() { const k = id; if (!k) return; olvidar(); await pedir('DELETE', '/escaner/' + k).catch(() => {}); }
export async function recordarCelular() { const k = await leer<string | null>('escaner'); if (k && !id) { id = k; void seguir(k); } }
alSalir.push(desconectar);
