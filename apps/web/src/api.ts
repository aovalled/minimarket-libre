export class ErrorApi extends Error { constructor(public estado: number, public codigo: string, mensaje: string) { super(mensaje); } }
/** Sin respuesta útil del servidor: se guarda y se reintenta. */
export const sinRed = (e: unknown) => !(e instanceof ErrorApi) || e.estado >= 500;

export async function api<T = any>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const archivo = cuerpo instanceof Blob;
  const r = await fetch('/api/v1' + ruta, {
    method: metodo, signal: AbortSignal.timeout(archivo ? 60_000 : 12_000),
    headers: cuerpo === undefined || archivo ? undefined : { 'Content-Type': 'application/json' },
    body: archivo ? cuerpo : cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  }).catch(() => { throw new Error('No hay conexión. Revisa el internet y prueba de nuevo.'); });
  const j = await r.json().catch(() => null);
  if (!r.ok || j === null) throw new ErrorApi(r.ok ? 502 : r.status, j?.codigo ?? 'interno', j?.mensaje ?? 'Algo falló de nuestro lado. Prueba de nuevo.');
  return j;
}
