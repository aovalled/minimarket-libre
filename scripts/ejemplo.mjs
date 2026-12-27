// Deja la base LOCAL, la de este computador, con una tienda de ejemplo y entrega enlaces de un solo uso. Datos inventados, sin contraseñas.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { calcularCompra, diaCL } from '#domain';
import { getPlatformProxy } from 'wrangler';

const { env: { DB }, dispose } = await getPlatformProxy({ configPath: 'wrangler.jsonc' });
const ahora = Date.now(), dia = (d) => diaCL(ahora + d * 864e5), q = (sql, ...v) => DB.prepare(sql).bind(...v);
for (const [usuario, nombre, rol] of [['rosa', 'Rosa', 'duena'], ['luis', 'Luis', 'cajero']])
  await q('INSERT INTO usuarios (id, negocio_id, usuario, nombre, rol, creado_en) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', randomUUID(), 'tienda', usuario, nombre, rol, ahora).run();

if (!(await q('SELECT 1 FROM productos LIMIT 1').first())) {
  const yo = await q("SELECT id FROM usuarios WHERE usuario = 'rosa'").first('id'), cat = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
  // nombre, categoría, precio con IVA, costo neto, stock (unidades o gramos), por kilo, código
  const ps = [['Pan marraqueta', 1, 2200, 1150, 8400, 1], ['Leche entera 1 L', 4, 1190, 790, 4, 0, '7800000000011'], ['Huevos, 12 un.', 5, 3290, 2100, 18, 0, '7800000000028'], ['Bebida cola 1,5 L', 3, 1990, 1250, 31, 0, '7800000000035'], ['Tomate', 6, 1490, 800, 12500, 1], ['Palta', 6, 4990, 3100, 6200, 1], ['Arroz 1 kg', 2, 1785, 1000, 22, 0, '7800000000042'], ['Carbón 2,5 kg', 9, 3990, 2500, 14, 0, '7800000000059'], ['Hielo 2 kg', 8, 1800, 900, 20, 0, '7800000000066'], ['Helado 1 L', 7, 3490, 2150, 9, 0, '7800000000073']]
    .map(([nombre, c, precio, costo, stock, kg, codigo]) => ({ id: randomUUID(), nombre, c, precio, costo, stock, kg, codigo }));
  const sql = ps.flatMap((p) => [
    q('INSERT INTO productos (id, negocio_id, nombre, categoria_id, por_kilo, exento, precio, costo_prom, ultimo_costo, stock_min, favorito) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1)', p.id, 'tienda', p.nombre, cat(p.c), p.kg, p.precio, p.costo * 1000, p.costo * 1000, p.kg ? 2000 : 6),
    q('INSERT INTO precios_historial (producto_id, precio, creado_en) VALUES (?, ?, ?)', p.id, p.precio, ahora),
    ...(p.codigo ? [q('INSERT INTO codigos_producto VALUES (?, ?, ?)', 'tienda', p.codigo, p.id)] : []),
  ]);
  for (const [prov, folio, vence, items] of [['Lácteos del Sur', '10482', 0, [1, 2]], ['Panadería La Espiga', '3391', 3, [0]], ['Distribuidora Central', '88120', 11, [3, 6, 7, 9]], ['Hielos Andinos', '712', 20, [8, 4, 5]]]) {
    const pid = randomUUID(), kid = randomUUID();
    const k = calcularCompra(items.map((i) => ({ id: ps[i].id, n: ps[i].stock, por_caja: 1, costo_m: ps[i].costo * 1000, por_kilo: !!ps[i].kg, exento: false })), { conIvaIncluido: false, recuperaIva: true, otros: 0 });
    sql.push(q('INSERT INTO proveedores (id, negocio_id, nombre, rut, telefono) VALUES (?, ?, ?, ?, ?)', pid, 'tienda', prov, '', ''),
      q('INSERT INTO compras (id, negocio_id, proveedor_id, tipo, folio, fecha, vence, neto, exento, iva, otros, total, total_calculado, usuario_id, creada_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)', kid, 'tienda', pid, 'factura', folio, dia(-10), dia(vence), k.neto, k.iva, k.total, k.total, yo, ahora),
      ...k.detalle.flatMap((l, n) => [q('INSERT INTO compra_lineas VALUES (?, ?, ?, ?, 1, ?, ?, ?, 0)', kid, n, l.id, l.n, l.cantidad, l.costo_unit_m, l.total), q("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, ref, usuario_id, creado_en) VALUES ('tienda', ?, ?, 'compra', ?, ?, ?)", l.id, l.cantidad, kid, yo, ahora)]));
  }
  await DB.batch(sql);
}
const { results } = await DB.prepare('SELECT id, nombre FROM usuarios WHERE clave IS NULL AND activo = 1').all();
for (const u of results) {
  const t = randomBytes(32).toString('hex');
  await DB.batch([q('UPDATE invitaciones SET usada_en = ? WHERE usuario_id = ? AND usada_en IS NULL', ahora, u.id), q('INSERT INTO invitaciones VALUES (?, ?, ?, NULL)', createHash('sha256').update(t).digest('hex'), u.id, ahora + 864e5)]);
  console.log(`${u.nombre}: http://localhost:8790/#clave=${t}`);
}
if (!results.length) console.log('Todas las personas ya tienen su contraseña. Entra en http://localhost:8790');
await dispose();
