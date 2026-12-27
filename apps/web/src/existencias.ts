import type { Producto } from './aplicar';

export type Estado = 'revisar' | 'sin' | 'poco' | 'bien';
/** De lo más urgente a lo que está bien. */
export const URGENCIA: Record<Estado, number> = { revisar: 0, sin: 1, poco: 2, bien: 3 };
export const estadoDe = (x: Pick<Producto, 'stock' | 'stock_min'>): Estado => (x.stock < 0 ? 'revisar' : x.stock === 0 ? 'sin' : x.stock <= x.stock_min ? 'poco' : 'bien');
/** Pesos sin IVA de lo que hay. El costo viene en milésimas por unidad o por kilo; sin costo es null, no $0. */
export const valorDe = (x: Pick<Producto, 'stock' | 'por_kilo'>, costo?: number) => (costo ? (Math.max(0, x.stock) * costo) / (x.por_kilo ? 1e6 : 1e3) : null);
