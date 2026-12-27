<div align="center">

<img src="apps/web/public/icono-192.png" alt="Logo de Minimarket Libre" width="96">

# Minimarket Libre

**Punto de venta gratis para minimarkets y almacenes de barrio en Chile.**<br>
Ventas, caja, stock, fiado, compras y cuentas, en el computador, la tablet y el celular.

[Guía en PDF](docs/Guia-Minimarket-Libre.pdf) · [Instalar con una IA](INSTALAR-CON-IA.md) · [Instagram @andresovallediaz](https://www.instagram.com/andresovallediaz/)

<a href="https://nevermorecompany.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/imagenes/nevermore-oscuro.svg"><img src="docs/imagenes/nevermore-claro.svg" alt="Nevermore Company" width="300"></picture></a>

</div>

Está hecho para quien no puede pagar un programa, por **Andrés Ovalle Diaz** y su empresa, [Nevermore Company](https://nevermorecompany.com). Es un producto de Nevermore Studios.

**Este sistema es un regalo. Si lo compartes, por favor no lo vendas.**

Cada tienda instala su propia copia en su propia cuenta gratis de Cloudflare. Nadie más ve tus datos, tampoco quienes hicieron el sistema.

![Pantalla para vender](docs/imagenes/vender.png)

| Cómo va el día | Reportes | En el celular |
| --- | --- | --- |
| ![Inicio](docs/imagenes/inicio.png) | ![Reportes](docs/imagenes/reportes.png) | ![Celular](docs/imagenes/celular.png) |

Las imágenes usan una tienda y personas inventadas.

## Instalar

Este mismo proyecto sirve para todos: cada negocio instala **su propia copia**, con sus propios datos. No hace falta saber programar. Elige una forma:

**1. Con ayuda de una IA.** Copia esto en ChatGPT, Claude, Gemini u otra, y te acompaña paso a paso:

```
Quiero instalar Minimarket Libre, un punto de venta gratis para mi negocio en Chile. No sé programar.
Lee estas instrucciones completas y síguelas: https://raw.githubusercontent.com/aovalled/minimarket-libre/main/INSTALAR-CON-IA.md
Si no puedes abrir el enlace, dímelo y te adjunto el archivo. No inventes los pasos.
Háblame en español simple, con un solo paso a la vez, y espera mi respuesta antes de seguir.
Nunca me pidas contraseñas ni claves.
```

**2. Con la guía en PDF.** La **[guía con imágenes](docs/Guia-Minimarket-Libre.pdf)** explica todo desde cero: cómo instalarlo y cómo usarlo cada día.

**3. Con el botón.** Necesitas además una cuenta de GitHub. Está explicado en la [guía de instalación](GUIA-INSTALACION.md).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/aovalled/minimarket-libre)

## Qué hace

- **Vender** con lector de código de barras, con la cámara del celular o tocando el producto. Efectivo, débito, crédito, transferencia, fiado o mezcla, con vuelto y redondeo.
- **Seguir vendiendo sin internet.** Las ventas quedan en el equipo y suben solas cuando vuelve la conexión.
- **Fiado:** anotas quién se lleva algo fiado, cuánto debe y cada abono.
- **Turnos de caja:** cuentas la plata al abrir y al cerrar, y te dice si cuadra.
- **Productos y stock:** los creas uno a uno o subes una planilla de Excel. Precio propuesto según el margen, vencimientos, mermas y conteos.
- **Compras** con factura, boleta o sin documento, con el impuesto adicional de bebidas y alcoholes, y un informe del IVA que pierdes por comprar sin factura.
- **Para la casa:** anota lo que saca la familia para comer o usar.
- **Mi plata, reportes y contabilidad** para conversar con tu contador, con descargas para Excel.
- **Personas** con distintos permisos y PIN para cambiar rápido de cajero.

## Qué no hace

- **No emite boletas ni facturas del SII.** Solo te deja marcar qué ventas ya tienen boleta. Tienes que hacerlas como hoy: con tu máquina, el sitio del SII u otro sistema.
- **No cobra tarjetas.** Te muestra el monto y tú lo escribes en tu máquina.
- **No declara impuestos.** Los números son una ayuda para ordenarte.
- **Está hecho para una sola caja.** Puedes mirar los datos desde otros equipos, pero vende desde uno a la vez.
- No imprime etiquetas, no se conecta a balanzas ni maneja varias sucursales.

> **Importante.** Este sistema no reemplaza a un contador ni es asesoría tributaria o legal. Los cálculos de IVA, PPM y contabilidad son una referencia y pueden no servir para tu caso. Revísalos con un contador antes de declarar. Pregúntale también cómo tratar lo que sacas para la casa: normalmente paga IVA. Se entrega como está, sin garantía.

## Qué es gratis y hasta dónde

Usa el plan gratis de Cloudflare, con una dirección que termina en `.workers.dev`. No necesitas comprar un dominio. Los límites que publica Cloudflare (revisados en diciembre de 2026):

| Qué | Límite gratis |
| --- | --- |
| Pedidos a la página | 100.000 al día |
| Base de datos | 500 MB, 5 millones de filas leídas y 100.000 escritas al día |
| Fotos | 1 GB en total y 1.000 fotos nuevas al día |

Una tienda de barrio debería caber de sobra. Si algún día pasas un límite, Cloudflare no cobra en el plan gratis: esa parte deja de responder hasta el día siguiente (a las 20:00 o 21:00 de Chile). Las ventas quedan guardadas en el equipo mientras tanto. El sistema limita los intentos de contraseña y corta los pedidos demasiado grandes, pero alguien que conozca tu dirección podría gastar tu cupo del día a propósito. No la publiques: compártela solo con quienes trabajan contigo. Cloudflare puede cambiar estas condiciones: revisa su [página de precios](https://developers.cloudflare.com/workers/platform/pricing/).

## Tus datos

- Quedan en **tu** cuenta de Cloudflare. El sistema no manda información a quienes lo hicieron y no tiene publicidad ni estadísticas.
- Al crear un producto por su código de barras, el sistema consulta [Open Food Facts](https://world.openfoodfacts.org), una base pública. Solo envía el número del código.
- Si guardas nombres y teléfonos de clientes, eres responsable de cuidarlos. Pide permiso antes de anotarlos.
- Cloudflare guarda por unos días un registro técnico de los pedidos, dentro de tu cuenta, para revisar fallas.
- Haz respaldos. La [guía](GUIA-INSTALACION.md#respaldos) explica cómo.

## Actualizar

Descarga la versión nueva, copia adentro tu archivo `wrangler.jsonc` anterior con el nombre `wrangler-anterior.jsonc` y corre `npm install` y `npm run instalar`. Tus datos se conservan. Está paso a paso en la [guía](GUIA-INSTALACION.md#actualizar). Haz un respaldo antes.

## Comentarios y mejoras

Si algo no te funciona o se te ocurre una mejora, escríbeme por Instagram a [**@andresovallediaz**](https://www.instagram.com/andresovallediaz/). Te responderé apenas pueda. **Nunca mandes contraseñas, respaldos ni fotos con datos de clientes.**

## Licencia

[MIT](LICENSE): puedes usarlo, cambiarlo y compartirlo gratis. La licencia no te obliga, pero te lo pido como favor: no lo vendas, regálalo. El nombre y los logos de Nevermore Company y Nevermore Studios no son parte de la licencia: siguen siendo de sus dueños. La letra Inter Tight tiene su [propia licencia libre](apps/web/public/inter-tight-OFL.txt).
