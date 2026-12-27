// Guarda una copia de todos los datos en la carpeta respaldos: npm run respaldo
import { mkdirSync } from 'node:fs';
import { obligatorio } from './wrangler.mjs';

const archivo = `respaldos/tienda-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.sql`;
mkdirSync('respaldos', { recursive: true });
obligatorio(['d1', 'export', 'DB', process.argv[2] ?? '--remote', '--output', archivo], { mudo: true });
console.log(`Copia guardada en ${archivo}. Tiene los datos de tu negocio: guárdala en un lugar seguro, no en internet abierto.`);
