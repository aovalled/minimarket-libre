/** Nombre del sistema mientras la tienda no tiene el suyo. También está en index.html, manifest.webmanifest, package.json y wrangler.jsonc. */
export const SISTEMA = 'Minimarket Libre';
// Única fuente de cálculos de precio, IVA, caja y utilidad. Plata en pesos enteros, costos en milésimas de peso, peso en gramos.
export const TASA_IVA = 19;
export const neto = (conIva: number, exento = false) => (exento ? conIva : Math.round((conIva * 100) / (100 + TASA_IVA)));
export const conIva = (sinIva: number, exento = false) => (exento ? sinIva : Math.round((sinIva * (100 + TASA_IVA)) / 100));

/** Ley 20.956: 1 a 5 baja, 6 a 9 sube. Solo para la parte pagada en efectivo. */
export const redondeoEfectivo = (n: number) => Math.floor((n + 4) / 10) * 10;

/** cantidad: unidades, o gramos si el producto se vende por kilo. */
export const totalLinea = (precio: number, cantidad: number, porKilo: boolean) => Math.round(porKilo ? (precio * cantidad) / 1000 : precio * cantidad);
export const costoLinea = (costoM: number, cantidad: number, porKilo: boolean) => Math.round((costoM * cantidad) / (porKilo ? 1e6 : 1e3));

export const DOCUMENTOS = ['factura', 'boleta', 'nada'] as const;
export type Documento = (typeof DOCUMENTOS)[number];
export const NOMBRE_DOCUMENTO: Record<Documento, string> = { factura: 'Factura', boleta: 'Boleta', nada: 'Sin documento' };
export const pierdeIva = (d: string | undefined, exento: boolean) => !exento && (d === 'boleta' || d === 'nada');
/** Pesos de IVA que vienen dentro de un costo comprado sin factura: lo que se habría recuperado pagando lo mismo con ella. */
export const ivaPerdido = (costoM: number, d: string | undefined, exento: boolean) => { const c = Math.round(costoM / 1000); return pierdeIva(d, exento) ? c - neto(c) : 0; };
export const precioPropuesto = (costoM: number, margenPct: number, exento = false) =>
  Math.round(((costoM / 1000 / (1 - margenPct / 100)) * (exento ? 1 : 1 + TASA_IVA / 100)) / 10) * 10;

export function utilidad(precio: number, costoM: number, exento = false) {
  const n = neto(precio, exento), gana = n - Math.round(costoM / 1000);
  return { gana, margen: n ? Math.round((gana / n) * 1000) / 10 : 0 };
}

export type LineaVenta = { precio: number; cantidad: number; por_kilo: boolean; exento: boolean };
/** El descuento (% y rebaja fija de puntos) se reparte línea por línea para que las líneas siempre sumen el total. */
export function calcularVenta<L extends LineaVenta>(lineas: L[], descuentoPct = 0, rebaja = 0) {
  const antes = lineas.map((l) => totalLinea(l.precio, l.cantidad, l.por_kilo)), con = antes.map((x) => Math.round((x * (100 - descuentoPct)) / 100)), suma = con.reduce((s, x) => s + x, 0);
  let bruto = 0, afecto = 0, exento = 0, visto = 0, quitado = 0;
  const detalle = lineas.map((l, i) => {
    // Acumulado proporcional: la última línea absorbe el redondeo.
    visto += con[i];
    const hasta = suma ? Math.round((Math.min(rebaja, suma) * visto) / suma) : 0, total = con[i] - (hasta - quitado);
    quitado = hasta;
    bruto += antes[i];
    if (l.exento) exento += total; else afecto += total;
    return { ...l, total, neto: neto(total, l.exento) };
  });
  const total = afecto + exento, n = neto(afecto) + exento;
  return { detalle, total, neto: n, iva: total - n, descuento: bruto - total };
}

export type LineaVendida = { n: number; precio: number; cantidad: number; por_kilo: number | boolean; total: number; neto: number; costo: number; devuelto: number };
/** Cuánto vale devolver parte de una venta. Se calcula por acumulado: devolver todo de a poco suma exacto lo vendido. */
export function calcularDevolucion(lineas: LineaVendida[], pide: Record<number, number>) {
  const antes = [0, 0], queda = [0, 0]; let descuento = 0; // [con IVA, exento] que quedan en la venta
  const detalle = lineas.map((l) => {
    const q = pide[l.n] ?? 0, hasta = (x: number, c: number) => Math.round((x * c) / l.cantidad), dif = (x: number) => hasta(x, l.devuelto + q) - hasta(x, l.devuelto), e = l.neto === l.total ? 1 : 0;
    antes[e] += l.total - hasta(l.total, l.devuelto);
    queda[e] += l.total - hasta(l.total, l.devuelto + q);
    descuento += dif(totalLinea(l.precio, l.cantidad, !!l.por_kilo) - l.total);
    return { n: l.n, cantidad: q, total: dif(l.total), neto: dif(l.neto), costo: dif(l.costo) };
  }).filter((l) => l.cantidad);
  const total = antes[0] + antes[1] - queda[0] - queda[1], n = neto(antes[0]) + antes[1] - neto(queda[0]) - queda[1];
  return { detalle, total, neto: n, iva: total - n, descuento, queda: queda[0] + queda[1] };
}

/** Impuesto adicional que se paga al comprar, en décimas de por ciento. No se recupera: es parte del costo. */
export const ADICIONALES = { 0: 'No tiene', 100: '10% (bebidas sin mucha azúcar)', 180: '18% (bebidas con azúcar)', 205: '20,5% (cerveza y vino)', 315: '31,5% (pisco, ron y otros licores)' } as const;
export type LineaCompra = { n: number; por_caja: number; costo_m: number; por_kilo: boolean; exento: boolean; adicional?: number };
/** costo_m: milésimas por unidad comprada (caja, unidad o kilo), con o sin IVA (y adicional) según conIvaIncluido. */
export function calcularCompra<L extends LineaCompra>(lineas: L[], o: { conIvaIncluido: boolean; recuperaIva: boolean; otros: number }) {
  let afecto = 0, exento = 0, adicional = 0;
  const detalle = lineas.map((l) => {
    const iva = l.exento ? 0 : TASA_IVA / 100, extra = l.exento ? 0 : (l.adicional ?? 0) / 1000, sinIva = o.conIvaIncluido ? l.costo_m / (1 + iva + extra) : l.costo_m;
    const total = Math.round((sinIva * l.n) / (l.por_kilo ? 1e6 : 1e3));
    if (l.exento) exento += total; else afecto += total;
    adicional += total * extra;
    // Una boleta de compra no da IVA recuperable: el IVA pasa a ser costo.
    const costo = (sinIva * (1 + extra + (o.recuperaIva ? 0 : iva))) / (l.por_kilo ? 1 : l.por_caja);
    return { ...l, total, cantidad: l.por_kilo ? l.n : l.n * l.por_caja, costo_unit_m: Math.round(costo) };
  });
  const iva = Math.round((afecto * TASA_IVA) / 100);
  adicional = Math.round(adicional);
  return { detalle, neto: afecto, exento, iva, adicional, total: afecto + exento + iva + adicional + o.otros };
}

export const MEDIOS = ['efectivo', 'debito', 'credito', 'transferencia', 'fiado'] as const;
export type Medio = (typeof MEDIOS)[number];
export const NOMBRE_MEDIO: Record<Medio, string> = { efectivo: 'Efectivo', debito: 'Débito', credito: 'Crédito', transferencia: 'Transferencia', fiado: 'Fiado' };
export type Pago = { medio: Medio; monto: number };
export type Totales = Record<Medio, number>;
/** Diferencia por redondeo del efectivo de una venta. */
export const redondeoDe = (pagos: Pago[]) => pagos.reduce((s, p) => s + (p.medio === 'efectivo' ? redondeoEfectivo(p.monto) - p.monto : 0), 0);
/** Suma una venta a lo que debería haber. signo -1 cuando se anula. */
export function sumarPagos(t: Totales, pagos: Pago[], signo: 1 | -1 = 1): Totales {
  const r = { ...t };
  for (const p of pagos) r[p.medio] += signo * (p.medio === 'efectivo' ? redondeoEfectivo(p.monto) : p.monto);
  return r;
}
/** Lo fiado se descuenta primero de la deuda. El resto se devuelve por el medio elegido hasta lo que se pagó con él; lo que falte, por los otros. En efectivo se puede devolver todo. */
export function repartirDevolucion(total: number, medio: Medio, pagado: Partial<Totales>): Pago[] {
  const r: Pago[] = [];
  let falta = total;
  for (const m of new Set<Medio>(['fiado', medio === 'efectivo' ? 'fiado' : medio, ...(medio === 'efectivo' ? [] : MEDIOS.filter((x) => x !== 'efectivo')), 'efectivo'])) {
    const monto = m === 'efectivo' ? falta : Math.min(falta, Math.max(0, pagado[m] ?? 0));
    if (monto > 0) { r.push({ medio: m, monto }); falta -= monto; }
  }
  return r;
}
export const necesitaBoleta = (pagos: Pago[], siempreEmite: boolean) => siempreEmite || pagos.some((p) => p.medio !== 'debito' && p.medio !== 'credito' && p.monto > 0);

// Fechas de Chile
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' });
const fmtHora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const diaCL = (ms = Date.now()) => fmtDia.format(ms);
export const horaCL = (ms = Date.now()) => fmtHora.format(ms);
/** Milisegundos en que empieza un día en Chile, con horario de invierno o de verano. */
export const inicioDia = (dia: string) => { const t = Date.parse(`${dia}T03:00:00Z`); return diaCL(t) === dia ? t : t + 36e5; };
/** Un turno de ayer sigue vendiendo de madrugada; desde las 5:00 hay que cerrarlo. */
export const turnoAtrasado = (dia: string, ms = Date.now()) => dia < diaCL(ms) && (diaCL(ms - 864e5) !== dia || horaCL(ms) >= '05:00');

export const ROLES = ['duena', 'administrador', 'cajero', 'contador'] as const;
export type Rol = (typeof ROLES)[number];
export const NOMBRE_ROL: Record<Rol, string> = { duena: 'Dueña o dueño', administrador: 'Administrador', cajero: 'Cajero', contador: 'Contador' };
const PERMISOS = {
  vender: ['duena', 'administrador', 'cajero'],
  descontar: ['duena', 'administrador'],
  anular: ['duena', 'administrador'],
  editar_productos: ['duena', 'administrador'],
  comprar: ['duena', 'administrador'],
  ver_compras: ['duena', 'administrador', 'contador'],
  ver_costos: ['duena', 'administrador', 'contador'],
  usuarios: ['duena'],
  configurar: ['duena', 'administrador'],
  historial: ['duena'],
  ver_plata: ['duena', 'administrador', 'contador'],
  anotar_plata: ['duena', 'administrador'],
  contabilidad: ['duena', 'contador'],
} as const satisfies Record<string, readonly Rol[]>;
export type Permiso = keyof typeof PERMISOS;
export const puede = (rol: Rol, p: Permiso) => (PERMISOS[p] as readonly Rol[]).includes(rol);

/** Un UPC-A leído como EAN-13 trae un cero adelante: es el mismo código. */
export const normCodigo = (c: string) => c.trim().replace(/^0(?=\d{12}$)/, '');
export const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** Billetes y monedas primero: cuánto dejar para dar vuelto en el turno siguiente. */
export const fondoSugerido = (contado: number, inicial: number, minimo: number) => Math.min(contado, minimo || Math.round(inicial / 1000) * 1000 || inicial);

export const GASTOS = { arriendo: 'Arriendo', luz: 'Luz', agua: 'Agua', gas: 'Gas', internet: 'Internet y teléfono', sueldos: 'Sueldos', comisiones: 'Comisiones', mantencion: 'Arreglos', insumos: 'Bolsas e insumos', impuestos: 'Impuestos', otros: 'Otros' } as const;
export type Gasto = keyof typeof GASTOS;
export const mesDe = (dia: string) => dia.slice(0, 7);
export const diasDelMes = (mes: string) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5), 0)).getUTCDate();
export const mesMas = (mes: string, n: number) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);

export type DatosPlata = {
  caja: number; guardado: number; banco: number | null; mp: number | null; por_llegar: number; iva: number; ppm: number | null; deudas30: number;
  fijos_mes: number; fijos_pendientes: number; ventas_netas: number; costo: number; gastos: number; mermas: number; dias_atencion: number;
};
/** Todas las cifras de Mi plata. null significa que falta un dato: nunca se inventa. */
export function miPlata(d: DatosPlata) {
  const disponible = d.caja + d.guardado + (d.banco ?? 0) + (d.mp ?? 0), apartado = Math.max(0, d.iva) + (d.ppm ?? 0), bruta = d.ventas_netas - d.costo;
  const base = disponible - apartado - d.deudas30, margen = d.ventas_netas > 0 ? bruta / d.ventas_netas : null;
  const minima = margen && margen > 0 && d.fijos_mes ? Math.round(d.fijos_mes / margen / d.dias_atencion) : null;
  return { disponible, apartado, libre: base - d.fijos_pendientes, dias: d.fijos_mes ? Math.max(0, Math.floor(base / (d.fijos_mes / 30))) : null, bruta, utilidad: bruta - d.gastos - d.mermas, margen: margen === null ? null : Math.round(margen * 1000) / 10, minima, minima_con_iva: minima === null ? null : conIva(minima) };
}

/** Cuánto pedir para llegar al próximo pedido, en cajas completas. venta: promedio diario. */
export function cantidadPedido(o: { venta: number; dias_entrega: number; dias_pedido: number; seguridad: number; stock: number; en_camino: number; por_caja: number }) {
  const falta = o.venta * (o.dias_entrega + o.dias_pedido + o.seguridad) - Math.max(0, o.stock) - o.en_camino;
  return falta <= 0 ? 0 : Math.ceil(falta / o.por_caja) * o.por_caja;
}

export type LineaAsiento = { cuenta: string; debe: number; haber: number };
export type Asiento = { fecha: string; origen: string; ref: string; glosa: string; lineas: LineaAsiento[] };
/** Arma un asiento con montos con signo (+ debe, − haber), sin líneas en cero. Si no cuadra es un error del sistema. */
export function asiento(fecha: string, origen: string, ref: string, glosa: string, montos: [string, number][]): Asiento {
  if (montos.reduce((s, [, m]) => s + m, 0) !== 0) throw new Error(`Asiento descuadrado: ${origen}`);
  return { fecha, origen, ref, glosa, lineas: montos.filter(([, m]) => m).map(([cuenta, m]) => ({ cuenta, debe: Math.max(0, m), haber: Math.max(0, -m) })) };
}
