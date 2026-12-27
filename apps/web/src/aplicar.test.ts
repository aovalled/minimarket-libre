import { expect, test } from 'vitest';
import { aplicar, type Base, type Op, type OpNueva } from './aplicar';

const quien = { dueno: 'u', nombre: 'Rosa' }, en = Date.parse('2026-12-20T15:00:00Z');
const op = (o: OpNueva): Op => ({ ...o, ...quien });
const base = { turno: null, anterior: { fondo: 20_000, dia: '2026-12-20', numero: 1, cierra_dia: 0 }, productos: [{ id: 'p', stock: 3 }], categorias: [], config: {} } as unknown as Base;
test('abrir, vender, retirar y cerrar sin internet lleva la misma cuenta que el servidor', () => {
  let b = aplicar(base, op({ tipo: 'abrir', cuerpo: { id: 't', inicial: 20_000, nota: '', en } }));
  expect(b.turno).toMatchObject({ numero: 2, dia: '2026-12-20', nombre: 'Rosa' });
  const venta = { id: 'v', turno_id: 't', en, lineas: [{ producto_id: 'p', nombre: 'Arroz', cantidad: 1, precio: 1785 }, { producto_id: 'p', nombre: 'Arroz', cantidad: 1, precio: 1785 }], pagos: [{ medio: 'efectivo' as const, monto: 1785 }, { medio: 'debito' as const, monto: 1785 }], descuento: null, boleta: false };
  b = aplicar(b, op({ tipo: 'venta', cuerpo: venta }));
  expect(b.turno!.totales).toMatchObject({ efectivo: 21_780, ventas_efectivo: 1780, debito: 1785 });
  expect(b.productos[0].stock).toBe(1);
  b = aplicar(b, op({ tipo: 'mov', cuerpo: { id: 'm', turno_id: 't', tipo: 'retiro', monto: 5000, motivo: 'x', en } }));
  expect(b.turno!.totales.efectivo).toBe(16_780);
  b = aplicar(b, op({ tipo: 'cerrar', turno: 't', cuerpo: { contado: 16_780, debito: 1785, credito: 0, fondo: 10_000, nota: '', cierra_dia: true, en } }));
  expect(b).toMatchObject({ turno: null, anterior: { fondo: 10_000, numero: 2 } });
});
