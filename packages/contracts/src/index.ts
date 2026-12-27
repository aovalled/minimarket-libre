import { ADICIONALES, DOCUMENTOS, GASTOS, MEDIOS, ROLES, SISTEMA, normCodigo, type Gasto } from '#domain';
import { z } from 'zod';

const id = z.uuid();
const plata = z.number().int().min(0).max(1_000_000_000);
const texto = (max = 200) => z.string().trim().max(max);
const obligatorio = (max = 200) => texto(max).min(1);
const fecha = z.iso.date();
const mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const categoriaGasto = z.enum(Object.keys(GASTOS) as [Gasto, ...Gasto[]]);
const codigos = z.array(texto(64).regex(/^[\x21-\x7e]+$/, 'Código no válido.').transform(normCodigo)).max(20);
const ms = z.number().int().positive();

export const Entrar = z.object({ usuario: obligatorio(120), clave: z.string().min(1).max(200) });
const claveNueva = z.string().min(12, 'La contraseña debe tener al menos 12 caracteres.').max(200);
const usuario = texto(40).toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'El usuario lleva entre 3 y 40 letras sin acento, números, punto o guion, sin espacios. Por ejemplo: rosa.perez.');
export const Instalar = z.object({ negocio: obligatorio(80), nombre: obligatorio(60), usuario, clave: claveNueva, llave: z.string().trim().min(1).max(200) });
export const CrearClave = z.object({ token: z.string().length(64), clave: claveNueva });
const pin = z.string().regex(/^\d{6}$/, 'El PIN tiene 6 números.');
const pinFacil = (p: string) => new Set(p).size < 3 || p.slice(0, 3) === p.slice(3) || '01234567890'.includes(p) || '09876543210'.includes(p);
export const CrearPin = z.object({ clave: z.string().min(1).max(200), pin: pin.refine((p) => !pinFacil(p), { message: 'Ese PIN es fácil de adivinar. Elige otro.' }) });
export const EntrarPin = z.object({ usuario_id: id, pin });

export const AbrirTurno = z.object({ id, inicial: plata, conteo: z.record(z.string(), z.number().int().min(0)).optional(), nota: texto(300).default(''), en: ms });
export const CerrarTurno = z.object({ contado: plata, conteo: z.record(z.string(), z.number().int().min(0)).optional(), debito: plata, credito: plata, fondo: plata, nota: texto(300).default(''), cierra_dia: z.boolean(), en: ms })
  .refine((c) => c.fondo <= c.contado, { message: 'No puede quedar más de lo que contaste.' });
export const MovimientoCaja = z.object({ id, turno_id: id, tipo: z.enum(['ingreso', 'retiro']), monto: plata.min(1), motivo: obligatorio(), en: ms,
  // Para qué salió la plata: gasto del negocio, retiro personal o plata que se guarda para depositar.
  clase: z.enum(['gasto', 'duena', 'guardado']).nullable().default(null), categoria: categoriaGasto.default('otros') });

export const Venta = z.object({
  id, turno_id: id, en: ms,
  // producto_id nulo: venta rápida por monto de algo que aún no está creado.
  lineas: z.array(z.object({ producto_id: id.nullable(), nombre: obligatorio(120), cantidad: z.number().int().min(1).max(1_000_000), precio: plata.min(1) })).min(1).max(200),
  pagos: z.array(z.object({ medio: z.enum(MEDIOS), monto: plata.min(1) })).min(1).max(MEDIOS.length),
  descuento: z.object({ tipo: z.enum(['empleado', 'cliente', 'otro']), pct: z.number().int().min(1).max(100), motivo: texto() }).nullable().default(null),
  boleta: z.boolean().default(false),
  cliente_id: id.nullable().default(null), canje: plata.default(0),
  // Solo quien puede anular: sube una venta que quedó en el equipo a nombre de quien la hizo.
  vendedor_id: id.nullable().default(null),
}).refine((v) => new Set(v.pagos.map((p) => p.medio)).size === v.pagos.length, { message: 'Hay una forma de pago repetida.' })
  .refine((v) => v.cliente_id || !v.pagos.some((p) => p.medio === 'fiado'), { message: 'Para fiar, elige a qué cliente.' });
export type Venta = z.input<typeof Venta>;
export const Anular = z.object({ motivo: obligatorio() });
export const Devolver = z.object({ id, motivo: obligatorio(), medio: z.enum(MEDIOS), lineas: z.array(z.object({ n: z.number().int().min(0), cantidad: z.number().int().min(1).max(1_000_000) })).min(1).max(200) })
  .refine((d) => new Set(d.lineas.map((l) => l.n)).size === d.lineas.length, { message: 'Hay un producto repetido.' });
export const Descarte = z.object({ motivo: obligatorio(), detalle: obligatorio(4000) });
export const Boleta = z.object({ folio: texto(30).default('') });

export const Producto = z.object({
  nombre: obligatorio(120), categoria_id: id, por_kilo: z.boolean(), exento: z.boolean(), precio: plata.min(1), margen: z.number().int().min(0).max(95).nullable(),
  favorito: z.boolean(), stock_min: z.number().int().min(0).max(10_000_000), activo: z.boolean().default(true), codigos, dibujo: texto(20).nullable().default(null), por_caja: z.number().int().min(1).max(1000).default(1),
  // Lo que costó, sin IVA y en milésimas. null: no se escribió, se deja como está.
  // Sin factura incluye el IVA, que no se recupera.
  costo_m: z.number().int().min(1).max(1e12).nullable().default(null), documento: z.enum(DOCUMENTOS).nullable().default(null),
});
// Lo que viene de una planilla. costo_m: sin IVA, en milésimas. categoria: nombre; si no existe se crea.
export const Importar = z.object({ lineas: z.array(z.object({ codigo: texto(64).regex(/^[\x21-\x7e]*$/, 'Código no válido.').transform(normCodigo), nombre: obligatorio(120), categoria: texto(40), precio: plata.min(1), costo_m: z.number().int().min(0).max(1e12), stock: z.number().int().min(0).max(10_000_000) })).min(1).max(200) });
export const Favorito = z.object({ favorito: z.boolean() });
export const Precio = z.object({ precio: plata.min(1) });
export const Ajuste = z.object({ stock: z.number().int().min(0).max(10_000_000), motivo: obligatorio() });

export const Proveedor = z.object({ nombre: obligatorio(120), rut: texto(20).default(''), telefono: texto(30).default(''), dias_entrega: z.number().int().min(0).max(60).default(2), dias_pedido: z.number().int().min(1).max(60).default(7) });
export const Compra = z.object({
  // Proveedor y productos nuevos viajan con la misma factura: se crean al guardarla, sin otro formulario.
  id, proveedor_id: id.nullable(), proveedor: z.object({ nombre: obligatorio(120), rut: texto(20).default('') }).nullable().default(null), tipo: z.enum(DOCUMENTOS), folio: texto(30).default(''), fecha, vence: fecha.nullable(), con_iva: z.boolean(), otros: plata.default(0),
  total_impreso: plata.min(1), acepta_diferencia: z.boolean().default(false),
  lineas: z.array(z.object({ producto_id: id.nullable(), nuevo: z.object({ nombre: obligatorio(120), categoria_id: id, por_kilo: z.boolean(), exento: z.boolean(), codigos }).nullable().default(null),
    texto: texto(200).default(''), precio: plata.min(1).nullable().default(null), n: z.number().int().min(1).max(10_000_000), por_caja: z.number().int().min(1).max(1000), costo_m: z.number().int().min(1).max(1e12), adicional: z.number().int().refine((n) => n in ADICIONALES, 'Impuesto adicional no válido.').default(0) })
    .refine((l) => !!l.producto_id !== !!l.nuevo, { message: 'Elige un producto en cada línea.' }).refine((l) => !l.nuevo || l.precio, { message: 'Falta el precio de venta de un producto nuevo.' })).min(1).max(100),
}).refine((k) => !!k.proveedor_id !== !!k.proveedor, { message: 'Elige un proveedor.' });
export const PagoProveedor = z.object({ id, monto: plata.min(1), medio: z.enum(['caja', 'banco']) });

// mi_clave: la contraseña de quien lo hace. Un PIN no basta para dar accesos.
const mi_clave = z.string().min(1, 'Escribe tu contraseña.').max(200);
export const ConClave = z.object({ mi_clave });
export const Usuario = z.object({ usuario, nombre: obligatorio(60), rol: z.enum(ROLES), mi_clave });
export const EditarUsuario = z.object({ rol: z.enum(ROLES), activo: z.boolean(), mi_clave: mi_clave.optional() });
export const Categoria = z.object({ nombre: obligatorio(40), margen: z.number().int().min(0).max(95), dibujo: obligatorio(20) });
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const Config = z.object({
  nombre: obligatorio(80), fondo_min: plata, fin_turno1: hora.or(z.literal('')), fin_turno2: hora.or(z.literal('')), siempre_emite: z.boolean(),
  descuento_empleado: z.number().int().min(0).max(100), descuento_cliente: z.number().int().min(0).max(100),
  ppm: z.number().min(0).max(10).nullable().default(null), dia_impuesto: z.number().int().min(1).max(28).default(20), dias_atencion: z.number().int().min(1).max(7).default(7),
  puntos_activo: z.boolean().default(false), puntos_por: z.number().int().min(1).max(100_000).default(100), puntos_min: z.number().int().min(1).max(1_000_000).default(500), puntos_meses: z.number().int().min(1).max(60).default(12),
});
export type Config = z.infer<typeof Config>;
export const CONFIG_INICIAL: Config = { nombre: SISTEMA, fondo_min: 0, fin_turno1: '', fin_turno2: '', siempre_emite: false, descuento_empleado: 0, descuento_cliente: 0, ppm: null, dia_impuesto: 20, dias_atencion: 7, puntos_activo: false, puntos_por: 100, puntos_min: 500, puntos_meses: 12 };

export const Guia = z.object({ accion: z.enum(['marcar', 'cerrar', 'repetir']), paso: z.enum(['datos', 'productos', 'turno', 'venta', 'cierre']).optional() }).refine((g) => g.accion !== 'marcar' || g.paso, { message: 'Falta el paso.' });

const medioGasto = z.enum(['caja', 'guardado', 'banco']);
export const GastoNuevo = z.object({ id, tipo: z.enum(['gasto', 'duena']), categoria: categoriaGasto, detalle: texto(), monto: plata.min(1), iva: plata.default(0), medio: medioGasto, fijo_id: id.nullable().default(null), fecha })
  .refine((g) => g.iva < g.monto, { message: 'El IVA no puede ser mayor que el gasto.' });
export const GastoFijo = z.object({ nombre: obligatorio(80), categoria: categoriaGasto, monto: plata.min(1), dia: z.number().int().min(1).max(31), activo: z.boolean().default(true) });
export const Traspaso = z.object({ id, monto: plata.min(1) });
export const Saldo = z.object({ cuenta: z.enum(['banco', 'mp']), monto: plata });
export const Impuesto = z.object({ mes, remanente: plata, declarado: plata.nullable(), pagado: z.boolean() });

export const Conteo = z.object({ lineas: z.array(z.object({ producto_id: id, contado: z.number().int().min(0).max(10_000_000) })).min(1).max(300) });
export const Salida = z.object({ id, producto_id: id, cantidad: z.number().int().min(1).max(10_000_000), clase: z.enum(['merma', 'consumo']), motivo: texto() });
export const ParaCasa = z.object({ id, persona: obligatorio(60), motivo: texto(), lineas: z.array(z.object({ producto_id: id, cantidad: z.number().int().min(1).max(10_000_000) })).min(1).max(100).refine((l) => new Set(l.map((x) => x.producto_id)).size === l.length, 'Hay un producto repetido.') });
export const Lote = z.object({ id, producto_id: id, vence: fecha, cantidad: z.number().int().min(1).max(10_000_000) });
export const Pedido = z.object({ id, proveedor_id: id, lineas: z.array(z.object({ producto_id: id, cantidad: z.number().int().min(1).max(10_000_000) })).min(1).max(200) });
export const EstadoSugerencia = z.object({ clave: obligatorio(120), estado: z.enum(['hecha', 'despues', 'no_aplica']) });

export const Cliente = z.object({ nombre: obligatorio(80), telefono: z.string().transform((t) => t.replace(/\D/g, '').replace(/^56(?=9\d{8}$)/, '')).pipe(z.string().regex(/^9\d{8}$/, 'Escribe el celular con 9 números.')), acepta: z.literal(true, { message: 'La persona debe aceptar que guardemos sus datos.' }) });
export const Abono = z.object({ id, monto: plata.min(1), medio: z.enum(['efectivo', 'transferencia']) });
export const AjustePuntos = z.object({ puntos: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0), motivo: obligatorio() });

export const Cuenta = z.object({ codigo: z.string().regex(/^\d{4,8}$/, 'El código debe tener entre 4 y 8 números.'), nombre: obligatorio(80), tipo: z.enum(['activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto']) });
export const AsientoNuevo = z.object({ id, fecha, glosa: obligatorio(), lineas: z.array(z.object({ cuenta: z.string().max(8), debe: plata, haber: plata }).refine((l) => (l.debe > 0) !== (l.haber > 0), { message: 'Cada línea lleva debe o haber.' })).min(2).max(60) })
  .refine((a) => a.lineas.reduce((s, l) => s + l.debe - l.haber, 0) === 0, { message: 'El asiento no cuadra: debe y haber tienen que sumar lo mismo.' });
export const MesContable = z.object({ mes, cerrado: z.boolean(), motivo: texto().default('') });

export const Vincular = z.object({ codigo: z.string().length(64) });
export const Lectura = z.object({ llave: z.string().length(64), codigo: texto(64).regex(/^[\x21-\x7e]+$/).transform(normCodigo) });
