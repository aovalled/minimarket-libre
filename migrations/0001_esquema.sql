-- Plata en pesos enteros, costos en milésimas, peso en gramos, fechas en milisegundos UTC.
-- persona (movimientos_stock): quién se llevó algo del negocio para su casa. Es un nombre y no una cuenta: la familia no siempre tiene usuario.
-- bienvenida (usuarios): 1 si todavía falta mostrarle el saludo. Solo lo ve quien crea la tienda.
-- documento (productos): con qué se compró por última vez: '' (no se ha dicho), factura, boleta o nada. Sin factura el IVA no se recupera y es parte del costo.
-- adicional (compra_lineas): impuesto adicional de bebidas y alcoholes, en décimas de por ciento (205 es 20,5%). Es parte del costo.
-- sin_documento (compras): una compra sin documento se guarda como boleta más esta marca: el IVA se trata igual.
CREATE TABLE negocios (id TEXT PRIMARY KEY, nombre TEXT NOT NULL);
CREATE TABLE usuarios (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), usuario TEXT NOT NULL UNIQUE COLLATE NOCASE, nombre TEXT NOT NULL, rol TEXT NOT NULL CHECK (rol IN ('duena','administrador','cajero','contador')), clave TEXT, activo INTEGER NOT NULL DEFAULT 1, creado_en INTEGER NOT NULL, pin TEXT, borrado_en INTEGER, bienvenida INTEGER NOT NULL DEFAULT 0);
CREATE TABLE invitaciones (hash TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id), vence_en INTEGER NOT NULL, usada_en INTEGER);
CREATE TABLE sesiones (hash TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id), dispositivo TEXT NOT NULL, creada_en INTEGER NOT NULL, vence_en INTEGER NOT NULL);
CREATE INDEX sesiones_usuario ON sesiones(usuario_id);
CREATE TABLE intentos (clave TEXT PRIMARY KEY, fallos INTEGER NOT NULL, hasta INTEGER NOT NULL, ultimo INTEGER NOT NULL);
CREATE TABLE auditoria (id INTEGER PRIMARY KEY, negocio_id TEXT NOT NULL, usuario_id TEXT, accion TEXT NOT NULL, detalle TEXT NOT NULL, creada_en INTEGER NOT NULL);
CREATE INDEX auditoria_fecha ON auditoria(negocio_id, id);
CREATE TABLE configuracion (negocio_id TEXT PRIMARY KEY REFERENCES negocios(id), valor TEXT NOT NULL);

CREATE TABLE categorias (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), nombre TEXT NOT NULL, margen INTEGER NOT NULL, dibujo TEXT NOT NULL, orden INTEGER NOT NULL);
CREATE TABLE productos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), nombre TEXT NOT NULL, categoria_id TEXT NOT NULL REFERENCES categorias(id), por_kilo INTEGER NOT NULL, exento INTEGER NOT NULL, precio INTEGER NOT NULL CHECK (precio > 0), margen INTEGER, costo_prom INTEGER NOT NULL DEFAULT 0, ultimo_costo INTEGER NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0, stock_min INTEGER NOT NULL DEFAULT 0, favorito INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 1, dibujo TEXT, foto TEXT, costo_anterior INTEGER NOT NULL DEFAULT 0, proveedor_id TEXT, por_caja INTEGER NOT NULL DEFAULT 1, documento TEXT NOT NULL DEFAULT '');
CREATE INDEX productos_nombre ON productos(negocio_id, nombre);
CREATE TABLE codigos_producto (negocio_id TEXT NOT NULL, codigo TEXT NOT NULL, producto_id TEXT NOT NULL REFERENCES productos(id), PRIMARY KEY (negocio_id, codigo));
CREATE INDEX codigos_de ON codigos_producto(producto_id);
CREATE TABLE precios_historial (id INTEGER PRIMARY KEY, producto_id TEXT NOT NULL REFERENCES productos(id), precio INTEGER NOT NULL, usuario_id TEXT, creado_en INTEGER NOT NULL);
CREATE INDEX precios_de ON precios_historial(producto_id, precio);
CREATE TABLE movimientos_stock (id INTEGER PRIMARY KEY, negocio_id TEXT NOT NULL, producto_id TEXT NOT NULL REFERENCES productos(id), cantidad INTEGER NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('venta','anulacion','compra','ajuste')), ref TEXT, motivo TEXT, usuario_id TEXT, creado_en INTEGER NOT NULL, clase TEXT, costo INTEGER NOT NULL DEFAULT 0, persona TEXT);
CREATE INDEX stock_de ON movimientos_stock(producto_id, id);
-- El stock solo cambia por movimientos.
CREATE TRIGGER stock_suma AFTER INSERT ON movimientos_stock BEGIN UPDATE productos SET stock = stock + NEW.cantidad WHERE id = NEW.producto_id; END;

CREATE TABLE turnos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), dia TEXT NOT NULL, numero INTEGER NOT NULL, abierto_por TEXT NOT NULL REFERENCES usuarios(id), abierto_en INTEGER NOT NULL, inicial INTEGER NOT NULL CHECK (inicial >= 0), fondo_anterior INTEGER, conteo_inicial TEXT, nota_apertura TEXT NOT NULL,
  cerrado_por TEXT REFERENCES usuarios(id), cerrado_en INTEGER, contado INTEGER, conteo_final TEXT, debito INTEGER, credito INTEGER, esperado TEXT, fondo INTEGER, retiro INTEGER, nota_cierre TEXT, cierra_dia INTEGER, atrasado INTEGER,
  UNIQUE (negocio_id, dia, numero), CHECK (cerrado_en IS NULL OR contado = fondo + retiro));
CREATE INDEX turnos_cierre ON turnos(negocio_id, cerrado_en);
-- Un solo turno abierto por punto de cobro.
CREATE UNIQUE INDEX turno_abierto ON turnos(negocio_id) WHERE cerrado_en IS NULL;
CREATE TABLE movimientos_caja (id TEXT PRIMARY KEY, turno_id TEXT NOT NULL REFERENCES turnos(id), tipo TEXT NOT NULL CHECK (tipo IN ('ingreso','retiro')), monto INTEGER NOT NULL CHECK (monto > 0), motivo TEXT NOT NULL, usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL);
CREATE INDEX movimientos_turno ON movimientos_caja(turno_id);

CREATE TABLE ventas (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), turno_id TEXT NOT NULL REFERENCES turnos(id), usuario_id TEXT NOT NULL REFERENCES usuarios(id), total INTEGER NOT NULL, neto INTEGER NOT NULL, iva INTEGER NOT NULL, redondeo INTEGER NOT NULL, descuento INTEGER NOT NULL, descuento_tipo TEXT, descuento_motivo TEXT, necesita_boleta INTEGER NOT NULL, creada_en INTEGER NOT NULL, sincronizada_en INTEGER NOT NULL);
CREATE INDEX ventas_turno ON ventas(turno_id);
CREATE INDEX ventas_fecha ON ventas(negocio_id, creada_en);
CREATE INDEX ventas_boleta ON ventas(negocio_id, creada_en) WHERE necesita_boleta = 1;
CREATE TABLE venta_lineas (venta_id TEXT NOT NULL REFERENCES ventas(id), n INTEGER NOT NULL, producto_id TEXT REFERENCES productos(id), nombre TEXT NOT NULL, cantidad INTEGER NOT NULL, por_kilo INTEGER NOT NULL, precio INTEGER NOT NULL, total INTEGER NOT NULL, neto INTEGER NOT NULL, costo INTEGER NOT NULL, PRIMARY KEY (venta_id, n));
CREATE TABLE pagos (venta_id TEXT NOT NULL REFERENCES ventas(id), medio TEXT NOT NULL CHECK (medio IN ('efectivo','debito','credito','transferencia','fiado')), monto INTEGER NOT NULL CHECK (monto > 0), PRIMARY KEY (venta_id, medio));
CREATE TABLE anulaciones (venta_id TEXT PRIMARY KEY REFERENCES ventas(id), turno_id TEXT NOT NULL REFERENCES turnos(id), motivo TEXT NOT NULL, usuario_id TEXT NOT NULL, creada_en INTEGER NOT NULL);
CREATE INDEX anulaciones_turno ON anulaciones(turno_id);
CREATE TABLE boletas (venta_id TEXT PRIMARY KEY REFERENCES ventas(id), folio TEXT NOT NULL, usuario_id TEXT NOT NULL, creada_en INTEGER NOT NULL);

CREATE TABLE proveedores (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), nombre TEXT NOT NULL, rut TEXT NOT NULL, telefono TEXT NOT NULL, dias_entrega INTEGER NOT NULL DEFAULT 2, dias_pedido INTEGER NOT NULL DEFAULT 7, activo INTEGER NOT NULL DEFAULT 1);
CREATE TABLE compras (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), proveedor_id TEXT NOT NULL REFERENCES proveedores(id), tipo TEXT NOT NULL CHECK (tipo IN ('factura','boleta')), folio TEXT NOT NULL, fecha TEXT NOT NULL, vence TEXT, neto INTEGER NOT NULL, exento INTEGER NOT NULL, iva INTEGER NOT NULL, otros INTEGER NOT NULL, total INTEGER NOT NULL, total_calculado INTEGER NOT NULL, archivo TEXT, usuario_id TEXT NOT NULL REFERENCES usuarios(id), creada_en INTEGER NOT NULL, sin_documento INTEGER NOT NULL DEFAULT 0, UNIQUE (negocio_id, proveedor_id, tipo, folio));
CREATE INDEX compras_vence ON compras(negocio_id, vence);
CREATE TABLE compra_lineas (compra_id TEXT NOT NULL REFERENCES compras(id), n INTEGER NOT NULL, producto_id TEXT NOT NULL REFERENCES productos(id), comprado INTEGER NOT NULL, por_caja INTEGER NOT NULL, cantidad INTEGER NOT NULL, costo_unit INTEGER NOT NULL, total INTEGER NOT NULL, adicional INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (compra_id, n));
CREATE TABLE pagos_proveedor (id TEXT PRIMARY KEY, compra_id TEXT NOT NULL REFERENCES compras(id), monto INTEGER NOT NULL CHECK (monto > 0), medio TEXT NOT NULL CHECK (medio IN ('caja','banco')), usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL);
CREATE INDEX pagos_de ON pagos_proveedor(compra_id);

-- Lo financiero y el historial no se editan ni se borran: se corrigen con movimientos inversos.
CREATE TRIGGER ventas_u BEFORE UPDATE ON ventas BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER ventas_d BEFORE DELETE ON ventas BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER lineas_u BEFORE UPDATE ON venta_lineas BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER lineas_d BEFORE DELETE ON venta_lineas BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER pagos_u BEFORE UPDATE ON pagos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER pagos_d BEFORE DELETE ON pagos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER anulaciones_u BEFORE UPDATE ON anulaciones BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER anulaciones_d BEFORE DELETE ON anulaciones BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER caja_u BEFORE UPDATE ON movimientos_caja BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER caja_d BEFORE DELETE ON movimientos_caja BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER stock_u BEFORE UPDATE ON movimientos_stock BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER stock_d BEFORE DELETE ON movimientos_stock BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER auditoria_u BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER auditoria_d BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER turnos_u BEFORE UPDATE ON turnos WHEN OLD.cerrado_en IS NOT NULL BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER turnos_d BEFORE DELETE ON turnos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;

-- clase (merma, consumo o conteo): precisa por qué cambió el stock y a qué costo.
CREATE INDEX stock_clase ON movimientos_stock(negocio_id, clase, creado_en) WHERE clase IS NOT NULL;
CREATE INDEX lineas_producto ON venta_lineas(producto_id);
CREATE INDEX compra_lineas_producto ON compra_lineas(producto_id);

-- Cómo llama cada proveedor a cada producto: se aprende al registrar compras.
CREATE TABLE equivalencias (proveedor_id TEXT NOT NULL REFERENCES proveedores(id), texto TEXT NOT NULL, producto_id TEXT NOT NULL REFERENCES productos(id), por_caja INTEGER NOT NULL, PRIMARY KEY (proveedor_id, texto));
CREATE TABLE vinculos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL, usuario_id TEXT NOT NULL REFERENCES usuarios(id), codigo TEXT NOT NULL UNIQUE, codigo_vence INTEGER NOT NULL, llave TEXT UNIQUE, vence_en INTEGER NOT NULL);

CREATE TABLE gastos_fijos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), nombre TEXT NOT NULL, categoria TEXT NOT NULL, monto INTEGER NOT NULL CHECK (monto > 0), dia INTEGER NOT NULL CHECK (dia BETWEEN 1 AND 31), activo INTEGER NOT NULL DEFAULT 1);
-- tipo: gasto del negocio o retiro personal de los dueños. medio: caja del turno, plata guardada o banco.
CREATE TABLE gastos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL REFERENCES negocios(id), tipo TEXT NOT NULL CHECK (tipo IN ('gasto','duena')), categoria TEXT NOT NULL, detalle TEXT NOT NULL, monto INTEGER NOT NULL CHECK (monto > 0), iva INTEGER NOT NULL DEFAULT 0, medio TEXT NOT NULL CHECK (medio IN ('caja','guardado','banco')), fijo_id TEXT REFERENCES gastos_fijos(id), fecha TEXT NOT NULL, usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL, anulado_en INTEGER);
CREATE INDEX gastos_fecha ON gastos(negocio_id, fecha);
-- Plata que pasa de la caja a guardada (caja) o de guardada al banco (banco).
CREATE TABLE traspasos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL, a TEXT NOT NULL CHECK (a IN ('guardado','banco')), monto INTEGER NOT NULL CHECK (monto > 0), usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL);
CREATE TABLE saldos_cuenta (id INTEGER PRIMARY KEY, negocio_id TEXT NOT NULL, cuenta TEXT NOT NULL CHECK (cuenta IN ('banco','mp')), monto INTEGER NOT NULL, usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL);
CREATE INDEX saldos_de ON saldos_cuenta(negocio_id, cuenta, id);
CREATE TABLE impuestos (negocio_id TEXT NOT NULL, mes TEXT NOT NULL, remanente INTEGER NOT NULL DEFAULT 0, declarado INTEGER, pagado INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (negocio_id, mes));

CREATE TABLE lotes (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL, producto_id TEXT NOT NULL REFERENCES productos(id), vence TEXT NOT NULL, cantidad INTEGER NOT NULL CHECK (cantidad > 0), listo INTEGER NOT NULL DEFAULT 0, creado_en INTEGER NOT NULL);
CREATE INDEX lotes_vence ON lotes(negocio_id, listo, vence);
CREATE TABLE pedidos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL, proveedor_id TEXT NOT NULL REFERENCES proveedores(id), lineas TEXT NOT NULL, usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL, recibido_en INTEGER);
CREATE TABLE sugerencias (negocio_id TEXT NOT NULL, clave TEXT NOT NULL, estado TEXT NOT NULL CHECK (estado IN ('hecha','despues','no_aplica')), hasta TEXT NOT NULL, usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL, PRIMARY KEY (negocio_id, clave));

CREATE TABLE clientes (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL, nombre TEXT NOT NULL, telefono TEXT, acepto_en INTEGER NOT NULL, activo INTEGER NOT NULL DEFAULT 1);
CREATE UNIQUE INDEX clientes_telefono ON clientes(negocio_id, telefono) WHERE telefono IS NOT NULL;
CREATE TABLE venta_cliente (venta_id TEXT PRIMARY KEY REFERENCES ventas(id), cliente_id TEXT NOT NULL REFERENCES clientes(id));
CREATE INDEX venta_cliente_de ON venta_cliente(cliente_id);
CREATE TABLE puntos (id INTEGER PRIMARY KEY, cliente_id TEXT NOT NULL REFERENCES clientes(id), tipo TEXT NOT NULL CHECK (tipo IN ('gana','canje','ajuste','reverso','vence')), puntos INTEGER NOT NULL, venta_id TEXT, motivo TEXT, usuario_id TEXT, creado_en INTEGER NOT NULL);
CREATE INDEX puntos_de ON puntos(cliente_id, id);
-- El mismo saldo no se puede usar dos veces, aunque lleguen dos canjes juntos.
CREATE TRIGGER puntos_saldo BEFORE INSERT ON puntos WHEN NEW.tipo = 'canje' AND (SELECT coalesce(sum(puntos), 0) FROM puntos WHERE cliente_id = NEW.cliente_id) + NEW.puntos < 0 BEGIN SELECT RAISE(ABORT, 'sin_puntos'); END;
CREATE TRIGGER puntos_u BEFORE UPDATE ON puntos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;

CREATE TABLE cuentas (negocio_id TEXT NOT NULL, codigo TEXT NOT NULL, nombre TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('activo','pasivo','patrimonio','ingreso','gasto')), PRIMARY KEY (negocio_id, codigo));
CREATE TABLE asientos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL, fecha TEXT NOT NULL, glosa TEXT NOT NULL, lineas TEXT NOT NULL, usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL);
CREATE INDEX asientos_fecha ON asientos(negocio_id, fecha);
CREATE TRIGGER asientos_u BEFORE UPDATE ON asientos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER asientos_d BEFORE DELETE ON asientos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TABLE meses_cerrados (negocio_id TEXT NOT NULL, mes TEXT NOT NULL, usuario_id TEXT NOT NULL, creado_en INTEGER NOT NULL, PRIMARY KEY (negocio_id, mes));

-- Anular solo una parte de una venta. La venta no se toca: cada devolución descuenta del turno en que se hace.
CREATE TABLE devoluciones (id TEXT PRIMARY KEY, venta_id TEXT NOT NULL REFERENCES ventas(id), turno_id TEXT NOT NULL REFERENCES turnos(id), motivo TEXT NOT NULL, total INTEGER NOT NULL, neto INTEGER NOT NULL, iva INTEGER NOT NULL, descuento INTEGER NOT NULL, redondeo INTEGER NOT NULL, usuario_id TEXT NOT NULL, creada_en INTEGER NOT NULL);
CREATE INDEX devoluciones_venta ON devoluciones(venta_id);
CREATE INDEX devoluciones_turno ON devoluciones(turno_id);
CREATE TABLE devolucion_lineas (devolucion_id TEXT NOT NULL REFERENCES devoluciones(id), venta_id TEXT NOT NULL, n INTEGER NOT NULL, cantidad INTEGER NOT NULL CHECK (cantidad > 0), total INTEGER NOT NULL, neto INTEGER NOT NULL, costo INTEGER NOT NULL, PRIMARY KEY (devolucion_id, n), FOREIGN KEY (venta_id, n) REFERENCES venta_lineas(venta_id, n));
CREATE INDEX devolucion_lineas_de ON devolucion_lineas(venta_id, n);
CREATE TABLE devolucion_pagos (devolucion_id TEXT NOT NULL REFERENCES devoluciones(id), venta_id TEXT NOT NULL, medio TEXT NOT NULL CHECK (medio IN ('efectivo','debito','credito','transferencia','fiado')), monto INTEGER NOT NULL CHECK (monto > 0), PRIMARY KEY (devolucion_id, medio));
CREATE INDEX devolucion_pagos_de ON devolucion_pagos(venta_id);

-- Dos personas a la vez no pueden devolver más de lo vendido ni mezclar devolución con anulación completa.
CREATE TRIGGER devolucion_tope BEFORE INSERT ON devolucion_lineas WHEN NEW.cantidad + (SELECT coalesce(sum(cantidad), 0) FROM devolucion_lineas WHERE venta_id = NEW.venta_id AND n = NEW.n) > (SELECT cantidad FROM venta_lineas WHERE venta_id = NEW.venta_id AND n = NEW.n) BEGIN SELECT RAISE(ABORT, 'ya_devuelto'); END;
CREATE TRIGGER devolucion_viva BEFORE INSERT ON devoluciones WHEN EXISTS (SELECT 1 FROM anulaciones WHERE venta_id = NEW.venta_id) BEGIN SELECT RAISE(ABORT, 'ya_devuelto'); END;
CREATE TRIGGER anulacion_entera BEFORE INSERT ON anulaciones WHEN EXISTS (SELECT 1 FROM devoluciones WHERE venta_id = NEW.venta_id) BEGIN SELECT RAISE(ABORT, 'ya_devuelto'); END;
CREATE TRIGGER devoluciones_u BEFORE UPDATE ON devoluciones BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER devoluciones_d BEFORE DELETE ON devoluciones BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER devolucion_lineas_u BEFORE UPDATE ON devolucion_lineas BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER devolucion_lineas_d BEFORE DELETE ON devolucion_lineas BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER devolucion_pagos_u BEFORE UPDATE ON devolucion_pagos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER devolucion_pagos_d BEFORE DELETE ON devolucion_pagos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;

-- Lo que queda de cada venta después de las devoluciones: de aquí leen los reportes y Mi plata.
CREATE VIEW ventas_v AS SELECT v.id, v.negocio_id, v.turno_id, v.usuario_id, v.necesita_boleta, v.creada_en,
  v.total - coalesce((SELECT sum(d.total) FROM devoluciones d WHERE d.venta_id = v.id), 0) AS total,
  v.neto - coalesce((SELECT sum(d.neto) FROM devoluciones d WHERE d.venta_id = v.id), 0) AS neto,
  v.iva - coalesce((SELECT sum(d.iva) FROM devoluciones d WHERE d.venta_id = v.id), 0) AS iva,
  v.descuento - coalesce((SELECT sum(d.descuento) FROM devoluciones d WHERE d.venta_id = v.id), 0) AS descuento,
  v.redondeo - coalesce((SELECT sum(d.redondeo) FROM devoluciones d WHERE d.venta_id = v.id), 0) AS redondeo
  FROM ventas v;
CREATE VIEW lineas_v AS SELECT l.venta_id, l.n, l.producto_id, l.nombre, l.por_kilo, l.precio,
  l.cantidad - coalesce((SELECT sum(d.cantidad) FROM devolucion_lineas d WHERE d.venta_id = l.venta_id AND d.n = l.n), 0) AS cantidad,
  l.total - coalesce((SELECT sum(d.total) FROM devolucion_lineas d WHERE d.venta_id = l.venta_id AND d.n = l.n), 0) AS total,
  l.neto - coalesce((SELECT sum(d.neto) FROM devolucion_lineas d WHERE d.venta_id = l.venta_id AND d.n = l.n), 0) AS neto,
  l.costo - coalesce((SELECT sum(d.costo) FROM devolucion_lineas d WHERE d.venta_id = l.venta_id AND d.n = l.n), 0) AS costo
  FROM venta_lineas l WHERE l.cantidad > coalesce((SELECT sum(d.cantidad) FROM devolucion_lineas d WHERE d.venta_id = l.venta_id AND d.n = l.n), 0);
CREATE VIEW pagos_v AS SELECT venta_id, medio, monto FROM pagos UNION ALL SELECT venta_id, medio, -monto FROM devolucion_pagos;

-- Fiado: lo que se vendió fiado menos lo abonado. Un abono en efectivo tiene el mismo id que su entrada de caja.
-- Un abono mal anotado se corrige con otro negativo que apunta al primero (anula); la llave impide hacerlo dos veces.
CREATE TABLE abonos (id TEXT PRIMARY KEY, negocio_id TEXT NOT NULL, cliente_id TEXT NOT NULL REFERENCES clientes(id), monto INTEGER NOT NULL CHECK (monto <> 0), medio TEXT NOT NULL CHECK (medio IN ('efectivo','transferencia')), anula TEXT UNIQUE REFERENCES abonos(id), usuario_id TEXT NOT NULL REFERENCES usuarios(id), creado_en INTEGER NOT NULL);
CREATE INDEX abonos_de ON abonos(cliente_id);
CREATE INDEX abonos_fecha ON abonos(negocio_id, creado_en);
CREATE INDEX pagos_fiado ON pagos(venta_id) WHERE medio = 'fiado';
CREATE TRIGGER abonos_u BEFORE UPDATE ON abonos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE TRIGGER abonos_d BEFORE DELETE ON abonos BEGIN SELECT RAISE(ABORT, 'inmutable'); END;
CREATE VIEW fiado_v AS SELECT c.cliente_id, p.monto FROM pagos_v p JOIN venta_cliente c ON c.venta_id = p.venta_id WHERE p.medio = 'fiado' AND NOT EXISTS (SELECT 1 FROM anulaciones a WHERE a.venta_id = p.venta_id)
  UNION ALL SELECT cliente_id, -monto FROM abonos;

-- PIN para cambiar de persona. Solo vale en un equipo donde esa persona ya entró con su contraseña.
CREATE TABLE equipos_usuario (equipo TEXT NOT NULL, usuario_id TEXT NOT NULL REFERENCES usuarios(id), fallos INTEGER NOT NULL DEFAULT 0, creado_en INTEGER NOT NULL, PRIMARY KEY (equipo, usuario_id));
CREATE INDEX equipos_de ON equipos_usuario(usuario_id);

-- Guía inicial por persona. desde: solo cuentan los pasos hechos después de esa hora (0 la primera vez).
CREATE TABLE guia (usuario_id TEXT PRIMARY KEY REFERENCES usuarios(id), activa INTEGER NOT NULL DEFAULT 1, pasos TEXT NOT NULL DEFAULT '[]', desde INTEGER NOT NULL DEFAULT 0);

-- Borrar en todos los módulos. Lo que mueve plata o stock se corrige con un movimiento inverso; nunca se pierde el rastro.
-- Un movimiento de caja borrado y el inverso que lo corrige. La llave impide borrarlo dos veces.
CREATE TABLE caja_reversos (movimiento_id TEXT PRIMARY KEY REFERENCES movimientos_caja(id), reverso_id TEXT NOT NULL UNIQUE REFERENCES movimientos_caja(id));
CREATE UNIQUE INDEX stock_reverso ON movimientos_stock(ref) WHERE substr(ref, 1, 6) = 'borra:';
