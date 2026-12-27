import { TASA_IVA, plano } from '#domain';

export type Fila = { codigo: string; nombre: string; categoria: string; precio: number; costo_m: number; stock: number };
const NOMBRES: Record<string, string[]> = { codigo: ['codigo', 'codigo de barra', 'codigo de barras', 'barra', 'ean', 'sku'], nombre: ['nombre', 'producto', 'descripcion', 'detalle', 'articulo'], categoria: ['categoria', 'familia', 'rubro'], precio: ['precio', 'precio venta', 'precio de venta', 'venta', 'pvp'], costo: ['costo', 'precio costo', 'costo unitario', 'precio compra'], stock: ['stock', 'cantidad', 'existencia', 'unidades'] };

/** Excel en Chile guarda el CSV con ; y a veces sin UTF-8. */
export const texto = (b: ArrayBuffer) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
export function celdas(t: string): string[][] {
  const s = t.replace(/^\ufeff/, ''), cab = s.split(/\r?\n/, 1)[0], sep = [';', '\t', ','].reduce((a, b) => (cab.split(b).length > cab.split(a).length ? b : a)), filas: string[][] = [[]];
  let celda = '', dentro = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (dentro) { if (c !== '"') celda += c; else if (s[i + 1] === '"') { celda += '"'; i++; } else dentro = false; }
    else if (c === '"' && !celda) dentro = true;
    else if (c === sep || c === '\n') { filas.at(-1)!.push(celda.trim()); celda = ''; if (c === '\n') filas.push([]); }
    else celda += c;
  }
  filas.at(-1)!.push(celda.trim());
  return filas.filter((f) => f.some(Boolean));
}
/** "$1.790", "1790" o "1.790,00" son 1790. Vacío es 0; algo que no es un número, null. */
export const numero = (x: string) => { const s = x.replace(/[$\s]/g, ''); return !s ? 0 : /^\d[\d.,]*$/.test(s) ? +s.replace(/[.,]\d{1,2}$/, '').replace(/[.,]/g, '') : null; };

/** Lo que sirve y lo que no, con la fila de la planilla para poder corregirla. */
export function leerPlanilla(t: string, costoConIva: boolean): { filas: Fila[]; malas: { fila: number; que: string }[] } {
  const [cab = [], ...resto] = celdas(t), col = Object.fromEntries(Object.entries(NOMBRES).map(([k, ns]) => [k, cab.findIndex((c) => ns.includes(plano(c)))]));
  if (col.nombre < 0 || col.precio < 0) throw new Error('La primera fila debe tener los títulos, al menos "nombre" y "precio". Usa la planilla de ejemplo.');
  const filas: Fila[] = [], malas: { fila: number; que: string }[] = [], vistos = new Set<string>();
  resto.forEach((f, i) => {
    const v = (k: string) => (col[k] < 0 ? '' : (f[col[k]] ?? '')), nombre = v('nombre').slice(0, 120), codigo = v('codigo').replace(/\s/g, ''), precio = numero(v('precio')), costo = numero(v('costo')), stock = numero(v('stock'));
    const que = !nombre ? 'falta el nombre' : !precio ? `el precio de ${nombre} no es un número` : costo == null ? `el costo de ${nombre} no es un número` : stock == null ? `el stock de ${nombre} no es un número`
      : /e\+/i.test(codigo) ? `Excel cambió el código de ${nombre}. Pon esa columna como texto` : !/^[\x21-\x7e]{0,64}$/.test(codigo) ? `el código de ${nombre} no es válido` : vistos.has(plano(nombre)) || (codigo && vistos.has('#' + codigo)) ? `${nombre} está repetido` : '';
    if (que) { malas.push({ fila: i + 2, que }); return; }
    vistos.add(plano(nombre)); if (codigo) vistos.add('#' + codigo);
    filas.push({ codigo, nombre, categoria: v('categoria').slice(0, 40), precio: precio!, costo_m: Math.round(costo! * (costoConIva ? 1e5 / (100 + TASA_IVA) : 1000)), stock: stock! });
  });
  return { filas, malas };
}
