import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { pasarDatos } from './anterior.mjs';

test('actualizar conserva la base de la tienda y la configuración nueva', () => {
  const nuevo = readFileSync('wrangler.jsonc', 'utf8'), viejo = '{ "name": "mi-tienda", "assets": {},\n "d1_databases": [{ "binding": "DB",\n "database_name": "mi-base", "database_id": "abc-1" }], "kv_namespaces": [{ "binding": "FOTOS", "id": "def2" }], "durable_objects": {"bindings": [{ "name": "CANAL" }]} }';
  const r = pasarDatos(viejo, nuevo);
  for (const x of ['"name": "mi-tienda"', '"database_name": "mi-base", "database_id": "abc-1"', '"binding": "FOTOS", "id": "def2"', '"name": "CANAL"', '/manifest.webmanifest']) expect(r).toContain(x);
  expect(pasarDatos(viejo, r)).toBe(r);
  expect(() => pasarDatos('hola', nuevo)).toThrow('wrangler-anterior');
});
