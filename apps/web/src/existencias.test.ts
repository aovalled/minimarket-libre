import { expect, test } from 'vitest';
import { estadoDe, valorDe } from './existencias';

test('el estado depende de lo que hay y del mínimo', () => {
  const casos = [[-1, 5], [0, 0], [5, 5], [6, 5], [1, 0]].map(([stock, stock_min]) => estadoDe({ stock, stock_min }));
  expect(casos).toEqual(['revisar', 'sin', 'poco', 'bien', 'bien']);
});
test('el valor respeta unidad y kilo, y sin costo no es $0', () => {
  expect(valorDe({ stock: 3, por_kilo: false }, 1_500_000)).toBe(4500);
  expect(valorDe({ stock: 2500, por_kilo: true }, 1_000_000)).toBe(2500);
  expect(valorDe({ stock: -3, por_kilo: false }, 1_500_000)).toBe(0);
  expect(valorDe({ stock: 3, por_kilo: false }, 0)).toBeNull();
  expect(valorDe({ stock: 3, por_kilo: false })).toBeNull();
});
