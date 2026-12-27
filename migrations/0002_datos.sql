-- Con qué parte una tienda nueva: categorías y cuentas contables. Sin productos, personas ni ventas.
-- El nombre real del negocio lo escribe la persona en la pantalla de instalación.
INSERT INTO negocios VALUES ('tienda', 'Minimarket Libre');
-- Se pueden renombrar en Ajustes. "Otros" (la 10) no se borra: recibe los productos de las categorías borradas.
INSERT INTO categorias (id, negocio_id, nombre, margen, dibujo, orden) VALUES
  ('00000000-0000-4000-8000-000000000001', 'tienda', 'Pan', 30, 'pan', 1),
  ('00000000-0000-4000-8000-000000000002', 'tienda', 'Abarrotes', 30, 'arroz', 2),
  ('00000000-0000-4000-8000-000000000003', 'tienda', 'Bebidas', 30, 'bebida', 3),
  ('00000000-0000-4000-8000-000000000004', 'tienda', 'Lácteos', 30, 'leche', 4),
  ('00000000-0000-4000-8000-000000000005', 'tienda', 'Huevos', 30, 'huevos', 5),
  ('00000000-0000-4000-8000-000000000006', 'tienda', 'Verduras', 30, 'tomate', 6),
  ('00000000-0000-4000-8000-000000000007', 'tienda', 'Helados', 30, 'helado', 7),
  ('00000000-0000-4000-8000-000000000008', 'tienda', 'Hielo', 30, 'hielo', 8),
  ('00000000-0000-4000-8000-000000000009', 'tienda', 'Carbón', 30, 'carbon', 9),
  ('00000000-0000-4000-8000-000000000010', 'tienda', 'Otros', 30, 'caja', 99),
  ('00000000-0000-4000-8000-000000000011', 'tienda', 'Dulces y snacks', 30, 'galleta', 11),
  ('00000000-0000-4000-8000-000000000012', 'tienda', 'Fiambres y carnes', 30, 'jamon', 12),
  ('00000000-0000-4000-8000-000000000013', 'tienda', 'Aseo', 30, 'detergente', 13),
  ('00000000-0000-4000-8000-000000000014', 'tienda', 'Mascotas', 30, 'mascota', 14),
  ('00000000-0000-4000-8000-000000000015', 'tienda', 'Cervezas y licores', 30, 'cerveza', 15),
  ('00000000-0000-4000-8000-000000000016', 'tienda', 'Cigarros', 10, 'cigarros', 16),
  ('00000000-0000-4000-8000-000000000017', 'tienda', 'Congelados', 30, 'congelado', 17);
INSERT INTO cuentas (negocio_id, codigo, nombre, tipo) VALUES
  ('tienda','1101','Caja','activo'), ('tienda','1102','Efectivo guardado','activo'), ('tienda','1103','Banco','activo'), ('tienda','1104','Tarjetas por recibir','activo'), ('tienda','1107','Fiado por cobrar','activo'), ('tienda','1105','Mercadería','activo'), ('tienda','1106','IVA crédito fiscal','activo'),
  ('tienda','2101','Proveedores','pasivo'), ('tienda','2102','IVA débito fiscal','pasivo'), ('tienda','2103','Impuestos por pagar','pasivo'), ('tienda','3101','Capital','patrimonio'), ('tienda','3102','Retiros personales','patrimonio'),
  ('tienda','4101','Ventas','ingreso'), ('tienda','4102','Otros ingresos','ingreso'), ('tienda','5101','Costo de ventas','gasto'), ('tienda','5102','Mermas y consumo','gasto'), ('tienda','5201','Gastos generales','gasto'), ('tienda','5202','Remuneraciones','gasto'), ('tienda','5203','Comisiones','gasto'), ('tienda','5301','Diferencias de caja y redondeo','gasto'), ('tienda','5302','Depreciación','gasto');
