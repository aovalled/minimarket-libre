// Todo lo que se borra. Cada acción queda en el historial; lo que movió plata o stock se deshace con su inverso.
import { diaCL } from '#domain';
import { Hono } from 'hono';
import { cerrarEquipos } from './acceso';
import { Fallo, auditar, borrarArchivo, esRepetido, exige, mesAbierto, type App, type C } from './base';
import { compraDe } from './compras';
import { usuarioDe } from './gestion';
import { guardado } from './plata';

export const borrar = new Hono<App>();
const n = (c: C) => c.get('yo').negocio_id, id = (c: C) => c.req.param('id') ?? '';
const nada = (que: string) => new Fallo(404, 'no_esta', `No encontramos ${que}. Puede que ya se haya borrado.`);
async function hacer(c: C, sql: D1PreparedStatement[]) {
  try { await c.env.DB.batch(sql); } catch (e) { if (esRepetido(e)) throw nada('ese registro'); throw e; }
  return c.json({ ok: true });
}

borrar.delete('/productos/:id', exige('editar_productos'), async (c) => {
  const db = c.env.DB, p = await db.prepare('SELECT id, nombre, stock FROM productos WHERE id = ? AND negocio_id = ? AND activo = 1').bind(id(c), n(c)).first<{ id: string; nombre: string; stock: number }>();
  if (!p) throw nada('ese producto');
  return hacer(c, [
    // Lo que quedaba sale del inventario, para que no siga sumando en la contabilidad. Si nunca se compró ni vendió, se deshace como inventario inicial.
    db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, usuario_id, creado_en, clase, costo) SELECT negocio_id, id, -stock, 'ajuste', CASE WHEN EXISTS (SELECT 1 FROM movimientos_stock WHERE producto_id = ?1 AND tipo IN ('venta', 'compra')) THEN 'Producto borrado' ELSE 'Inventario inicial' END, ?2, ?3, 'conteo', CAST(round(-1.0 * stock * costo_prom / (CASE por_kilo WHEN 1 THEN 1000000 ELSE 1000 END)) AS INTEGER) FROM productos WHERE id = ?1 AND activo = 1 AND stock <> 0").bind(p.id, c.get('yo').id, Date.now()),
    db.prepare('UPDATE productos SET activo = 0, favorito = 0 WHERE id = ?').bind(p.id),
    ...['codigos_producto', 'equivalencias', 'lotes'].map((t) => db.prepare(`DELETE FROM ${t} WHERE producto_id = ?`).bind(p.id)),
    auditar(c, 'borrar_producto', { producto: p.nombre, stock: p.stock }),
  ]);
});
/** "Otros" recibe los productos de las categorías borradas. */
const OTROS = '00000000-0000-4000-8000-000000000010';
borrar.delete('/categorias/:id', exige('configurar'), async (c) => {
  const db = c.env.DB, k = await db.prepare('SELECT id, nombre FROM categorias WHERE id = ? AND negocio_id = ?').bind(id(c), n(c)).first<{ id: string; nombre: string }>();
  if (!k) throw nada('esa categoría');
  if (k.id === OTROS) throw new Fallo(409, 'otros', `${k.nombre} no se puede borrar: ahí quedan los productos de las categorías que borras.`);
  return hacer(c, [db.prepare('UPDATE productos SET categoria_id = ? WHERE categoria_id = ?').bind(OTROS, k.id), db.prepare('DELETE FROM categorias WHERE id = ?').bind(k.id), auditar(c, 'borrar_categoria', { nombre: k.nombre })]);
});
borrar.delete('/proveedores/:id', exige('comprar'), async (c) => {
  const db = c.env.DB, p = await db.prepare('SELECT id, nombre, coalesce((SELECT sum(k.total - coalesce((SELECT sum(monto) FROM pagos_proveedor WHERE compra_id = k.id), 0)) FROM compras k WHERE k.proveedor_id = p.id), 0) deuda FROM proveedores p WHERE id = ? AND negocio_id = ? AND activo = 1').bind(id(c), n(c)).first<{ id: string; nombre: string; deuda: number }>();
  if (!p) throw nada('ese proveedor');
  if (p.deuda > 0) throw new Fallo(409, 'deuda', `Todavía le debes $${p.deuda.toLocaleString('es-CL')}. Paga o borra esas facturas primero.`);
  return hacer(c, [
    db.prepare('UPDATE proveedores SET activo = 0 WHERE id = ?').bind(p.id), db.prepare('UPDATE productos SET proveedor_id = NULL WHERE proveedor_id = ?').bind(p.id),
    db.prepare('DELETE FROM equivalencias WHERE proveedor_id = ?').bind(p.id), db.prepare('UPDATE pedidos SET recibido_en = ? WHERE proveedor_id = ? AND recibido_en IS NULL').bind(Date.now(), p.id), auditar(c, 'borrar_proveedor', { nombre: p.nombre }),
  ]);
});

/** Deshace un movimiento de caja en el turno abierto: el cajón vuelve a cuadrar, aunque el turno original ya esté cerrado. */
async function deshacerCaja(c: C, mov: string) {
  const db = c.env.DB, m = await db.prepare('SELECT m.tipo, m.monto, m.motivo, t.dia FROM movimientos_caja m JOIN turnos t ON t.id = m.turno_id WHERE m.id = ?1 AND t.negocio_id = ?2 AND NOT EXISTS (SELECT 1 FROM caja_reversos WHERE ?1 IN (movimiento_id, reverso_id))').bind(mov, n(c)).first<{ tipo: string; monto: number; motivo: string; dia: string }>();
  if (!m) throw nada('ese movimiento');
  await mesAbierto(c, m.dia);
  const t = await db.prepare('SELECT id FROM turnos WHERE negocio_id = ? AND cerrado_en IS NULL').bind(n(c)).first<string>('id'), inverso = crypto.randomUUID();
  if (!t) throw new Fallo(409, 'turno', 'Abre un turno primero: esa plata se corrige en la caja.');
  return { m, sql: [
    db.prepare('INSERT INTO movimientos_caja VALUES (?, ?, ?, ?, ?, ?, ?)').bind(inverso, t, m.tipo === 'retiro' ? 'ingreso' : 'retiro', m.monto, `Borrado: ${m.motivo}`.slice(0, 200), c.get('yo').id, Date.now()),
    db.prepare('INSERT INTO caja_reversos VALUES (?, ?)').bind(mov, inverso),
  ] };
}
/** Un abono mal anotado se corrige con otro negativo: la deuda vuelve a subir. */
const deshacerAbono = (c: C, abono: string) => c.env.DB.prepare('INSERT INTO abonos SELECT ?1, negocio_id, cliente_id, -monto, medio, id, ?2, ?3 FROM abonos WHERE id = ?4 AND anula IS NULL').bind(crypto.randomUUID(), c.get('yo').id, Date.now(), abono);
/** El pago de una factura, un gasto, plata guardada o un abono de fiado comparten el id con su salida de la caja. */
async function borrarDeCaja(c: C, mov: string) {
  const db = c.env.DB, { m, sql } = await deshacerCaja(c, mov);
  const g = await db.prepare("SELECT fecha FROM gastos WHERE id = ? AND anulado_en IS NULL").bind(mov).first<string>('fecha'), tr = await db.prepare('SELECT monto FROM traspasos WHERE id = ?').bind(mov).first<number>('monto');
  if (g) await mesAbierto(c, g);
  if (tr && tr > (await guardado(c))) throw new Fallo(409, 'monto', 'Esa plata ya se depositó o se gastó. Borra eso primero.');
  return hacer(c, [...sql, deshacerAbono(c, mov), db.prepare('DELETE FROM pagos_proveedor WHERE id = ?').bind(mov), db.prepare('UPDATE gastos SET anulado_en = ? WHERE id = ?').bind(Date.now(), mov), db.prepare('DELETE FROM traspasos WHERE id = ?').bind(mov), auditar(c, 'borrar_movimiento', { nombre: m.motivo, monto: m.monto })]);
}
borrar.delete('/turnos/movimientos/:id', exige('anotar_plata'), (c) => borrarDeCaja(c, id(c)));
borrar.delete('/clientes/:id/abonos/:abono', exige('anotar_plata'), async (c) => {
  const a = await c.env.DB.prepare('SELECT id, medio, monto, creado_en FROM abonos WHERE id = ? AND cliente_id = ? AND negocio_id = ? AND anula IS NULL').bind(c.req.param('abono'), id(c), n(c)).first<{ id: string; medio: string; monto: number; creado_en: number }>();
  if (!a) throw nada('ese abono');
  if (a.medio === 'efectivo') return borrarDeCaja(c, a.id);
  await mesAbierto(c, diaCL(a.creado_en));
  return hacer(c, [deshacerAbono(c, a.id), auditar(c, 'borrar_abono', { monto: a.monto })]);
});
borrar.delete('/plata/gastos/:id', exige('anotar_plata'), async (c) => {
  const db = c.env.DB, g = await db.prepare('SELECT id, medio, detalle, monto, fecha FROM gastos WHERE id = ? AND negocio_id = ? AND anulado_en IS NULL').bind(id(c), n(c)).first<{ id: string; medio: string; detalle: string; monto: number; fecha: string }>();
  if (!g) throw nada('ese gasto');
  if (g.medio === 'caja') return borrarDeCaja(c, g.id);
  await mesAbierto(c, g.fecha);
  return hacer(c, [db.prepare('UPDATE gastos SET anulado_en = ? WHERE id = ?').bind(Date.now(), g.id), auditar(c, 'anular_gasto', { nombre: g.detalle, monto: g.monto })]);
});
borrar.delete('/plata/fijos/:id', exige('anotar_plata'), async (c) => {
  const f = await c.env.DB.prepare('UPDATE gastos_fijos SET activo = 0 WHERE id = ? AND negocio_id = ? RETURNING nombre').bind(id(c), n(c)).first<string>('nombre');
  if (!f) throw nada('ese gasto fijo');
  return hacer(c, [auditar(c, 'borrar_fijo', { nombre: f })]);
});
borrar.delete('/plata/depositos/:id', exige('anotar_plata'), async (c) => {
  const db = c.env.DB, t = await db.prepare("SELECT monto, creado_en FROM traspasos WHERE id = ? AND negocio_id = ? AND a = 'banco'").bind(id(c), n(c)).first<{ monto: number; creado_en: number }>();
  if (!t) throw nada('ese depósito');
  await mesAbierto(c, diaCL(t.creado_en));
  return hacer(c, [db.prepare('DELETE FROM traspasos WHERE id = ?').bind(id(c)), auditar(c, 'borrar_deposito', { monto: t.monto })]);
});
borrar.delete('/plata/saldos/:id', exige('anotar_plata'), async (c) => {
  const s = await c.env.DB.prepare('DELETE FROM saldos_cuenta WHERE id = ? AND negocio_id = ? RETURNING cuenta, monto').bind(+id(c), n(c)).first<{ cuenta: string; monto: number }>();
  if (!s) throw nada('ese saldo');
  return hacer(c, [auditar(c, 'borrar_saldo', { nombre: s.cuenta === 'banco' ? 'Banco' : 'Tarjetas', monto: s.monto })]);
});

borrar.delete('/compras/:id/pagos/:pago', exige('comprar'), async (c) => {
  const k = await compraDe(c), db = c.env.DB, q = await db.prepare('SELECT id, monto, medio, creado_en FROM pagos_proveedor WHERE id = ? AND compra_id = ?').bind(c.req.param('pago'), k.id).first<{ id: string; monto: number; medio: string; creado_en: number }>();
  if (!q) throw nada('ese pago');
  if (q.medio === 'caja') return borrarDeCaja(c, q.id);
  await mesAbierto(c, diaCL(q.creado_en));
  return hacer(c, [db.prepare('DELETE FROM pagos_proveedor WHERE id = ?').bind(q.id), auditar(c, 'borrar_pago', { nombre: k.proveedor, folio: k.folio, monto: q.monto })]);
});
borrar.delete('/compras/:id/archivo', exige('comprar'), async (c) => {
  const k = await compraDe(c), db = c.env.DB, llave = await db.prepare('SELECT archivo FROM compras WHERE id = ?').bind(k.id).first<string>('archivo');
  if (!llave) throw nada('esa foto');
  const r = await hacer(c, [db.prepare('UPDATE compras SET archivo = NULL WHERE id = ?').bind(k.id), auditar(c, 'borrar_foto_factura', { nombre: k.proveedor, folio: k.folio })]);
  await borrarArchivo(c.env, llave).catch(() => {});
  return r;
});
/** Se borra de verdad para poder ingresarla de nuevo con el mismo folio. Descuenta su stock, sus pagos y su parte del costo promedio. */
borrar.delete('/compras/:id', exige('comprar'), async (c) => {
  const k = await compraDe(c), db = c.env.DB, yo = c.get('yo'), ahora = Date.now();
  const [l, q, f] = await db.batch<any>([db.prepare('SELECT n, producto_id, cantidad, costo_unit FROM compra_lineas WHERE compra_id = ? ORDER BY n').bind(k.id), db.prepare('SELECT id, medio, creado_en FROM pagos_proveedor WHERE compra_id = ?').bind(k.id), db.prepare('SELECT fecha, archivo FROM compras WHERE id = ?').bind(k.id)]);
  for (const dia of new Set<string>([f.results[0].fecha, ...q.results.map((x: any) => diaCL(x.creado_en))])) await mesAbierto(c, dia);
  const caja: D1PreparedStatement[] = [];
  for (const x of q.results) if (x.medio === 'caja') caja.push(...(await deshacerCaja(c, x.id)).sql);
  const r = await hacer(c, [
    ...caja,
    // Todo depende de que la línea siga ahí: dos borrados a la vez no descuentan dos veces.
    ...l.results.flatMap((x: any) => [
      db.prepare('UPDATE productos SET costo_prom = CAST(round((1.0 * stock * costo_prom - 1.0 * ?2 * ?3) / (stock - ?2)) AS INTEGER) WHERE id = ?1 AND stock > ?2 AND 1.0 * stock * costo_prom - 1.0 * ?2 * ?3 >= stock - ?2 AND EXISTS (SELECT 1 FROM compra_lineas WHERE compra_id = ?4 AND n = ?5)').bind(x.producto_id, x.cantidad, x.costo_unit, k.id, x.n),
      db.prepare('UPDATE productos SET ultimo_costo = coalesce((SELECT l.costo_unit FROM compra_lineas l JOIN compras o ON o.id = l.compra_id WHERE l.producto_id = ?1 AND o.id <> ?3 ORDER BY o.creada_en DESC LIMIT 1), nullif(costo_anterior, 0), ultimo_costo) WHERE id = ?1 AND ultimo_costo = ?2').bind(x.producto_id, x.costo_unit, k.id),
      // shortcut: sin otra compra queda sin decir; se vuelve a elegir en la ficha si se había puesto a mano.
      db.prepare("UPDATE productos SET documento = coalesce((SELECT CASE o.sin_documento WHEN 1 THEN 'nada' ELSE o.tipo END FROM compra_lineas l JOIN compras o ON o.id = l.compra_id WHERE l.producto_id = ?1 AND o.id <> ?2 ORDER BY o.creada_en DESC LIMIT 1), '') WHERE id = ?1").bind(x.producto_id, k.id),
      db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, ref, motivo, usuario_id, creado_en) SELECT ?1, producto_id, -cantidad, 'compra', compra_id, 'Factura borrada', ?2, ?3 FROM compra_lineas WHERE compra_id = ?4 AND n = ?5").bind(yo.negocio_id, yo.id, ahora, k.id, x.n),
    ]),
    ...['pagos_proveedor', 'compra_lineas'].map((t) => db.prepare(`DELETE FROM ${t} WHERE compra_id = ?`).bind(k.id)), db.prepare('DELETE FROM compras WHERE id = ?').bind(k.id),
    auditar(c, 'borrar_compra', { nombre: k.proveedor, folio: k.folio, total: k.total, pagado: k.pagado, lineas: l.results }),
  ]);
  if (f.results[0].archivo) await borrarArchivo(c.env, f.results[0].archivo).catch(() => {});
  return r;
});

borrar.delete('/inventario/salidas/:id', exige('editar_productos'), async (c) => {
  const db = c.env.DB, m = await db.prepare("SELECT m.id, m.creado_en, m.cantidad, p.nombre, p.activo FROM movimientos_stock m JOIN productos p ON p.id = m.producto_id WHERE m.id = ? AND m.negocio_id = ? AND m.clase IS NOT NULL AND m.cantidad <> 0 AND coalesce(substr(m.ref, 1, 6), '') <> 'borra:'").bind(+id(c), n(c)).first<{ id: number; creado_en: number; cantidad: number; nombre: string; activo: number }>();
  if (!m) throw nada('ese movimiento');
  if (!m.activo) throw new Fallo(409, 'producto', `${m.nombre} ya se borró, así que su stock no se puede corregir.`);
  await mesAbierto(c, diaCL(m.creado_en));
  // Con la fecha del original: la merma desaparece del mes en que se anotó.
  return hacer(c, [db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, motivo, usuario_id, creado_en, clase, ref, costo) SELECT negocio_id, producto_id, -cantidad, 'ajuste', 'Borrado', ?2, creado_en, clase, 'borra:' || id, -costo FROM movimientos_stock WHERE id = ?1").bind(m.id, c.get('yo').id), auditar(c, 'borrar_salida', { producto: m.nombre, cantidad: m.cantidad })]);
});
borrar.delete('/inventario/lotes/:id', exige('editar_productos'), async (c) => hacer(c, [c.env.DB.prepare('DELETE FROM lotes WHERE id = ? AND negocio_id = ?').bind(id(c), n(c))]));
borrar.delete('/ventas/:id/boleta', exige('anular'), async (c) => {
  const b = await c.env.DB.prepare('DELETE FROM boletas WHERE venta_id = (SELECT id FROM ventas WHERE id = ? AND negocio_id = ?) RETURNING folio').bind(id(c), n(c)).first();
  if (!b) throw nada('esa boleta');
  return hacer(c, [auditar(c, 'borrar_boleta', { venta: id(c) })]);
});

borrar.delete('/usuarios/:id', exige('usuarios'), async (c) => {
  const u = await usuarioDe(c), db = c.env.DB;
  if (u.id === c.get('yo').id) throw new Fallo(409, 'tu_cuenta', 'No puedes borrar la cuenta con la que estás.');
  // Libera el nombre de usuario; sus ventas conservan quién las hizo.
  const r = await db.prepare("UPDATE usuarios SET activo = 0, borrado_en = ?1, usuario = 'borrado-' || id, clave = NULL, pin = NULL WHERE id = ?2 AND (rol <> 'duena' OR (SELECT count(*) FROM usuarios WHERE negocio_id = ?3 AND rol = 'duena' AND activo = 1 AND id <> ?2) > 0)").bind(Date.now(), u.id, n(c)).run();
  if (!r.meta.changes) throw new Fallo(409, 'duena', 'Siempre debe quedar al menos una dueña o dueño con acceso.');
  return hacer(c, [db.prepare('DELETE FROM invitaciones WHERE usuario_id = ?').bind(u.id), ...cerrarEquipos(db, u.id), auditar(c, 'borrar_usuario', { usuario: u.usuario })]);
});

borrar.delete('/contabilidad/asientos/:id', exige('contabilidad'), async (c) => {
  const db = c.env.DB, a = await db.prepare('SELECT id, fecha, glosa, lineas FROM asientos WHERE id = ? AND negocio_id = ?').bind(id(c), n(c)).first<{ id: string; fecha: string; glosa: string; lineas: string }>();
  if (!a || a.id.startsWith('anula-')) throw nada('ese asiento');
  await mesAbierto(c, a.fecha);
  const lineas = JSON.parse(a.lineas).map((l: any) => ({ cuenta: l.cuenta, debe: l.haber, haber: l.debe }));
  return hacer(c, [db.prepare('INSERT INTO asientos VALUES (?, ?, ?, ?, ?, ?, ?)').bind('anula-' + a.id, n(c), a.fecha, `Anula: ${a.glosa}`, JSON.stringify(lineas), c.get('yo').id, Date.now()), auditar(c, 'borrar_asiento', { nombre: a.glosa })]);
});
/** Las que usa el sistema para armar los libros solo. */
const FIJAS = ['1101', '1102', '1103', '1104', '1105', '1106', '2101', '2102', '2103', '3101', '3102', '4101', '4102', '5101', '5102', '5201', '5202', '5203', '5301', '5302'];
borrar.delete('/contabilidad/cuentas/:id', exige('contabilidad'), async (c) => {
  if (FIJAS.includes(id(c))) throw new Fallo(409, 'cuenta', 'El sistema usa esa cuenta para armar los libros.');
  const db = c.env.DB, usada = await db.prepare("SELECT 1 FROM asientos a, json_each(a.lineas) j WHERE a.negocio_id = ? AND json_extract(j.value, '$.cuenta') = ? LIMIT 1").bind(n(c), id(c)).first();
  if (usada) throw new Fallo(409, 'cuenta', 'Esa cuenta tiene asientos, así que debe quedar en los libros.');
  return hacer(c, [db.prepare('DELETE FROM cuentas WHERE negocio_id = ? AND codigo = ?').bind(n(c), id(c)), auditar(c, 'borrar_cuenta', { nombre: id(c) })]);
});
