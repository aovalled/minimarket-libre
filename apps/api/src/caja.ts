import { AbrirTurno, Anular, Boleta, CerrarTurno, Devolver, MovimientoCaja, Venta } from '#contracts';
import { calcularDevolucion, calcularVenta, costoLinea, diaCL, necesitaBoleta, puede, redondeoDe, repartirDevolucion, turnoAtrasado, type LineaVendida, type Pago, type Totales } from '#domain';
import { Hono } from 'hono';
import { Fallo, auditar, esRepetido, exige, horaReal, mesAbierto, validar, type App, type C } from './base';
import { vencerPuntos } from './clientes';
import { DIAS_BOLETA, leerConfig } from './gestion';

type Turno = { id: string; dia: string; numero: number; inicial: number; abierto_en: number; cerrado_en: number | null; abierto_por: string; nombre: string };
const abierto = (c: C) => c.env.DB.prepare('SELECT t.id, t.dia, t.numero, t.inicial, t.abierto_en, t.cerrado_en, t.abierto_por, u.nombre FROM turnos t JOIN usuarios u ON u.id = t.abierto_por WHERE t.negocio_id = ? AND t.cerrado_en IS NULL').bind(c.get('yo').negocio_id).first<Turno>();
const turnoDe = async (c: C, id: string) => {
  const t = await c.env.DB.prepare("SELECT id, dia, numero, inicial, abierto_en, cerrado_en, abierto_por, '' nombre FROM turnos WHERE id = ? AND negocio_id = ?").bind(id, c.get('yo').negocio_id).first<Turno>();
  if (!t) throw new Fallo(404, 'turno', 'No encontramos ese turno.');
  return t;
};

/** Lo que debería haber en el turno. Las anulaciones descuentan del turno en que se hacen. */
export async function totalesTurno(db: D1Database, t: { id: string; inicial: number }) {
  const { results } = await db.prepare(`SELECT p.medio, sum(p.monto) + CASE WHEN p.medio = 'efectivo' THEN sum(v.redondeo) ELSE 0 END monto FROM ventas v JOIN pagos p ON p.venta_id = v.id WHERE v.turno_id = ?1 GROUP BY p.medio
    UNION ALL SELECT p.medio, -sum(p.monto) - CASE WHEN p.medio = 'efectivo' THEN sum(v.redondeo) ELSE 0 END FROM anulaciones a JOIN ventas v ON v.id = a.venta_id JOIN pagos p ON p.venta_id = v.id WHERE a.turno_id = ?1 GROUP BY p.medio
    UNION ALL SELECT p.medio, -sum(p.monto) - CASE WHEN p.medio = 'efectivo' THEN sum(d.redondeo) ELSE 0 END FROM devoluciones d JOIN devolucion_pagos p ON p.devolucion_id = d.id WHERE d.turno_id = ?1 GROUP BY p.medio
    -- Un inverso resta de lo que corrige: no aparece como plata que entró o salió.
    UNION ALL SELECT CASE WHEN r.reverso_id IS NULL THEN m.tipo WHEN m.tipo = 'ingreso' THEN 'retiro' ELSE 'ingreso' END, CASE WHEN r.reverso_id IS NULL THEN m.monto ELSE -m.monto END FROM movimientos_caja m LEFT JOIN caja_reversos r ON r.reverso_id = m.id WHERE m.turno_id = ?1`).bind(t.id).all<{ medio: string; monto: number }>();
  const s: Totales & { ingresos: number; retiros: number; ventas_efectivo: number } = { efectivo: t.inicial, debito: 0, credito: 0, transferencia: 0, fiado: 0, ingresos: 0, retiros: 0, ventas_efectivo: 0 };
  for (const { medio, monto } of results) {
    if (medio === 'ingreso') { s.ingresos += monto; s.efectivo += monto; }
    else if (medio === 'retiro') { s.retiros += monto; s.efectivo -= monto; }
    else { s[medio as keyof Totales] += monto; if (medio === 'efectivo') s.ventas_efectivo += monto; }
  }
  return s;
}

export const turnos = new Hono<App>();
turnos.use(exige('vender'));
turnos.get('/actual', async (c) => {
  const t = await abierto(c);
  const ant = await c.env.DB.prepare('SELECT fondo, dia, numero, cierra_dia FROM turnos WHERE negocio_id = ? AND cerrado_en IS NOT NULL ORDER BY cerrado_en DESC LIMIT 1').bind(c.get('yo').negocio_id).first();
  return c.json({ turno: t && { ...t, totales: await totalesTurno(c.env.DB, t) }, anterior: ant });
});
/** Turnos ya cerrados de un día, con lo que se vendió, contó y retiró en cada uno. */
turnos.get('/cerrados', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT t.numero, t.contado, t.debito, t.credito, t.esperado, t.fondo, t.retiro, t.nota_cierre, t.atrasado, u.nombre FROM turnos t JOIN usuarios u ON u.id = t.cerrado_por WHERE t.negocio_id = ? AND t.dia = ? AND t.cerrado_en IS NOT NULL ORDER BY t.numero').bind(c.get('yo').negocio_id, c.req.query('dia') ?? diaCL()).all<{ contado: number; debito: number; credito: number; esperado: string }>();
  return c.json(results.map(({ esperado, ...t }) => {
    const e = JSON.parse(esperado);
    return { ...t, ventas: e.ventas_efectivo + e.debito + e.credito + e.transferencia + (e.fiado ?? 0), diferencia: t.contado - e.efectivo + t.debito - e.debito + t.credito - e.credito };
  }));
});
/** Lo que entró y salió aparte de las ventas en el turno abierto, sin lo borrado. */
turnos.get('/movimientos', async (c) => c.json((await c.env.DB.prepare('SELECT m.id, m.tipo, m.monto, m.motivo, m.creado_en, u.nombre FROM movimientos_caja m JOIN turnos t ON t.id = m.turno_id LEFT JOIN usuarios u ON u.id = m.usuario_id WHERE t.negocio_id = ? AND t.cerrado_en IS NULL AND NOT EXISTS (SELECT 1 FROM caja_reversos WHERE m.id = movimiento_id OR (m.id = reverso_id AND movimiento_id IN (SELECT id FROM movimientos_caja WHERE turno_id = t.id))) ORDER BY m.creado_en DESC').bind(c.get('yo').negocio_id).all()).results));
turnos.post('/', async (c) => {
  const b = await validar(c, AbrirTurno), yo = c.get('yo'), db = c.env.DB, en = horaReal(b.en), dia = diaCL(en);
  if (await db.prepare('SELECT 1 FROM turnos WHERE id = ? AND negocio_id = ?').bind(b.id, yo.negocio_id).first()) return c.json({ id: b.id });
  if (await abierto(c)) throw new Fallo(409, 'turno_abierto', 'Ya hay un turno abierto. Ciérralo antes de abrir otro.');
  const ant = await db.prepare('SELECT fondo FROM turnos WHERE negocio_id = ? ORDER BY cerrado_en DESC LIMIT 1').bind(yo.negocio_id).first<number>('fondo');
  if (ant != null && ant !== b.inicial && !b.nota) throw new Fallo(400, 'nota', 'El efectivo no coincide con lo que quedó. Escribe un comentario.');
  try {
    await db.batch([
      db.prepare('INSERT INTO turnos (id, negocio_id, dia, numero, abierto_por, abierto_en, inicial, fondo_anterior, conteo_inicial, nota_apertura) SELECT ?1, ?2, ?3, coalesce(max(numero), 0) + 1, ?4, ?5, ?6, ?7, ?8, ?9 FROM turnos WHERE negocio_id = ?2 AND dia = ?3')
        .bind(b.id, yo.negocio_id, dia, yo.id, en, b.inicial, ant, b.conteo ? JSON.stringify(b.conteo) : null, b.nota),
      auditar(c, 'abrir_turno', { turno: b.id, inicial: b.inicial, esperado: ant, nota: b.nota }),
    ]);
  } catch (e) {
    if (esRepetido(e)) throw new Fallo(409, 'turno_abierto', 'Ya hay un turno abierto. Ciérralo antes de abrir otro.');
    throw e;
  }
  return c.json({ id: b.id }, 201);
});
turnos.post('/:id/cerrar', async (c) => {
  const b = await validar(c, CerrarTurno), yo = c.get('yo'), db = c.env.DB, t = await turnoDe(c, c.req.param('id')), en = Math.max(horaReal(b.en), t.abierto_en);
  if (t.cerrado_en) return c.json({ ok: true });
  const atrasado = turnoAtrasado(t.dia, en);
  // Si el equipo dice que cerró a tiempo pero llega al otro día, entra igual (pudo estar sin internet) y queda marcado.
  const tarde = atrasado || turnoAtrasado(t.dia);
  const e = await totalesTurno(db, t);
  const cuadra = e.efectivo === b.contado && e.debito === b.debito && e.credito === b.credito;
  if ((!cuadra || atrasado || b.fondo === 0) && !b.nota) throw new Fallo(400, 'nota', atrasado ? 'Escribe por qué se cierra atrasado.' : 'Hay una diferencia o el cajón queda vacío. Escribe un comentario.');
  await db.batch([
    db.prepare('UPDATE turnos SET cerrado_por = ?, cerrado_en = ?, contado = ?, conteo_final = ?, debito = ?, credito = ?, esperado = ?, fondo = ?, retiro = ?, nota_cierre = ?, cierra_dia = ?, atrasado = ? WHERE id = ? AND cerrado_en IS NULL')
      .bind(yo.id, en, b.contado, b.conteo ? JSON.stringify(b.conteo) : null, b.debito, b.credito, JSON.stringify(e), b.fondo, b.contado - b.fondo, b.nota, b.cierra_dia ? 1 : 0, tarde ? 1 : 0, t.id),
    auditar(c, 'cerrar_turno', { turno: t.id, contado: b.contado, esperado: e.efectivo, fondo: b.fondo, nota: b.nota, atrasado: tarde }),
  ]);
  return c.json({ ok: true });
});
turnos.post('/movimientos', async (c) => {
  const b = await validar(c, MovimientoCaja), yo = c.get('yo'), t = await turnoDe(c, b.turno_id), en = Math.max(horaReal(b.en), t.abierto_en);
  if (await c.env.DB.prepare('SELECT 1 FROM movimientos_caja WHERE id = ?').bind(b.id).first()) return c.json({ ok: true });
  if (t.cerrado_en) throw new Fallo(409, 'turno_cerrado', 'Ese turno ya se cerró.');
  await mesAbierto(c, t.dia);
  if (b.clase === 'duena' && !puede(yo.rol, 'anotar_plata')) throw new Fallo(403, 'permiso', 'Solo la dueña, el dueño o un administrador anota un retiro personal.');
  const db = c.env.DB, sale = b.tipo === 'retiro' ? b.clase : null;
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO movimientos_caja VALUES (?, ?, ?, ?, ?, ?, ?)').bind(b.id, t.id, b.tipo, b.monto, b.motivo, yo.id, en),
    // Mismo id: la plata sale una vez de la caja y queda explicada como gasto, retiro o guardada.
    ...(sale === 'guardado' ? [db.prepare("INSERT INTO traspasos VALUES (?, ?, 'guardado', ?, ?, ?)").bind(b.id, yo.negocio_id, b.monto, yo.id, en)] : sale ? [db.prepare("INSERT INTO gastos (id, negocio_id, tipo, categoria, detalle, monto, medio, fecha, usuario_id, creado_en) VALUES (?, ?, ?, ?, ?, ?, 'caja', ?, ?, ?)").bind(b.id, yo.negocio_id, sale, b.categoria, b.motivo, b.monto, diaCL(en), yo.id, en)] : []),
    auditar(c, b.tipo, { monto: b.monto, motivo: b.motivo }),
  ]);
  return c.json({ ok: true }, 201);
});

type Prod = { id: string; nombre: string; precio: number; por_kilo: number; exento: number; costo_prom: number };
export const ventas = new Hono<App>();
ventas.post('/', exige('vender'), async (c) => {
  const b = await validar(c, Venta), yo = c.get('yo'), db = c.env.DB;
  if (await db.prepare('SELECT 1 FROM ventas WHERE id = ? AND negocio_id = ?').bind(b.id, yo.negocio_id).first()) return c.json({ id: b.id });
  const t = await turnoDe(c, b.turno_id);
  // Nunca antes de abrir el turno: así una venta no se puede anotar en otra fecha.
  const en = Math.max(horaReal(b.en), t.abierto_en), quien = b.vendedor_id ?? yo.id;
  // Una venta hecha antes del cierre entra aunque se suba después, hasta una semana, y queda anotada en el historial.
  if (t.cerrado_en && (en > t.cerrado_en || Date.now() - t.cerrado_en > 7 * 864e5)) throw new Fallo(409, 'turno_cerrado', 'Ese turno ya se cerró. Abre uno nuevo para vender.');
  await mesAbierto(c, t.dia);
  if (quien !== yo.id) {
    if (!puede(yo.rol, 'anular')) throw new Fallo(403, 'permiso', 'Esta venta la hizo otra persona. Debe subirla esa persona, la dueña, el dueño o un administrador.');
    if (!(await db.prepare('SELECT 1 FROM usuarios WHERE id = ? AND negocio_id = ?').bind(quien, yo.negocio_id).first())) throw new Fallo(400, 'usuario', 'No encontramos a quien hizo la venta.');
  }
  if (b.descuento && !puede(yo.rol, 'descontar')) throw new Fallo(403, 'permiso', 'Tu cuenta no puede aplicar descuentos.');
  if (b.descuento?.tipo === 'otro' && !b.descuento.motivo) throw new Fallo(400, 'motivo', 'Escribe el motivo del descuento.');
  const ids = JSON.stringify([...new Set(b.lineas.flatMap((l) => l.producto_id ?? []))]);
  const [ps, viejos] = await db.batch<Prod & { producto_id: string; hasta: number | null }>([
    db.prepare('SELECT id, nombre, precio, por_kilo, exento, costo_prom FROM productos WHERE negocio_id = ? AND id IN (SELECT value FROM json_each(?))').bind(yo.negocio_id, ids),
    // Los precios que ha tenido y hasta cuándo rigió cada uno.
    db.prepare('SELECT h.producto_id, h.precio, (SELECT min(creado_en) FROM precios_historial WHERE producto_id = h.producto_id AND id > h.id) hasta FROM precios_historial h WHERE h.producto_id IN (SELECT value FROM json_each(?))').bind(ids),
  ]);
  const prods = new Map(ps.results.map((p) => [p.id, p])), libre = puede(yo.rol, 'editar_productos'), antiguos: string[] = [];
  const tuvo = new Set(viejos.results.filter((p) => libre || !p.hasta || p.hasta > en - 7 * 864e5).map((p) => `${p.producto_id}:${p.precio}`));
  const lineas = b.lineas.map((l) => {
    const p = l.producto_id ? prods.get(l.producto_id) : null;
    if (l.producto_id && !p) throw new Fallo(400, 'producto', `No encontramos ${l.nombre}.`);
    // Sin conexión se vende con el último precio conocido: vale si rigió hasta hace una semana. Quien cambia precios puede usar uno más viejo.
    if (p && p.precio !== l.precio) {
      if (!tuvo.has(`${p.id}:${l.precio}`)) throw new Fallo(400, 'precio', `El precio de ${p.nombre} cambió hace días. Debe subirla la dueña, el dueño o un administrador.`);
      antiguos.push(p.nombre);
    }
    return { ...l, nombre: p?.nombre ?? l.nombre, por_kilo: !!p?.por_kilo, exento: !!p?.exento, costo: p ? costoLinea(p.costo_prom, l.cantidad, !!p.por_kilo) : 0 };
  });
  const conf = await leerConfig(c), v = calcularVenta(lineas, b.descuento?.pct, b.canje), pagos = b.pagos as Pago[];
  if (b.cliente_id && !(await db.prepare('SELECT 1 FROM clientes WHERE id = ? AND negocio_id = ?').bind(b.cliente_id, yo.negocio_id).first())) throw new Fallo(400, 'cliente', 'No encontramos a ese cliente.');
  if (b.canje) {
    if (!b.cliente_id || !conf.puntos_activo) throw new Fallo(400, 'puntos', 'Elige un cliente con puntos para canjear.');
    if (b.canje < conf.puntos_min) throw new Fallo(400, 'puntos', `El canje mínimo es de ${conf.puntos_min} puntos.`);
    await vencerPuntos(db, { cliente: b.cliente_id, negocio: yo.negocio_id }, conf.puntos_meses);
  }
  const gana = b.cliente_id && conf.puntos_activo ? Math.floor(v.total / conf.puntos_por) : 0;
  if (pagos.reduce((s, p) => s + p.monto, 0) !== v.total) throw new Fallo(400, 'pagos', 'Los pagos no suman el total de la venta.');
  const boleta = necesitaBoleta(pagos, conf.siempre_emite), ahora = Date.now(), detalle = JSON.stringify(v.detalle.map((l, n) => ({ ...l, n, por_kilo: +l.por_kilo })));
  try {
    await db.batch([
      db.prepare('INSERT INTO ventas VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(b.id, yo.negocio_id, t.id, quien, v.total, v.neto, v.iva, redondeoDe(pagos), v.descuento, b.descuento?.tipo ?? null, b.descuento?.motivo ?? null, boleta ? 1 : 0, en, ahora),
      // Todas las líneas en dos sentencias, para no repetirlas una por una.
      db.prepare("INSERT INTO venta_lineas SELECT ?1, value ->> 'n', value ->> 'producto_id', value ->> 'nombre', value ->> 'cantidad', value ->> 'por_kilo', value ->> 'precio', value ->> 'total', value ->> 'neto', value ->> 'costo' FROM json_each(?2)").bind(b.id, detalle),
      db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, ref, usuario_id, creado_en) SELECT ?1, value ->> 'producto_id', -(value ->> 'cantidad'), 'venta', ?2, ?3, ?4 FROM json_each(?5) WHERE value ->> 'producto_id' IS NOT NULL").bind(yo.negocio_id, b.id, quien, en, detalle),
      ...pagos.map((p) => db.prepare('INSERT INTO pagos VALUES (?, ?, ?)').bind(b.id, p.medio, p.monto)),
      ...(b.boleta && boleta ? [db.prepare("INSERT INTO boletas VALUES (?, '', ?, ?)").bind(b.id, yo.id, en)] : []),
      ...(b.cliente_id ? [db.prepare('INSERT INTO venta_cliente VALUES (?, ?)').bind(b.id, b.cliente_id)] : []),
      ...(b.canje ? [db.prepare("INSERT INTO puntos (cliente_id, tipo, puntos, venta_id, usuario_id, creado_en) VALUES (?, 'canje', ?, ?, ?, ?)").bind(b.cliente_id, -b.canje, b.id, yo.id, en)] : []),
      ...(gana ? [db.prepare("INSERT INTO puntos (cliente_id, tipo, puntos, venta_id, usuario_id, creado_en) VALUES (?, 'gana', ?, ?, ?, ?)").bind(b.cliente_id, gana, b.id, yo.id, en)] : []),
      ...(t.cerrado_en || quien !== yo.id ? [auditar(c, 'venta_atrasada', { venta: b.id, total: v.total, turno: t.numero, dia: t.dia })] : []),
      ...(antiguos.length ? [auditar(c, 'precio_anterior', { venta: b.id, producto: antiguos.join(', ').slice(0, 200) })] : []),
      ...(b.descuento ? [auditar(c, 'descuento', { venta: b.id, monto: v.descuento, ...b.descuento })] : []),
    ]);
  } catch (e) {
    if (/sin_puntos/.test(String((e as Error).message))) throw new Fallo(409, 'puntos', 'Ese cliente ya no tiene puntos suficientes.');
    if (!esRepetido(e)) throw e; // llegó dos veces a la vez: ya quedó registrada
  }
  return c.json({ id: b.id }, 201);
});
ventas.get('/', exige('vender'), async (c) => {
  const dia = c.req.query('dia') ?? diaCL(), pend = c.req.query('pendientes') === '1', n = c.get('yo').negocio_id;
  const { results } = await c.env.DB.prepare(`SELECT v.id, v.total, v.descuento, v.creada_en, v.necesita_boleta, u.nombre vendedor, t.numero turno, t.dia, b.folio, b.venta_id IS NOT NULL boleta, a.motivo anulada, (SELECT coalesce(sum(total), 0) FROM devoluciones WHERE venta_id = v.id) devuelto,
      (SELECT group_concat(medio, ',') FROM pagos WHERE venta_id = v.id) medios, (SELECT group_concat(nombre, ', ') FROM venta_lineas WHERE venta_id = v.id) detalle
    FROM ${pend ? 'ventas v JOIN turnos t ON t.id = v.turno_id' : 'turnos t CROSS JOIN ventas v ON v.turno_id = t.id'} JOIN usuarios u ON u.id = v.usuario_id LEFT JOIN boletas b ON b.venta_id = v.id LEFT JOIN anulaciones a ON a.venta_id = v.id
    WHERE ${pend ? 'v.negocio_id = ?1 AND v.necesita_boleta = 1 AND v.creada_en > ?2 AND b.venta_id IS NULL AND a.venta_id IS NULL AND v.total > devuelto' : 't.negocio_id = ?1 AND t.dia = ?2'} ORDER BY v.creada_en DESC LIMIT 500`).bind(n, pend ? Date.now() - DIAS_BOLETA * 864e5 : dia).all();
  return c.json(results);
});
const ventaDe = async (c: C) => {
  const v = await c.env.DB.prepare('SELECT v.id, v.total, v.necesita_boleta, b.venta_id IS NOT NULL boleta, a.venta_id IS NOT NULL anulada FROM ventas v LEFT JOIN boletas b ON b.venta_id = v.id LEFT JOIN anulaciones a ON a.venta_id = v.id WHERE v.id = ? AND v.negocio_id = ?').bind(c.req.param('id') ?? '', c.get('yo').negocio_id).first<{ id: string; total: number; necesita_boleta: number; boleta: number; anulada: number }>();
  if (!v) throw new Fallo(404, 'venta', 'No encontramos esa venta.');
  return v;
};
const lineasDe = async (c: C, id: string) => (await c.env.DB.prepare('SELECT l.n, l.producto_id, l.nombre, l.cantidad, l.por_kilo, l.precio, l.total, l.neto, l.costo, coalesce((SELECT sum(cantidad) FROM devolucion_lineas WHERE venta_id = l.venta_id AND n = l.n), 0) devuelto FROM venta_lineas l WHERE l.venta_id = ? ORDER BY l.n').bind(id).all<LineaVendida & { producto_id: string | null; nombre: string }>()).results;
const pagadoDe = async (c: C, id: string): Promise<Partial<Totales>> => Object.fromEntries((await c.env.DB.prepare('SELECT medio, sum(monto) monto FROM pagos_v WHERE venta_id = ? GROUP BY medio').bind(id).all<Pago>()).results.map((p) => [p.medio, p.monto]));
/** Los topes viven en la base: si dos personas devuelven lo mismo a la vez, la segunda no pasa. */
async function sinDoble(f: () => Promise<unknown>) {
  try { await f(); } catch (e) {
    if (/anulaciones\.venta_id/.test(String((e as Error).message))) return; // dos personas la anularon a la vez: ya está
    if (/ya_devuelto/.test(String((e as Error).message))) throw new Fallo(409, 'devuelto', 'Parte de esta venta ya se devolvió. Ábrela de nuevo para ver lo que queda.');
    throw e;
  }
}
/** Lo que hace falta para elegir qué se devuelve. El costo no sale de aquí: el cajero no lo ve. */
ventas.get('/:id', exige('anular'), async (c) => {
  const v = await ventaDe(c);
  return c.json({ lineas: (await lineasDe(c, v.id)).map((l) => ({ ...l, costo: 0 })), pagado: await pagadoDe(c, v.id) });
});
ventas.post('/:id/devolver', exige('anular'), async (c) => {
  const b = await validar(c, Devolver), v = await ventaDe(c), yo = c.get('yo'), db = c.env.DB, ahora = Date.now();
  if (await db.prepare('SELECT 1 FROM devoluciones WHERE id = ? AND venta_id = ?').bind(b.id, v.id).first()) return c.json({ boleta: !!v.boleta });
  if (v.anulada) throw new Fallo(409, 'anulada', 'Esta venta está anulada.');
  const t = await abierto(c), lineas = await lineasDe(c, v.id), pide = Object.fromEntries(b.lineas.map((l) => [l.n, l.cantidad]));
  if (!t) throw new Fallo(409, 'turno', 'Abre un turno antes de anular, porque se devuelve plata de la caja.');
  if (b.lineas.some((l) => { const x = lineas.find((y) => y.n === l.n); return !x || l.cantidad > x.cantidad - x.devuelto; })) throw new Fallo(400, 'cantidad', 'No se puede devolver más de lo que queda en la venta.');
  const d = calcularDevolucion(lineas, pide), pagos = repartirDevolucion(d.total, b.medio, await pagadoDe(c, v.id));
  // Los puntos quedan como si solo se hubiera comprado lo que no se devolvió.
  const pt = await db.prepare("SELECT cliente_id, sum(puntos) hay, sum(CASE tipo WHEN 'gana' THEN puntos ELSE 0 END) gana, -sum(CASE tipo WHEN 'canje' THEN puntos ELSE 0 END) canje FROM puntos WHERE venta_id = ? GROUP BY cliente_id").bind(v.id).first<{ cliente_id: string; hay: number; gana: number; canje: number }>();
  const puntos = pt ? Math.floor((pt.gana * d.queda) / v.total) - Math.round((pt.canje * d.queda) / v.total) - pt.hay : 0;
  try {
    await sinDoble(() => db.batch([
      db.prepare('INSERT INTO devoluciones VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(b.id, v.id, t.id, b.motivo, d.total, d.neto, d.iva, d.descuento, redondeoDe(pagos), yo.id, ahora),
      ...d.detalle.flatMap((l) => {
        const x = lineas.find((y) => y.n === l.n)!;
        return [db.prepare('INSERT INTO devolucion_lineas VALUES (?, ?, ?, ?, ?, ?, ?)').bind(b.id, v.id, l.n, l.cantidad, l.total, l.neto, l.costo),
          ...(x.producto_id ? [db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, ref, motivo, usuario_id, creado_en) VALUES (?, ?, ?, 'anulacion', ?, ?, ?, ?)").bind(yo.negocio_id, x.producto_id, l.cantidad, v.id, b.motivo, yo.id, ahora)] : [])];
      }),
      ...pagos.map((p) => db.prepare('INSERT INTO devolucion_pagos VALUES (?, ?, ?, ?)').bind(b.id, v.id, p.medio, p.monto)),
      ...(puntos ? [db.prepare("INSERT INTO puntos (cliente_id, tipo, puntos, venta_id, usuario_id, creado_en) VALUES (?, 'reverso', ?, ?, ?, ?)").bind(pt!.cliente_id, puntos, v.id, yo.id, ahora)] : []),
      auditar(c, 'devolver_venta', { venta: v.id, producto: d.detalle.map((l) => lineas.find((y) => y.n === l.n)!.nombre).join(', ').slice(0, 200), total: d.total, motivo: b.motivo }),
    ]));
  } catch (e) {
    if (!esRepetido(e)) throw e; // llegó dos veces a la vez: ya quedó registrada
  }
  return c.json({ boleta: !!v.boleta }, 201);
});
ventas.post('/:id/anular', exige('anular'), async (c) => {
  const b = await validar(c, Anular), v = await ventaDe(c), yo = c.get('yo'), t = await abierto(c), db = c.env.DB, ahora = Date.now();
  if (v.anulada) return c.json({ boleta: !!v.boleta });
  if (!t) throw new Fallo(409, 'turno', 'Abre un turno antes de anular, porque se devuelve plata de la caja.');
  await sinDoble(() => db.batch([
    db.prepare('INSERT INTO anulaciones VALUES (?, ?, ?, ?, ?)').bind(v.id, t.id, b.motivo, yo.id, ahora),
    db.prepare("INSERT INTO movimientos_stock (negocio_id, producto_id, cantidad, tipo, ref, motivo, usuario_id, creado_en) SELECT ?, producto_id, cantidad, 'anulacion', venta_id, ?, ?, ? FROM venta_lineas WHERE venta_id = ? AND producto_id IS NOT NULL").bind(yo.negocio_id, b.motivo, yo.id, ahora, v.id),
    db.prepare("INSERT INTO puntos (cliente_id, tipo, puntos, venta_id, usuario_id, creado_en) SELECT cliente_id, 'reverso', -sum(puntos), venta_id, ?, ? FROM puntos WHERE venta_id = ? GROUP BY cliente_id").bind(yo.id, ahora, v.id),
    auditar(c, 'anular_venta', { venta: v.id, total: v.total, motivo: b.motivo }),
  ]));
  return c.json({ boleta: !!v.boleta });
});
/** Marca de una vez las boletas pendientes de un día. */
ventas.post('/boletas', exige('vender'), async (c) => {
  const dia = c.req.query('dia') ?? diaCL(), yo = c.get('yo');
  const r = await c.env.DB.prepare("INSERT INTO boletas SELECT v.id, '', ?1, ?2 FROM turnos t CROSS JOIN ventas v ON v.turno_id = t.id WHERE t.negocio_id = ?3 AND t.dia = ?4 AND v.necesita_boleta = 1 AND NOT EXISTS (SELECT 1 FROM anulaciones WHERE venta_id = v.id) AND v.total > (SELECT coalesce(sum(total), 0) FROM devoluciones WHERE venta_id = v.id) ON CONFLICT DO NOTHING").bind(yo.id, Date.now(), yo.negocio_id, dia).run();
  await auditar(c, 'boletas_dia', { dia, boletas: r.meta.changes }).run();
  return c.json({ marcadas: r.meta.changes });
});
ventas.post('/:id/boleta', exige('vender'), async (c) => {
  const b = await validar(c, Boleta), v = await ventaDe(c);
  if (!v.necesita_boleta) throw new Fallo(409, 'boleta', 'Esta venta no necesita otra boleta.');
  if (v.anulada) throw new Fallo(409, 'anulada', 'Esta venta está anulada.');
  await c.env.DB.prepare('INSERT INTO boletas VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(v.id, b.folio, c.get('yo').id, Date.now()).run();
  return c.json({ ok: true });
});
