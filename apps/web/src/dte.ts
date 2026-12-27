import type { ADICIONALES } from '#domain';

// Lee la factura electrónica chilena (XML del SII) y su timbre. Sin DOM: son etiquetas planas y así se puede probar solo.
export type LineaDte = { nombre: string; codigos: string[]; kg: boolean; exento: boolean; n: number; costo: number; adicional: number };
export type Dte = { tipo: 'factura' | 'boleta'; folio: string; fecha: string; vence: string; rut: string; proveedor: string; con_iva: boolean; otros: number; total: number; lineas: LineaDte[]; avisos: string[] };
export type Timbre = { tipo: 'factura' | 'boleta'; rut: string; folio: string; fecha: string; total: number };

const LETRAS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const texto = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (t, d, h, n) => (d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : LETRAS[n] ?? t)).replace(/\s+/g, ' ').trim();
const todas = (xml: string, k: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${k}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${k}>`, 'g'))].map((m) => m[1]);
const una = (xml: string, k: string) => texto(todas(xml, k)[0] ?? '');
const num = (xml: string, k: string) => Number(una(xml, k)) || 0;
const TIPO: Record<string, 'factura' | 'boleta'> = { 33: 'factura', 34: 'factura', 39: 'boleta', 41: 'boleta' };
// Código del impuesto en la factura → décimas de %. Los anticipos de IVA (carne, harina) no van aquí: no son costo.
const ADICIONAL: Record<string, keyof typeof ADICIONALES> = { 24: 315, 25: 205, 26: 205, 27: 100, 271: 180 };
export const rutPlano = (r: string) => r.replace(/[^\dkK]/g, '').toUpperCase();

/** Las facturas del SII vienen en ISO-8859-1; leerlas como UTF-8 rompe tildes y eñes. */
export function textoXml(b: ArrayBuffer) {
  const v = new Uint8Array(b), cab = new TextDecoder('latin1').decode(v.subarray(0, 200)), enc = /encoding=["']([\w-]+)/i.exec(cab)?.[1] ?? 'utf-8';
  try { return new TextDecoder(enc).decode(v); } catch { return new TextDecoder('latin1').decode(v); }
}

export function leerDte(xml: string): Dte {
  const docs = todas(xml, 'Documento'), d = (docs[0] ?? '').replace(/<TED[\s\S]*?<\/TED>/g, ''), cab = todas(d, 'Encabezado')[0] ?? '', codigo = una(cab, 'TipoDTE');
  if (!cab) throw new Error('Ese archivo no es una factura electrónica. Pide al proveedor el XML del SII.');
  if (codigo === '61' || codigo === '56') throw new Error(`Es una nota de ${codigo === '61' ? 'crédito' : 'débito'}, no una factura. No se registra como compra.`);
  const tipo = TIPO[codigo];
  if (!tipo) throw new Error('Ese documento no es una factura ni una boleta.');
  const avisos: string[] = [], boleta = tipo === 'boleta', bruto = una(cab, 'MntBruto') === '1', soloExento = codigo === '34' || codigo === '41', tot = todas(cab, 'Totales')[0] ?? '', total = num(tot, 'MntTotal'), exento = num(tot, 'MntExe'), neto = num(tot, 'MntNeto');
  if (docs.length > 1) avisos.push(`El archivo trae ${docs.length} documentos. Se leyó solo el primero.`);
  const filas = todas(d, 'Detalle').flatMap((x) => {
    const n = num(x, 'QtyItem') || 1, monto = num(x, 'MontoItem'), nombre = una(x, 'NmbItem'), unidad = una(x, 'UnmdItem').toUpperCase();
    if (!(monto > 0) || n < 0 || una(x, 'IndExe') === '2') { avisos.push(`"${nombre}" viene sin costo y no se agregó.`); return []; }
    return [{ nombre, n, monto, kg: /^(KG|KGS|KGR|KILO|KILOS|KILOGRAMO|KILOGRAMOS)\.?$/.test(unidad) || !Number.isInteger(n), exento: soloExento || una(x, 'IndExe') === '1', imp: boleta || bruto ? '' : una(x, 'CodImpAdic'), codigos: todas(x, 'VlrCodigo').map(texto).filter((c) => /^(\d{8}|\d{12,14})$/.test(c)) }];
  });
  // Un descuento sobre el total baja el costo de cada producto en la misma proporción.
  const suma = (e: boolean) => filas.filter((l) => l.exento === e).reduce((s, l) => s + l.monto, 0), global = todas(d, 'DscRcgGlobal').length > 0;
  const f = (e: boolean) => { const real = e ? (exento || (soloExento ? total : 0)) : boleta ? total - exento : bruto ? neto + num(tot, 'IVA') : neto; return global && real && suma(e) ? real / suma(e) : 1; }, fa = f(false), fe = f(true);
  // Solo se reparte el impuesto que alguna línea dice tener. El resto queda en otros.
  const adicional = todas(tot, 'ImptoReten').filter((t) => ADICIONAL[una(t, 'TipoImp')] && filas.some((l) => l.imp === una(t, 'TipoImp'))).reduce((s, t) => s + num(t, 'MontoImp'), 0);
  return {
    tipo, folio: una(cab, 'Folio'), fecha: una(cab, 'FchEmis'), vence: una(cab, 'FchVenc'), rut: una(cab, 'RUTEmisor'), proveedor: una(cab, 'RznSoc') || una(cab, 'RznSocEmisor'), con_iva: boleta || bruto, avisos, total,
    // Flete, anticipos y otros cargos: lo que el total trae aparte del neto, lo exento, el IVA y el impuesto adicional de cada línea.
    otros: boleta || soloExento ? 0 : Math.max(0, total - neto - exento - num(tot, 'IVA') - adicional),
    lineas: filas.map(({ monto, imp, ...l }) => ({ ...l, adicional: l.exento ? 0 : ADICIONAL[imp] ?? 0, costo: Math.round((monto * (l.exento ? fe : fa) * 1000) / l.n) / 1000 })),
  };
}

/** El timbre impreso (PDF417) trae emisor, folio, fecha y total. No trae el detalle de productos. */
export function leerTimbre(t: string): Timbre | null {
  const tipo = TIPO[una(t, 'TD')], folio = una(t, 'F'), rut = una(t, 'RE');
  return tipo && folio && rut ? { tipo, rut, folio, fecha: una(t, 'FE'), total: num(t, 'MNT') } : null;
}
