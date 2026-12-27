import { expect, test } from 'vitest';
import { adivinaCategoria } from './dibujos';

const cs = ['Bebidas', 'Abarrotes', 'Verduras', 'Cervezas y licores', 'Cigarros', 'Congelados', 'Dulces y snacks', 'Fiambres y carnes'].map((nombre) => ({ id: nombre, nombre, dibujo: '' }));
test('la categoría sale del producto, no del sabor', () => {
  const de = { 'Limón Soda 3 L': 'Bebidas', 'Gatorade Frutas Tropicales': 'Bebidas', 'Ramen Maruchan pollo': 'Abarrotes', 'Durazno en cubos 425 g': 'Abarrotes', 'Alteza Bocado': 'Dulces y snacks', 'Limón': 'Verduras', 'Cerveza Escudo': 'Cervezas y licores', 'Cigarrillos 20': 'Cigarros', 'Empanada': '', 'Congelado de verduras': 'Congelados', 'Pollo entero': 'Fiambres y carnes' };
  for (const [n, c] of Object.entries(de)) expect(adivinaCategoria(n, cs), n).toBe(c);
});
