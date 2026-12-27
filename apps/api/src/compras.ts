import { Compra, PagoProveedor, Proveedor } from '#contracts';
import { calcularCompra, plano } from '#domain';
import { Hono } from 'hono';
import { Fallo, auditar, borrarArchivo, esRepetido, exige, guardarArchivo, leerArchivo, mesAbierto, validar, type App, type C } from './base';
import { tipoReal } from './imagenes';

export const proveedores = new Hono<App>();
proveedores.get('/', exige('ver_compras'), async (c) => c.json((await c.env.DB.prepare(`SELECT p.*, count(k.id) compras, coalesce(sum(k.total - coalesce((SELECT sum(monto) FROM pagos_proveedor WHERE compra_id = k.id), 0)), 0) deuda
  FROM proveedores p LEFT JOIN compras k ON k.proveedor_id = p.id WHERE p.negocio_id = ? AND p.activo = 1 GROUP BY p.id ORDER BY p.nombre`).bind(c.get('yo').negocio_id).all()).results));
proveedores.post('/', exige('comprar'), async (c) => {
  const b = await validar(c, Proveedor), id = crypto.randomUUID();
  await c.env.DB.batch([c.env.DB.prepare('INSERT INTO proveedores (id, negocio_id, nombre, rut, telefono, dias_entrega, dias_pedido) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, c.get('yo').negocio_id, b.nombre, b.rut, b.telefono, b.dias_entrega, b.dias_pedido), auditar(c, 'crear_proveedor', { nombre: b.nombre })]);
  return c.json({ id }, 201);
});
proveedores.put('/:id', exige('comprar'), async (c) => {
  const b = await validar(c, Proveedor);
  const r = await c.env.DB.prepare("UPDATE proveedores SET nombre = ?, rut = ?, telefono = ?, dias_entrega = ?, dias_pedido = ? WHERE id = ? AND negocio_id = ?").bind(b.nombre, b.rut, b.telefono, b.dias_entrega, b.dias_pedido, c.req.param('id'), c.get('yo').negocio_id).run();
  if (!r.meta.changes) throw new Fallo(404, 'proveedor', 'No encontramos ese proveedor.');
  return c.json({ ok: true });
});
/** Cómo nombra este proveedor cada producto, aprendido de sus facturas anteriores. */
proveedores.get('/:id/equivalencias', exige('ver_compras'), async (c) => c.json((await c.env.DB.prepare('SELECT e.texto, e.producto_id, e.por_caja, coalesce((SELECT adicional FROM compra_lineas WHERE producto_id = e.producto_id ORDER BY rowid DESC LIMIT 1), 0) adicional FROM equivalencias e JOIN proveedores p ON p.id = e.proveedor_id WHERE p.id = ? AND p.negocio_id = ?').bind(c.req.param('id'), c.get('yo').negocio_id).all()).results));

const LISTA = `SELECT k.id, CASE k.sin_documento WHEN 1 THEN 'nada' ELSE k.tipo END tipo, k.folio, k.fecha, k.vence, k.neto, k.exento, k.iva, k.otros, k.total, k.total_calculado, k.archivo IS NOT NULL archivo, k.creada_en, k.proveedor_id, p.nombre proveedor, p.rut, u.nombre registro,
  coalesce((SELECT sum(monto) FROM pagos_proveedor WHERE compra_id = k.id), 0) pagado FROM compras k JOIN proveedores p ON p.id = k.proveedor_id JOIN usuarios u ON u.id = k.usuario_id WHERE k.negocio_id = ?`;
export const compraDe = async (c: C) => {
  const k = await c.env.DB.prepare(`${LISTA} AND k.id = ?`).bind(c.get('yo').negocio_id, c.req.param('id') ?? '').first<{ id: string; total: number; pagado: number; folio: string; proveedor: string }>();
  if (!k) throw new Fallo(404, 'compra', 'No encontramos esa factura.');
  return k;
};
export const compras = new Hono<App>();
compras.use(exige('ver_compras'));
compras.get('/', async (c) => c.json((await c.env.DB.prepare(`${LISTA} ORDER BY k.creada_en DESC LIMIT 200`).bind(c.get('yo').negocio_id).all()).results));
compras.get('/:id', async (c) => {
  const k = await compraDe(c);
  const l = await c.env.DB.prepare('SELECT l.*, p.nombre, p.por_kilo FROM compra_lineas l JOIN productos p ON p.id = l.producto_id WHERE compra_id = ? ORDER BY n').bind(k.id).all();
  const q = await c.env.DB.prepare('SELECT id, monto, medio, creado_en FROM pagos_proveedor WHERE compra_id = ? ORDER BY creado_en').bind(k.id).all();
  return c.json({ ...k, lineas: l.results, pagos: q.results });
});
compras.post('/', exige('comprar'), async (c) => {
  const b = await validar(c, Compra), yo = c.get('yo'), db = c.env.DB, ahora = Date.now(), n0 = yo.negocio_id;
  if (await db.prepare('SELECT 1 FROM compras WHERE id = ? AND negocio_id = ?').bind(b.id, n0).first()) return c.json({ id: b.id });
  if (b.tipo !== 'nada' && !b.folio) throw new Fallo(400, 'folio', 'Escribe el folio del documento.');
  await mesAbierto(c, b.fecha);
  const [provs, prods, cats] = await db.batch<any>([
    db.prepare('SELECT id, nombre, rut FROM proveedores WHERE negocio_id = ?').bind(n0),
    db.prepare('SELECT id, por_kilo, exento, precio FROM productos WHERE negocio_id = ? AND id IN (SELECT value FROM json_each(?))').bind(n0, JSON.stringify(b.lineas.flatMap((l) => l.producto_id ?? []))),
    db.prepare('SELECT id FROM categorias WHERE negocio_id = ?').bind(n0),
  ]);
  // Si el "nuevo" ya existe por RUT o nombre, se usa ese: nunca queda un proveedor repetido.
  const rut = (x: string) => x.replace(/[^\dkK]/g, '').toUpperCase(), nuevo = b.proveedor;
  const prov = provs.results.find((p: any) => (nuevo ? (nuevo.rut && rut(p.rut) === rut(nuevo.rut)) || plano(p.nombre) === plano(nuevo.nombre) : p.id === b.proveedor_id));
  if (!prov && !nuevo) throw new Fallo(400, 'proveedor', 'Elige un proveedor.');
  const pid: string = prov?.id ?? crypto.randomUUID(), ps = new Map(prods.results.map((p: any) => [p.id, p])), vistos = new Map<string, string>();
  const k = calcularCompra(b.lineas.map((l) => {
    if (l.nuevo) {
      if (!cats.results.some((x: any) => x.id === l.nuevo!.categoria_id)) throw new Fallo(400, 'categoria', `Elige la categoría de ${l.nuevo.nombre}.`);
      if (vistos.has(plano(l.nuevo.nombre))) throw new Fallo(400, 'repetido', `${l.nuevo.nombre} está dos veces como producto nuevo. Júntalo en una sola línea.`);
      const id = crypto.randomUUID();
      vistos.set(plano(l.nuevo.nombre), id);
      return { ...l, id, por_kilo: l.nuevo.por_kilo, exento: l.nuevo.exento, antes: 0 };
    }
    const p: any = ps.get(l.producto_id!);
    if (!p) throw new Fallo(400, 'producto', 'Hay un producto que no existe.');
    return { ...l, id: p.id as string, por_kilo: !!p.por_kilo, exento: !!p.exento, antes: p.precio as number };
  }), { conIvaIncluido: b.con_iva, recuperaIva: b.tipo === 'factura', otros: b.otros });
  if (k.total !== b.total_impreso && !b.acepta_diferencia) throw new Fallo(409, 'diferencia', `La suma da $${k.total.toLocaleString('es-CL')} y el documento dice $${b.total_impreso.toLocaleString('es-CL')}. Revisa los datos.`);
  // El folio se compara sin espacios ni ceros a la izquierda para detectar repetidos.
  const nada = b.tipo === 'nada', folio = nada ? `S/D-${b.id.slice(0, 8)}` : b.folio.replace(/\s/g, '').replace(/^0+(?=.)/, '').toUpperCase();
  try {
    await db.batch([
      // Volver a comprarle a un proveedor borrado lo trae de vuelta.
      db.prepare('UPDATE proveedores SET activo = 1 WHERE id = ?').bind(pid),
      ...(prov ? (nuevo?.rut && !prov.rut ? [db.prepare('UPDATE proveedores SET rut = ? WHERE id = ?').bind(nuevo.rut, pid)] : []) : [db.prepare("INSERT INTO proveedores (id, negocio_id, nombre, rut, telefono) VALUES (?, ?, ?, ?, '')").bind(pid, n0, nuevo!.nombre, nuevo!.rut), auditar(c, 'crear_proveedor', { nombre: nuevo!.nombre })]),
      db.prepare('INSERT INTO compras (id, negocio_id, proveedor_id, tipo, folio, fecha, vence, neto, exento, iva, otros, total, total_calculado, usuario_id, creada_en, sin_documento) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(b.id, n0, pid, nada ? 'boleta' : b.tipo, folio, b.fecha, b.vence, k.neto, k.exento, k.iva, b.otros, b.total_impreso, k.total, yo.id, ahora, +nada),
      ...k.detalle.flatMap((l, n) => [
        ...(l.nuevo ? [
          db.prepare('INSERT INTO productos (id, negocio_id, nombre, categoria_id, por_kilo, exento, precio) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(l.id, n0, l.nuevo.nombre, l.nuevo.categoria_id, +l.por_kilo, +l.exento, l.precio),
          ...[...new Set(l.nuevo.codigos)].map((x) => db.prepare('INSERT INTO codigos_producto VALUES (?, ?, ?)').bind(n0, x, l.id)),
          auditar(c, 'crear_producto', { producto: l.nuevo.nombre, precio: l.precio }),
        ] : []),
        ...(l.precio && l.precio !== l.antes ? [db.prepare('INSERT INTO precios_historial (producto_id, precio, usuario_id, creado_en) VALUES (?, ?, ?, ?)').bind(l.id, l.precio, yo.id, ahora)] : []),
        ...(l.precio && l.antes && l.precio !== l.antes ? [db.prepare('UPDATE productos SET precio = ? WHERE id = ?').bind(l.precio, l.id), auditar(c, 'cambiar_precio', { producto: l.texto, precio_antes: l.antes, precio: l.precio })] : []),
        db.prepare('INSERT INTO compra_lineas VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(b.id, n, l.id, l.n, l.por_kilo ? 1 : l.por_caja, l.cantidad, l.costo_unit_m, l.total, l.adicional),
        // Costo promedio ponderado, antes de sumar el stock nuevo.
        db.prepare('UPDATE productos SET costo_prom = CASE WHEN stock <= 0 OR costo_prom = 0 THEN ?1 ELSE CAST(round((1.0 * stock * costo_prom + 1.0 * ?2 * ?1) / (stock + ?2)) AS INTEGER) END, costo_anterior = CASE WHEN ultimo_costo <> ?1 THEN ultimo_costo ELSE costo_anterior END, ultimo_costo = ?1, proveedor_id = ?4, por_caja = ?5, documento = ?6 WHERE id = ?3').bind(l.costo_unit_m, l.cantidad, l.id, pid, l.por_kilo ? 1 : l.por_caja, b.tipo),
        db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, ref, usuario_id, creado_en) VALUES (?, ?, ?, 'compra', ?, ?, ?)").bind(n0, l.id, l.cantidad, b.id, yo.id, ahora),
        ...(l.texto ? [db.prepare('INSERT INTO equivalencias VALUES (?, ?, ?, ?) ON CONFLICT (proveedor_id, texto) DO UPDATE SET producto_id = excluded.producto_id, por_caja = excluded.por_caja').bind(pid, plano(l.texto), l.id, l.por_kilo ? 1 : l.por_caja)] : []),
      ]),
      db.prepare('UPDATE pedidos SET recibido_en = ? WHERE proveedor_id = ? AND recibido_en IS NULL').bind(ahora, pid),
      auditar(c, 'registrar_compra', { compra: b.id, folio, total: b.total_impreso, diferencia: b.total_impreso - k.total }),
    ]);
  } catch (e) {
    // La misma compra enviada dos veces a la vez: la primera ya la guardó.
    if (esRepetido(e) && (await db.prepare('SELECT 1 FROM compras WHERE id = ? AND negocio_id = ?').bind(b.id, n0).first())) return c.json({ id: b.id });
    if (esRepetido(e)) throw /codigos_producto/.test(String((e as Error).message)) ? new Fallo(409, 'codigo', 'Un código de barra ya pertenece a otro producto.') : new Fallo(409, 'repetida', 'Esta factura ya está registrada para ese proveedor.');
    throw e;
  }
  return c.json({ id: b.id }, 201);
});
compras.post('/:id/pagos', exige('comprar'), async (c) => {
  const b = await validar(c, PagoProveedor), k = await compraDe(c), yo = c.get('yo'), db = c.env.DB, ahora = Date.now();
  if (await db.prepare('SELECT 1 FROM pagos_proveedor WHERE id = ?').bind(b.id).first()) return c.json({ ok: true });
  if (b.monto > k.total - k.pagado) throw new Fallo(409, 'monto', 'El pago es mayor que lo que se debe.');
  const sql = [db.prepare('INSERT INTO pagos_proveedor VALUES (?, ?, ?, ?, ?, ?)').bind(b.id, k.id, b.monto, b.medio, yo.id, ahora), auditar(c, 'pagar_proveedor', { compra: k.id, monto: b.monto, medio: b.medio })];
  if (b.medio === 'caja') {
    const t = await db.prepare('SELECT id FROM turnos WHERE negocio_id = ? AND cerrado_en IS NULL').bind(yo.negocio_id).first<string>('id');
    if (!t) throw new Fallo(409, 'turno', 'Abre un turno para pagar con plata de la caja.');
    sql.push(db.prepare("INSERT INTO movimientos_caja VALUES (?, ?, 'retiro', ?, ?, ?, ?)").bind(b.id, t, b.monto, `Pago a ${k.proveedor}, folio ${k.folio}`, yo.id, ahora));
  }
  await db.batch(sql);
  return c.json({ ok: true }, 201);
});

compras.put('/:id/archivo', exige('comprar'), async (c) => {
  const k = await compraDe(c);
  if (Number(c.req.header('content-length') ?? 0) > 10e6) throw new Fallo(413, 'archivo', 'El archivo pesa más de 10 MB.');
  const datos = new Uint8Array(await c.req.arrayBuffer()), tipo = tipoReal(datos);
  if (!tipo || datos.length > 10e6) throw new Fallo(400, 'archivo', 'Sube una foto JPG, PNG o WebP, un PDF o el XML, de hasta 10 MB.');
  const llave = `${c.get('yo').negocio_id}/compras/${k.id}/${crypto.randomUUID()}`, vieja = await c.env.DB.prepare('SELECT archivo FROM compras WHERE id = ?').bind(k.id).first<string>('archivo');
  await guardarArchivo(c.env, llave, datos, tipo);
  await c.env.DB.batch([c.env.DB.prepare('UPDATE compras SET archivo = ? WHERE id = ?').bind(llave, k.id), auditar(c, 'adjuntar_factura', { compra: k.id })]);
  if (vieja) await borrarArchivo(c.env, vieja).catch(() => {});
  return c.json({ ok: true });
});
compras.get('/:id/archivo', async (c) => {
  const k = await compraDe(c), llave = await c.env.DB.prepare('SELECT archivo FROM compras WHERE id = ?').bind(k.id).first<string>('archivo');
  const o = llave && (await leerArchivo(c.env, llave));
  if (!o) throw new Fallo(404, 'archivo', 'Esta factura no tiene foto.');
  return c.body(o.body, 200, { 'Content-Type': o.tipo ?? 'application/octet-stream', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" });
});
