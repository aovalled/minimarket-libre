import { plano } from '#domain';
import type { Categoria } from './aplicar';

// Cada dibujo: color de fondo, categoría habitual y palabras que lo reconocen en el nombre del producto.
const D: Record<string, [fondo: string, categoria: string, palabras: string]> = {
  pan: ['#0e6839', 'pan', 'marraqueta hallulla baguette ciabatta queque empanada tortilla molde croissant kuchen'],
  leche: ['#7eb833', 'lacteos', 'leche'], yogur: ['#0e6839', 'lacteos', 'yogur yogurt yoghurt yogu postre flan'], queso: ['#0e6839', 'lacteos', 'queso quesillo'], mantequilla: ['#0e6839', 'lacteos', 'mantequilla margarina crema'],
  huevos: ['#99c349', 'huevos', 'huevo'], hielo: ['#0e6839', 'hielo', 'hielo'], carbon: ['#f2df2e', 'carbon', 'carbon lena briqueta'], helado: ['#dfd6ea', 'helados', 'helado cassata centella chocolito'],
  bebida: ['#f2df2e', 'bebidas', 'bebida coca cocacola sprite fanta pepsi bilz pap kem canada ginger energetica monster redbull crush gatorade powerade score'], agua: ['#dfd6ea', 'bebidas', 'agua cachantun vital benedictino'], jugo: ['#99c349', 'bebidas', 'jugo nectar watts andina zuko livean'],
  cerveza: ['#0e6839', 'cervezas y licores', 'cerveza cristal escudo heineken corona becker'], vino: ['#dfd6ea', 'cervezas y licores', 'vino pisco espumante ron whisky vodka'], cafe: ['#99c349', 'abarrotes', 'cafe nescafe milo'], te: ['#0a4a29', 'abarrotes', 'te infusion hierba mate supremo'],
  arroz: ['#eb5a5a', 'abarrotes', 'arroz lenteja poroto garbanzo avena cereal quinoa'], azucar: ['#f2df2e', 'abarrotes', 'azucar harina sal maicena endulzante'], aceite: ['#7eb833', 'abarrotes', 'aceite vinagre'], fideos: ['#0e6839', 'abarrotes', 'fideo tallarin tallarines spaghetti pasta corbata espiral carozzi lucchetti ramen maruchan'],
  conserva: ['#7eb833', 'abarrotes', 'conserva atun jurel lata choclo arveja duraznos sardina pepinillo'], salsa: ['#99c349', 'abarrotes', 'salsa ketchup mayonesa mostaza aji sopa caldo'],
  tomate: ['#99c349', 'verduras', 'tomate pimenton'], palta: ['#7eb833', 'verduras', 'palta'], platano: ['#0e6839', 'verduras', 'platano banana'], manzana: ['#dfd6ea', 'verduras', 'manzana pera frutilla durazno ciruela uva sandia melon fruta'], limon: ['#dfd6ea', 'verduras', 'limon'], naranja: ['#dfd6ea', 'verduras', 'naranja mandarina clementina'],
  cebolla: ['#f2df2e', 'verduras', 'cebolla ajo cebollin betarraga'], papa: ['#7eb833', 'verduras', 'papa camote'], zanahoria: ['#dfd6ea', 'verduras', 'zanahoria zapallo'], lechuga: ['#fdd9ae', 'verduras', 'lechuga repollo acelga espinaca cilantro perejil apio brocoli pepino verdura'],
  galleta: ['#0e6839', 'dulces y snacks', 'galleta triton oreo tuareg alfajor frac criollitas mckay dulce caramelo alteza alka'], chocolate: ['#f2df2e', 'dulces y snacks', 'chocolate sahne nuss super 8 bombon trencito chicle gomita manjar'], papasfritas: ['#0e6839', 'dulces y snacks', 'lays ramitas doritos cheetos suflitos mani snack chip evercrisp'],
  jamon: ['#0e6839', 'fiambres y carnes', 'jamon jamonada mortadela salame vienesa salchicha longaniza chorizo pate fiambre'], carne: ['#99c349', 'fiambres y carnes', 'carne posta lomo vacuno molida cerdo costillar hamburguesa'], pollo: ['#0e6839', 'fiambres y carnes', 'pollo pavo trutro pechuga'],
  detergente: ['#f2df2e', 'aseo', 'detergente cloro lavalozas limpiador suavizante desinfectante omo ariel drive quix esponja bolsa escoba'], papel: ['#7eb833', 'aseo', 'papel confort servilleta toalla nova elite panal panuelo'], jabon: ['#f2df2e', 'aseo', 'jabon shampoo champu balsamo pasta dental desodorante cepillo'],
  cigarros: ['#0e6839', 'cigarros', 'cigarro cigarrillo tabaco encendedor fosforo'], mascota: ['#99c349', 'mascotas', 'perro gato mascota whiskas pedigree masterdog dogchow champion'], congelado: ['#f2df2e', 'congelados', 'congelado congelada'], pila: ['#dfd6ea', 'otros', 'pila bateria ampolleta'], caja: ['#dfd6ea', 'otros', ''],
};
export const DIBUJOS = Object.keys(D);
export const fondoDe = (d: string) => D[d]?.[0] ?? '#dfd6ea';
// Dos palabras juntas mandan sobre una: "papas fritas" no es una papa.
const JUNTAS: [string, string][] = [['limon soda', 'bebida'], ['durazno en cubo', 'conserva'], ['papas fritas', 'papasfritas'], ['papa frita', 'papasfritas'], ['pasta dental', 'jabon'], ['pasta de dientes', 'jabon'], ['salsa de tomate', 'salsa'], ['dulce de leche', 'chocolate'], ['crema dental', 'jabon']];
const PALABRA = new Map(DIBUJOS.flatMap((d) => [d, ...D[d][2].split(' ')].filter((x) => x.length > 1).map((x) => [x, d] as const)));
/** La primera palabra reconocida del nombre decide: "Leche con chocolate" es leche. */
export function dibujoDe(nombre: string): string | null {
  const n = plano(nombre), j = JUNTAS.find(([t]) => n.includes(t));
  if (j) return j[1];
  for (const w of n.split(/[^a-z0-9]+/)) { const d = PALABRA.get(w) ?? PALABRA.get(w.replace(/s$/, '')) ?? PALABRA.get(w.replace(/es$/, '')); if (d) return d; }
  return null;
}
export function adivinaCategoria(nombre: string, categorias: Categoria[]): string {
  const d = dibujoDe(nombre);
  return (d && categorias.find((c) => plano(c.nombre) === D[d][1])?.id) || '';
}
