import { expect, test } from 'vitest';
import { calcularCompra, calcularDevolucion, calcularVenta, conIva, neto, precioPropuesto, puede, redondeoDe, redondeoEfectivo, repartirDevolucion, sumarPagos, turnoAtrasado, utilidad } from './index';

test('ejemplo del documento: 1.785, 1.500, utilidad 500 y margen 33,3', () => {
  expect(neto(1785)).toBe(1500);
  expect(conIva(1500)).toBe(1785);
  expect(utilidad(1785, 1_000_000)).toEqual({ gana: 500, margen: 33.3 });
  expect(precioPropuesto(790_000, 28)).toBe(1310);
});
test('redondeo legal del efectivo', () => {
  expect([1230, 1231, 1235, 1236, 1239].map(redondeoEfectivo)).toEqual([1230, 1230, 1230, 1240, 1240]);
  expect(redondeoDe([{ medio: 'efectivo', monto: 1236 }, { medio: 'debito', monto: 1001 }])).toBe(4);
});
test('venta con peso, exento y descuento: las líneas suman el total', () => {
  const u = { por_kilo: false, exento: false };
  expect(calcularVenta([{ precio: 2200, cantidad: 500, por_kilo: true, exento: false }, { ...u, precio: 1190, cantidad: 2 }, { ...u, precio: 3290, cantidad: 1 }, { ...u, precio: 1990, cantidad: 1 }])).toMatchObject({ total: 8760, neto: 7361, iva: 1399 });
  const d = calcularVenta([{ ...u, precio: 999, cantidad: 1 }, { precio: 1000, cantidad: 1, por_kilo: false, exento: true }], 10);
  expect(d.total).toBe(d.detalle.reduce((s, l) => s + l.total, 0));
  expect(d).toMatchObject({ total: 1799, descuento: 200, iva: 899 - neto(899) });
});
test('compra: caja de 12, con o sin IVA da el mismo costo; la boleta no recupera IVA', () => {
  const l = { n: 2, por_caja: 12, por_kilo: false, exento: false }, o = { conIvaIncluido: false, recuperaIva: true, otros: 0 };
  const a = calcularCompra([{ ...l, costo_m: 12_000_000 }], o), b = calcularCompra([{ ...l, costo_m: 14_280_000 }], { ...o, conIvaIncluido: true });
  expect(a.detalle[0]).toMatchObject({ cantidad: 24, costo_unit_m: 1_000_000, total: 24_000 });
  expect(b).toMatchObject({ neto: a.neto, iva: a.iva, total: a.total });
  expect(b.detalle[0].costo_unit_m).toBe(1_000_000);
  expect(calcularCompra([{ ...l, costo_m: 14_280_000 }], { conIvaIncluido: true, recuperaIva: false, otros: 0 }).detalle[0].costo_unit_m).toBe(1_190_000);
  expect(calcularCompra([{ n: 5000, por_caja: 1, costo_m: 800_000, por_kilo: true, exento: false }], o).detalle[0]).toMatchObject({ cantidad: 5000, total: 4000, costo_unit_m: 800_000 });
});
test('anular devuelve exactamente lo que sumó la venta', () => {
  const t = { efectivo: 50_000, debito: 0, credito: 0, transferencia: 0, fiado: 0 }, p = [{ medio: 'efectivo' as const, monto: 1236 }, { medio: 'debito' as const, monto: 500 }];
  expect(sumarPagos(t, p)).toMatchObject({ efectivo: 51_240, debito: 500 });
  expect(sumarPagos(sumarPagos(t, p), p, -1)).toEqual(t);
});
test('turno de ayer sirve de madrugada y después queda atrasado', () => {
  expect(turnoAtrasado('2026-12-25', Date.parse('2026-12-26T04:30:00Z'))).toBe(false); // 01:30 en Chile
  expect(turnoAtrasado('2026-12-25', Date.parse('2026-12-26T12:00:00Z'))).toBe(true);
  expect(turnoAtrasado('2026-12-24', Date.parse('2026-12-26T04:30:00Z'))).toBe(true);
});
test('el cajero no ve costos ni descuenta', () => {
  expect(puede('cajero', 'vender')).toBe(true);
  expect((['ver_costos', 'descontar', 'anular', 'comprar', 'usuarios'] as const).some((p) => puede('cajero', p))).toBe(false);
});

test('la rebaja por puntos se reparte y las líneas suman el total', async () => {
  const { calcularVenta } = await import('./index');
  const v = calcularVenta([{ precio: 999, cantidad: 1, por_kilo: false, exento: false }, { precio: 333, cantidad: 1, por_kilo: false, exento: true }, { precio: 1, cantidad: 1, por_kilo: false, exento: false }], 10, 500);
  expect(v.detalle.reduce((s, l) => s + l.total, 0)).toBe(v.total);
  expect(v.total).toBe(899 + 300 + 1 - 500);
  expect(v.detalle.every((l) => l.total >= 0)).toBe(true);
});
test('mi plata: caja libre, días cubiertos y venta mínima', async () => {
  const { miPlata, cantidadPedido, asiento, normCodigo, mesMas } = await import('./index');
  const d = { caja: 100_000, guardado: 50_000, banco: 850_000, mp: null, por_llegar: 0, iva: 100_000, ppm: null, deudas30: 200_000, fijos_mes: 600_000, fijos_pendientes: 300_000, ventas_netas: 2_000_000, costo: 1_400_000, gastos: 400_000, mermas: 20_000, dias_atencion: 30 };
  expect(miPlata(d)).toEqual({ disponible: 1_000_000, apartado: 100_000, libre: 400_000, dias: 35, bruta: 600_000, utilidad: 180_000, margen: 30, minima: 66_667, minima_con_iva: 79_334 });
  expect(miPlata({ ...d, ventas_netas: 0, costo: 0 }).minima).toBeNull();
  expect(cantidadPedido({ venta: 3, dias_entrega: 2, dias_pedido: 7, seguridad: 2, stock: 5, en_camino: 0, por_caja: 12 })).toBe(36);
  expect(() => asiento('2026-01-01', 'x', '', '', [['1101', 5]])).toThrow();
  expect([normCodigo('0036000291452'), normCodigo('7801610001196')]).toEqual(['036000291452', '7801610001196']);
  expect(mesMas('2026-01', -1)).toBe('2025-12');
});

test('devolver de a poco suma exacto lo vendido, con descuento, exento y kilo', () => {
  const base = calcularVenta([{ precio: 990, cantidad: 3, por_kilo: false, exento: false }, { precio: 1490, cantidad: 777, por_kilo: true, exento: false }, { precio: 1000, cantidad: 1, por_kilo: false, exento: true }], 7);
  const lineas = base.detalle.map((l, n) => ({ ...l, n, costo: 1001, devuelto: 0 })), s = { total: 0, neto: 0, iva: 0, descuento: 0, costo: 0 };
  for (const pide of [{ 0: 1 }, { 0: 1, 1: 300 }, { 0: 1, 1: 477 }, { 2: 1 }] as Record<number, number>[]) {
    const d = calcularDevolucion(lineas, pide);
    s.total += d.total; s.neto += d.neto; s.iva += d.iva; s.descuento += d.descuento; s.costo += d.detalle.reduce((x, l) => x + l.costo, 0);
    for (const l of lineas) l.devuelto += pide[l.n] ?? 0;
  }
  expect(s).toEqual({ total: base.total, neto: base.neto, iva: base.iva, descuento: base.descuento, costo: 3003 });
});
test('la devolución sale del medio elegido y el resto de los otros', () => {
  expect(repartirDevolucion(1500, 'debito', { efectivo: 1000, debito: 1000 })).toEqual([{ medio: 'debito', monto: 1000 }, { medio: 'efectivo', monto: 500 }]);
  expect(repartirDevolucion(1500, 'efectivo', { debito: 2000 })).toEqual([{ medio: 'efectivo', monto: 1500 }]);
  expect(repartirDevolucion(0, 'debito', { debito: 5 })).toEqual([]);
});
