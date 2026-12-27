# Instrucciones para una IA

Vas a ayudar a instalar o cambiar **Minimarket Libre**, un punto de venta para minimarkets de Chile. La persona casi nunca sabe programar: háblale en español simple, un paso a la vez, y espera su respuesta. Para instalar o actualizar una tienda, sigue `INSTALAR-CON-IA.md`.

## Arquitectura

Un solo Worker de Cloudflare entrega la página y la API. Un solo `package.json` y un solo `wrangler.jsonc`, en la raíz, para que funcione el botón "Deploy to Cloudflare".

| Dónde | Qué hay |
| --- | --- |
| `apps/api/src` | API con Hono en `/api/v1`. `worker.ts` es la entrada; `index.ts` las rutas; `acceso.ts` instalación, contraseñas, sesiones y PIN; `caja.ts` turnos y ventas; `clientes.ts` clientes, fiado y puntos; `borrar.ts` todo lo que se deshace |
| `apps/web/src` | Página en React, sin librería de componentes. `tienda.ts` guarda estado y la cola sin internet (IndexedDB); `Pendientes.tsx` lo que no pudo subir; `planilla.ts` lee el CSV de productos |
| `packages/domain` (`#domain`) | Cálculos puros: IVA, márgenes, redondeo, permisos por rol, fechas de Chile |
| `packages/contracts` (`#contracts`) | Validación de cada pedido con Zod |
| `migrations` | Tablas de D1 y datos con que parte una tienda |
| `docs/guia.html` | La guía en PDF. Si la cambias, ábrela en Chrome, imprime como PDF y reemplaza `docs/Guia-Minimarket-Libre.pdf` |
| `scripts` | Lo que corre `npm run ...` |

Servicios: **D1** (`DB`), **KV** (`FOTOS`, fotos de productos y facturas), **Durable Objects** `Canal` (el celular como lector) y `Claves` (cálculo de contraseñas). Nada de R2 ni dominios propios: debe seguir siendo gratis y sin tarjeta.

## Comandos

```
npm install
npm run dev        # http://localhost:8790, base local; clave de instalación: solo-para-probar
npm run ejemplo    # llena la base local con una tienda inventada y muestra enlaces para entrar
npm test           # todas las pruebas
npm run typecheck
npm run build
npm run instalar   # publica en la cuenta de Cloudflare de la persona
npm run respaldo   # copia de los datos reales en respaldos/
npm run enlace -- <usuario> <https://dirección>   # contraseña nueva
```

`PUERTO=9000 npm run dev` cambia el puerto. `npm run dev` muestra también una dirección https en la red local para usar el celular como lector.

## Reglas del código

- **Plata en pesos enteros.** Costos en milésimas de peso, peso en gramos, fechas en milisegundos UTC. Nunca decimales para plata. El día se calcula con `diaCL()`.
- **Lo financiero no se edita ni se borra.** Ventas, líneas, pagos, anulaciones, devoluciones, caja, stock, asientos y auditoría tienen triggers que lo impiden. Se corrige con un movimiento inverso, como en `borrar.ts`. No quites esos triggers.
- **El stock solo cambia insertando en `movimientos_stock`.** Un trigger actualiza `productos.stock`.
- **Los permisos se revisan en el servidor** con `exige(...)`. Esconder un botón no basta.
- Las ventas llegan con un `id` creado en el equipo y pueden repetirse: la API debe responder lo mismo sin duplicar.
- Toda consulta filtra por `negocio_id`. Usa `.bind()`, nunca juntes texto en el SQL.
- Cambio de tablas: archivo nuevo `migrations/0003_....sql`. **No edites las migraciones ya publicadas**: las tiendas instaladas no las vuelven a correr. Solo agrega; no borres columnas con datos.
- Durable Object nuevo: agrega otro `tag` en `migrations` de `wrangler.jsonc`, sin cambiar los anteriores.
- Textos y comentarios en español simple. Reutiliza `apps/web/src/ui.tsx`. No agregues dependencias por pocas líneas.
- La política de seguridad (`apps/web/public/_headers`) no permite scripts ni estilos externos.
- Todo cambio de lógica lleva su prueba. Antes de publicar: `npm run typecheck && npm test && npm run build`, y mira la pantalla en 390 px y en computador.
- Está pensado para una sola caja. No prometas varias cajas a la vez.
- El fiado es un medio de pago (`fiado`) y necesita cliente. La deuda es la vista `fiado_v`; los abonos van en `abonos` y se corrigen con otro inverso.
- D1 permite unir hasta 5 `SELECT` con `UNION ALL` y 100 datos por consulta. Agrupa con `db.batch()` o `json_each`.

## Contraseñas y el límite de 10 ms

El plan gratis da 10 ms de CPU a cada pedido web. Revisar una contraseña con scrypt (N=2^14, r=8, p=5, recomendado por OWASP) usa más de 100 ms. Por eso el cálculo corre en el Durable Object `Claves`, que según la documentación de Cloudflare tiene 30 s. **No bajes los parámetros ni lo muevas al Worker.** Si cambian los parámetros, las contraseñas guardadas dejan de servir.

## Instalación y roles

- Sin personas en la base, la página muestra "Crea tu tienda". `POST /auth/instalar` exige el secreto `CLAVE_INSTALACION` (12 caracteres o más) y crea a la primera persona con una sola sentencia atómica. Desde entonces no sirve más.
- Roles: `duena` (todo), `administrador`, `cajero`, `contador`. No hay una cuenta oculta de soporte y no debe haberla.

## Cambiar el nombre del sistema

`SISTEMA` en `packages/domain/src/index.ts`, `apps/web/index.html`, `apps/web/public/manifest.webmanifest`, `name` en `package.json`, y los textos de estos documentos. El dibujo es `apps/web/public/logo.svg` más los dos `icono-*.png`. No cambies `name` ni `database_name` en el `wrangler.jsonc` de una tienda ya instalada: crearía otra vacía.

## Nunca

- Pedir, mostrar o guardar en un archivo la contraseña, la clave de instalación, un token o un enlace `#clave=`.
- Subir al repositorio `.dev.vars`, `respaldos/`, ni identificadores de una cuenta.
- Correr algo con `--remote`, `npm run instalar` o `wrangler delete` sin explicar qué hará y sin un sí de la persona. Antes de tocar datos reales, `npm run respaldo`.
- Borrar o reiniciar la base de una tienda en uso.
- Decir que el sistema emite boletas del SII o que reemplaza a un contador.
