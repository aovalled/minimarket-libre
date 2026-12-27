import { expect, test } from 'vitest';
import { leerPlanilla, numero, texto } from './planilla';

test('lee la planilla de Excel en Chile y dice qué filas están malas', () => {
  const t = texto(new Uint8Array([...'Código;Producto;Precio venta;Costo;Stock;Categoría\r\n'].map((c) => c.charCodeAt(0))).buffer);
  const r = leerPlanilla(t + '780001;"Arroz; 1 kg";$1.790;1190;12;Abarrotes\r\n;Pan;300;;;\r\n;;500;;;\r\n7,80E+12;Té;900;1;1;\r\n;pan;200;;;\r\n;Sal;x;;;\r\n', true);
  expect(r.filas).toEqual([{ codigo: '780001', nombre: 'Arroz; 1 kg', categoria: 'Abarrotes', precio: 1790, costo_m: 1_000_000, stock: 12 }, { codigo: '', nombre: 'Pan', categoria: '', precio: 300, costo_m: 0, stock: 0 }]);
  expect(r.malas.map((m) => m.fila)).toEqual([4, 5, 6, 7]);
  expect(() => leerPlanilla('hola,chao\n1,2', false)).toThrow(/títulos/);
});
test('montos escritos de varias formas', () => expect(['1.790', '$ 1.790', '1790,00', '12,5', '', 'abc'].map(numero)).toEqual([1790, 1790, 1790, 12, 0, null]));
