import { calcularVenta, diaCL, sumarPagos, type Gasto, type Pago, type Rol, type Totales } from '#domain';

export type Producto = { id: string; nombre: string; categoria_id: string; por_kilo: boolean; exento: boolean; precio: number; stock: number; stock_min: number; favorito: boolean; activo: boolean; codigos: string[]; margen?: number | null; costo_prom?: number; ultimo_costo?: number; costo_anterior?: number; dibujo?: string | null; foto?: string | null; por_caja?: number; documento?: string };
export type Categoria = { id: string; nombre: string; dibujo: string; margen?: number };
export type Config = { nombre: string; fondo_min: number; fin_turno1: string; fin_turno2: string; siempre_emite: boolean; descuento_empleado: number; descuento_cliente: number; ppm: number | null; dia_impuesto: number; dias_atencion: number; puntos_activo: boolean; puntos_por: number; puntos_min: number; puntos_meses: number };
export type Yo = { id: string; usuario: string; nombre: string; rol: Rol; bienvenida?: number };
export type TotTurno = Totales & { ingresos: number; retiros: number; ventas_efectivo: number };
export type Turno = { id: string; dia: string; numero: number; inicial: number; abierto_en: number; nombre: string; totales: TotTurno };
export type Base = { turno: Turno | null; anterior: { fondo: number; dia: string; numero: number; cierra_dia: number } | null; productos: Producto[]; categorias: Categoria[]; config: Config };

export type VentaNueva = { id: string; turno_id: string; en: number; lineas: { producto_id: string | null; nombre: string; cantidad: number; precio: number }[]; pagos: Pago[]; descuento: { tipo: 'empleado' | 'cliente' | 'otro'; pct: number; motivo: string } | null; boleta: boolean; cliente_id?: string | null; canje?: number; vendedor_id?: string };
type Datos =
  | { tipo: 'abrir'; cuerpo: { id: string; inicial: number; conteo?: Record<string, number>; nota: string; en: number } }
  | { tipo: 'venta'; cuerpo: VentaNueva }
  | { tipo: 'mov'; cuerpo: { id: string; turno_id: string; tipo: 'ingreso' | 'retiro'; monto: number; motivo: string; en: number; clase?: 'gasto' | 'duena' | 'guardado' | null; categoria?: Gasto } }
  | { tipo: 'cerrar'; turno: string; cuerpo: { contado: number; conteo?: Record<string, number>; debito: number; credito: number; fondo: number; nota: string; cierra_dia: boolean; en: number } };
export type Op = Datos & { n?: number; dueno: string; nombre: string; error?: string };
export type OpNueva = Datos;
export const rutaDe = (o: Op) => ({ abrir: '/turnos', venta: '/ventas', mov: '/turnos/movimientos', cerrar: `/turnos/${o.tipo === 'cerrar' ? o.turno : ''}/cerrar` })[o.tipo];

/** Cómo queda la tienda después de una operación, antes de que el servidor la confirme. */
export function aplicar(b: Base, o: Op): Base {
  if (o.tipo === 'abrir') {
    const dia = diaCL(o.cuerpo.en), { id, inicial, en } = o.cuerpo;
    return { ...b, turno: { id, dia, numero: b.anterior?.dia === dia ? b.anterior.numero + 1 : 1, inicial, abierto_en: en, nombre: o.nombre, totales: { efectivo: inicial, debito: 0, credito: 0, transferencia: 0, fiado: 0, ingresos: 0, retiros: 0, ventas_efectivo: 0 } } };
  }
  const t = b.turno;
  if (o.tipo === 'cerrar') return t?.id !== o.turno ? b : { ...b, turno: null, anterior: { fondo: o.cuerpo.fondo, dia: t.dia, numero: t.numero, cierra_dia: +o.cuerpo.cierra_dia } };
  const suma = (x: Partial<TotTurno>) => (t?.id === o.cuerpo.turno_id ? { ...t, totales: { ...t.totales, ...x } } : t);
  if (o.tipo === 'mov') {
    const { monto, tipo } = o.cuerpo, s = t?.totales;
    return s ? { ...b, turno: suma(tipo === 'ingreso' ? { ingresos: s.ingresos + monto, efectivo: s.efectivo + monto } : { retiros: s.retiros + monto, efectivo: s.efectivo - monto }) } : b;
  }
  const sale = new Map<string | null, number>();
  for (const l of o.cuerpo.lineas) sale.set(l.producto_id, (sale.get(l.producto_id) ?? 0) + l.cantidad);
  const productos = b.productos.map((p) => (sale.has(p.id) ? { ...p, stock: p.stock - sale.get(p.id)! } : p));
  if (!t) return { ...b, productos };
  const d = sumarPagos(t.totales, o.cuerpo.pagos);
  return { ...b, productos, turno: suma({ efectivo: d.efectivo, debito: d.debito, credito: d.credito, transferencia: d.transferencia, fiado: d.fiado, ventas_efectivo: t.totales.ventas_efectivo + d.efectivo - t.totales.efectivo }) };
}

export type Linea = { producto: Producto | null; nombre: string; precio: number; cantidad: number };
export const calculo = (ls: Linea[], pct = 0, canje = 0) => calcularVenta(ls.map((l) => ({ precio: l.precio, cantidad: l.cantidad, por_kilo: !!l.producto?.por_kilo, exento: !!l.producto?.exento })), pct, canje);
