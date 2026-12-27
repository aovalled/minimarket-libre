import { Guia } from '#contracts';
import { puede } from '#domain';
import { Hono } from 'hono';
import { exige, validar, type App, type C } from './base';

// La dueña ve lo hecho por cualquiera en la tienda; un cajero, solo lo suyo y sin los pasos de configuración.
const HECHO: Record<string, string> = {
  datos: "SELECT 1 FROM auditoria WHERE negocio_id = ?1 AND creada_en > ?2 AND (?3 IS NULL OR usuario_id = ?3) AND accion IN ('configurar', 'margen_categoria')",
  productos: "SELECT 1 FROM auditoria WHERE negocio_id = ?1 AND creada_en > ?2 AND (?3 IS NULL OR usuario_id = ?3) AND accion IN ('registrar_compra', 'crear_producto')",
  turno: 'SELECT 1 FROM turnos WHERE negocio_id = ?1 AND abierto_en > ?2 AND (?3 IS NULL OR abierto_por = ?3)',
  venta: 'SELECT 1 FROM ventas WHERE negocio_id = ?1 AND creada_en > ?2 AND (?3 IS NULL OR usuario_id = ?3)',
  cierre: 'SELECT 1 FROM turnos WHERE negocio_id = ?1 AND cerrado_en > ?2 AND (?3 IS NULL OR cerrado_por = ?3)',
};
const leer = async (c: C) => {
  const g = await c.env.DB.prepare('SELECT activa, pasos, desde FROM guia WHERE usuario_id = ?').bind(c.get('yo').id).first<{ activa: number; pasos: string; desde: number }>();
  return { activa: !!(g?.activa ?? 1), pasos: JSON.parse(g?.pasos ?? '[]') as string[], desde: g?.desde ?? 0 };
};

export const guia = new Hono<App>();
guia.use(exige('vender'));
guia.get('/', async (c) => {
  const yo = c.get('yo'), jefa = puede(yo.rol, 'configurar'), g = await leer(c), ids = Object.keys(HECHO).slice(jefa ? 0 : 2);
  const q = g.activa ? await c.env.DB.prepare(`SELECT ${ids.map((k) => `EXISTS (${HECHO[k]}) ${k}`).join(', ')}`).bind(yo.negocio_id, g.desde, jefa ? null : yo.id).first<Record<string, number>>() : null;
  return c.json({ activa: g.activa, pasos: ids.map((id) => ({ id, hecho: !!q?.[id] || g.pasos.includes(id) })) });
});
guia.put('/', async (c) => {
  const b = await validar(c, Guia), g = await leer(c);
  if (b.accion === 'marcar') g.pasos = [...new Set([...g.pasos, b.paso!])];
  else if (b.accion === 'cerrar') g.activa = false;
  else Object.assign(g, { activa: true, pasos: [], desde: Date.now() });
  await c.env.DB.prepare('INSERT INTO guia VALUES (?1, ?2, ?3, ?4) ON CONFLICT (usuario_id) DO UPDATE SET activa = ?2, pasos = ?3, desde = ?4').bind(c.get('yo').id, +g.activa, JSON.stringify(g.pasos), g.desde).run();
  return c.json({ ok: true });
});
