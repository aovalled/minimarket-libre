// Carga en bloque lo que se baja del SII: el ZIP o los XML del respaldo (con productos) y el CSV del Registro de Compras (solo totales).
import { leerDte, rutPlano, textoXml, type Dte } from './dte';

export type DocSii = Pick<Dte, 'tipo' | 'folio' | 'fecha' | 'rut' | 'proveedor' | 'otros' | 'total'> & { k: string; xml?: string };
type Leido = { docs: DocSii[]; notas: number; malos: string[] };
export const claveSii = (rut: string, tipo: string, folio: string) => `${rutPlano(rut)}-${tipo}-${folio.replace(/\s/g, '').replace(/^0+(?=.)/, '').toUpperCase()}`;

/** Un ZIP trae su índice al final; el navegador ya sabe descomprimir. */
async function abrirZip(b: ArrayBuffer): Promise<{ nombre: string; datos: ArrayBuffer }[]> {
  const v = new DataView(b), r: { nombre: string; datos: ArrayBuffer }[] = [];
  let fin = b.byteLength - 22;
  while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('El ZIP está incompleto. Bájalo otra vez.');
  for (let i = v.getUint16(fin + 10, true), p = v.getUint32(fin + 16, true); i > 0; i--) {
    const largo = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), de = v.getUint32(p + 42, true), nombre = new TextDecoder().decode(new Uint8Array(b, p + 46, n));
    const ini = de + 30 + v.getUint16(de + 26, true) + v.getUint16(de + 28, true), trozo = new Blob([b.slice(ini, ini + largo)]);
    if (nombre.startsWith('xl/')) throw new Error('Es un Excel. Sube el archivo CSV tal como lo entrega el SII, sin guardarlo desde Excel.');
    if (/\.xml$/i.test(nombre)) r.push({ nombre, datos: await (v.getUint16(p + 10, true) ? new Response(trozo.stream().pipeThrough(new DecompressionStream('deflate-raw'))) : new Response(trozo)).arrayBuffer() });
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  if (!r.length) throw new Error('Ese ZIP no trae facturas en XML.');
  return r;
}

export function leerCsv(t: string, nombre = ''): Leido {
  const [cab, ...filas] = t.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map((l) => l.split(';')), r: Leido = { docs: [], notas: 0, malos: [] };
  if (['RUT Proveedor', 'Folio', 'Fecha Docto', 'Monto Total'].some((x) => !cab.includes(x))) throw new Error('Ese CSV no es el Registro de Compras del SII. Baja el detalle de compras, no el resumen.');
  // Con un solo tipo de documento, el SII no pone la columna y lo dice en el nombre del archivo.
  const unico = /_(\d{2})\D*\.csv$/i.exec(nombre)?.[1] ?? '33';
  for (const f of filas) {
    const c = (k: string) => (f[cab.indexOf(k)] ?? '').trim(), n = (k: string) => Number(c(k)) || 0;
    if (!c('Nro')) continue; // Segunda línea de la misma factura: otro impuesto, ya sumado en el total.
    const td = cab.includes('Tipo Doc') ? c('Tipo Doc') : unico, [d, m, a] = c('Fecha Docto').split('/');
    if (td === '61' || td === '56') { r.notas++; continue; }
    if (td !== '33' && td !== '34') { r.malos.push(`Folio ${c('Folio')}: tipo ${td}`); continue; }
    r.docs.push({ k: claveSii(c('RUT Proveedor'), 'factura', c('Folio')), tipo: 'factura', folio: c('Folio'), fecha: `${a}-${m}-${d}`, rut: c('RUT Proveedor'), proveedor: c('Razon Social'), total: n('Monto Total'), otros: Math.max(0, n('Monto Total') - n('Monto Exento') - n('Monto Neto') - n('Monto IVA Recuperable') - n('Monto Iva No Recuperable')) });
  }
  return r;
}

export function leerXml(t: string, nombre: string): Leido {
  const r: Leido = { docs: [], notas: 0, malos: [] }, partes = t.match(/<(?:\w+:)?Documento[\s>][\s\S]*?<\/(?:\w+:)?Documento>/g) ?? [];
  if (!partes.length) r.malos.push(nombre);
  for (const x of partes) {
    if (/<(?:\w+:)?TipoDTE>\s*(61|56)\s*</.test(x)) { r.notas++; continue; }
    try { const { tipo, folio, fecha, rut, proveedor, otros, total } = leerDte(x); r.docs.push({ k: claveSii(rut, tipo, folio), tipo, folio, fecha, rut, proveedor, otros, total, xml: `<?xml version="1.0" encoding="UTF-8"?>\n<DTE>${x}</DTE>` }); } catch { r.malos.push(nombre); }
  }
  return r;
}

export async function leerSii(archivos: File[]): Promise<Leido> {
  const r: Leido = { docs: [], notas: 0, malos: [] };
  for (const a of archivos) {
    if (a.size > 20e6) throw new Error(`${a.name} es demasiado grande.`);
    const b = await a.arrayBuffer(), zip = new Uint8Array(b, 0, Math.min(2, b.byteLength)).join() === '80,75';
    const partes = zip ? (await abrirZip(b)).map((x) => leerXml(textoXml(x.datos), x.nombre)) : [/\.csv$/i.test(a.name) ? leerCsv(texto(b), a.name) : leerXml(textoXml(b), a.name)];
    for (const x of partes) { r.docs.push(...x.docs); r.notas += x.notas; r.malos.push(...x.malos); }
  }
  return r;
}
const texto = (b: ArrayBuffer) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('latin1').decode(b); } };

/** Junta lo nuevo con lo pendiente. El XML reemplaza al CSV, nunca al revés. Primero lo más antiguo: así el último costo es el más reciente. */
export function juntar(antes: DocSii[], nuevos: DocSii[]) {
  const m = new Map(antes.map((x) => [x.k, x]));
  for (const x of nuevos) if (x.xml || !m.get(x.k)?.xml) m.set(x.k, x);
  return [...m.values()].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.k.localeCompare(b.k));
}
