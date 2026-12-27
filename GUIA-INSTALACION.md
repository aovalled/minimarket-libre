# Guía de instalación

¿Prefieres que te acompañe una inteligencia artificial? Usa **[Instalar con IA](INSTALAR-CON-IA.md)**. ¿Quieres verlo con imágenes? Baja la **[guía en PDF](docs/Guia-Minimarket-Libre.pdf)**.

Para personas que no saben programar. Vas a crear dos cuentas gratis, apretar un botón y escribir los datos de tu tienda. Hazlo en un computador, con calma. Después podrás usar el sistema en la tablet y el celular. Está hecho para **una sola caja**: vende desde un equipo a la vez.

**Necesitas:** un computador con internet, un correo que puedas abrir y un papel para anotar tres claves.

Hay dos caminos. Usa el **camino A**. Si no te funciona, usa el **camino B**.

---

## Camino A: con el botón

### 1. Crea tu cuenta de Cloudflare
Es la empresa que guarda tu sistema y lo muestra en internet.

1. Entra a <https://dash.cloudflare.com/sign-up>.
2. Escribe tu correo y una contraseña. Anótala: es la **clave 1**.
3. Abre tu correo y confirma con el enlace que te mandan. Sin esto, la instalación falla.
4. Si te ofrece planes, elige **Free**. No necesitas comprar un dominio. Este sistema solo usa cosas gratis: si te pide una tarjeta, no la pongas, revisa que estés en el plan Free o pide ayuda.

### 2. Crea tu cuenta de GitHub
Ahí queda la copia del programa.

1. Entra a <https://github.com/signup>.
2. Crea tu cuenta gratis y confirma tu correo.

### 3. Aprieta el botón
1. Vuelve a la página del proyecto y aprieta **Deploy to Cloudflare**.
2. Entra a tu cuenta de Cloudflare si te lo pide.
3. Conecta tu cuenta de GitHub y acepta los permisos.
4. Aparece un formulario en inglés. Puedes dejar los nombres como vienen. Si hay una casilla para que el repositorio sea privado, déjala marcada.
5. En **CLAVE_INSTALACION** inventa una clave de **12 letras o más**, por ejemplo cuatro palabras que no tengan relación. No uses este ejemplo ni una clave que uses en otra parte. Anótala: es la **clave 2**.
6. Aprieta **Deploy** (o "Create and deploy") y espera unos minutos.

La clave de instalación evita que un extraño encuentre tu página y cree la tienda antes que tú.

### 4. Abre tu tienda
1. Al terminar, busca una dirección parecida a `https://minimarket-libre.tu-nombre.workers.dev` y ábrela. Si no la ves, está en Cloudflare, en **Workers & Pages**, dentro de tu proyecto.
2. Sigue en [Crea tu tienda](#crea-tu-tienda).

---

## Camino B: con una línea para copiar

1. Crea tu cuenta de Cloudflare, igual que en el paso 1 del camino A. No necesitas GitHub.
2. Instala **Node.js** desde <https://nodejs.org>. Elige la versión que dice **LTS** y acepta todo.
3. Abre la ventana de comandos:
   - **Windows:** aprieta la tecla Windows, escribe `cmd` y abre **Símbolo del sistema**.
   - **Mac:** aprieta Comando y la barra espaciadora, escribe `Terminal` y aprieta Enter.
4. Copia esta línea completa, pégala ahí y aprieta Enter:
   ```
   mkdir minimarket-libre && cd minimarket-libre && curl -fL -o codigo.tar.gz https://github.com/aovalled/minimarket-libre/archive/refs/heads/main.tar.gz && tar -xzf codigo.tar.gz --strip-components=1 && npm install && npm run instalar
   ```
   Crea la carpeta `minimarket-libre` en tu carpeta personal, baja el programa y lo instala. Puede mostrar avisos en inglés, como "vulnerabilities". Son de herramientas de prueba que no se publican. No corras `npm audit fix --force`. Si se corta después de bajar, sigue con `cd minimarket-libre`, `npm install` y `npm run instalar`.
5. Responde lo que pregunte:
   - Si el computador ya está conectado a una cuenta de Cloudflare, te dice cuál. Escribe `si` solo si es la tuya.
   - Se abre el navegador. Entra a tu cuenta y aprieta **Allow** o **Authorize**.
   - Si pregunta por un **workers.dev subdomain**, escribe `y`, aprieta Enter y elige un nombre corto. Será parte de tu dirección.
   - Al final muestra tu **clave de instalación**. Anótala.
6. Abre la dirección que termina en `.workers.dev`, que aparece en la misma pantalla. La primera vez puede demorar unos minutos en responder.

---

## Crea tu tienda

![Pantalla de instalación](docs/imagenes/instalar.png)

Llena los datos de la pantalla:

- **Clave de instalación:** la que anotaste. Se usa solo esta vez.
- **Nombre del negocio:** aparece en el menú. Puedes cambiarlo después en Más, Ajustes.
- **Tu nombre** y un **usuario para entrar**, corto y sin acentos, por ejemplo `rosa`.
- **Contraseña:** 12 letras o más. Una frase de varias palabras funciona bien. Anótala: es la **clave 3**.

Aprieta **Crear mi tienda**. Te saluda un mensaje de quien hizo el sistema y ya estás adentro como dueña o dueño.

> **Haz esto ahora:** en **Más, Personas** agrega a otra persona de tu total confianza con el rol **Dueña o dueño**. Si algún día olvidas tu contraseña, ella te hace un enlace para crear otra. Sin eso, recuperar la cuenta es más difícil.

## Tu primera venta

La pantalla de Inicio te guía. En resumen:

1. **Ajustes:** revisa a qué hora termina cada turno y cuánto quieres ganar en cada categoría. Aprieta Guardar.
2. **Productos, Crear producto:** nombre, categoría, con qué lo compraste, cuánto te costó, a cuánto lo vendes y cuántos hay. Parte por los 20 que más vendes. Si ya tienes una lista en Excel, usa **Subir planilla**: baja la planilla de ejemplo, llénala, guárdala como CSV y súbela. Pon la columna del código como texto, para que Excel no la cambie.
3. **Turno:** cuenta los billetes y monedas del cajón y aprieta **Abrir turno 1**.
4. **Vender:** toca el producto o escanéalo, aprieta **Cobrar**, elige cómo te pagan y confirma.
5. **Boleta:** hazla como siempre, fuera de este sistema, y marca **Boleta hecha**.
6. **Al terminar:** en Turno aprieta **Cerrar turno 1** y cuenta la plata. Te dice si cuadra.

**Para practicar** conviene hacer una venta de prueba y anularla después en Más, Ventas. Lo que se anula queda en el historial: las ventas nunca se borran del todo.

**En la tablet o el celular:** abre la misma dirección, entra con tu usuario y usa la opción del navegador **Agregar a pantalla de inicio**.

**Para fiar:** al cobrar elige **Fiado** y a la persona. Los abonos se anotan en **Más, Clientes y fiado**.

**Bebidas y alcoholes:** al ingresar la compra, elige el impuesto adicional que sale en la factura. Con el XML del SII se llena solo. Así el costo queda bien.

---

## Respaldos

Necesitas la carpeta del camino B con `npm install` ya hecho. Si instalaste con el botón, descarga el ZIP de **tu** repositorio en GitHub, instala Node.js, descomprímelo, abre la ventana de comandos en esa carpeta y corre `npm install` y `npx wrangler login`.

**Guardar una copia** (hazlo una vez por semana, con la tienda cerrada):
```
npm run respaldo
```
Queda un archivo en la carpeta `respaldos`. Tiene los datos de tu negocio y tus clientes: guárdalo en un pendrive o en tu nube privada, nunca en una página pública. **Las fotos no van en la copia.**

**Volver atrás hasta 7 días.** Cloudflare guarda solo los últimos 7 días en el plan gratis. Sirve si hoy algo quedó mal. Se pierde todo lo hecho después de esa hora:
```
npx wrangler d1 time-travel restore DB --timestamp="2026-12-26T09:00:00-03:00"
```
Cambia la fecha y la hora. El final `-03:00` es la hora de verano de Chile; en invierno es `-04:00`.

**Recuperar desde un archivo.** La copia se carga en una base nueva, para no dañar la actual. Pide ayuda si no te sientes seguro:
1. Crea la base: `npx wrangler d1 create tienda-recuperada`. Si pregunta si quieres agregarla al archivo, responde `n`.
2. Carga la copia, con el nombre de tu archivo: `npx wrangler d1 execute tienda-recuperada --remote --file respaldos/tienda-FECHA.sql`
3. Abre `wrangler.jsonc` con el Bloc de notas. En la línea `d1_databases` cambia el `database_name` por `tienda-recuperada` y borra la parte `"database_id": "..."` si existe.
4. Corre `npm run instalar`.

## Actualizar

Haz primero un respaldo. Todos los equipos deben decir **Conectado**, sin ventas por subir.

1. Descarga el ZIP nuevo del proyecto y descomprímelo en una carpeta nueva.
2. Copia tu archivo `wrangler.jsonc` anterior dentro de la carpeta nueva, pero **cámbiale el nombre** a `wrangler-anterior.jsonc`. No reemplaces el que viene. De ahí se sacan los datos de tu instalación. Si instalaste con el botón, está en tu repositorio de GitHub.
3. En la terminal, dentro de la carpeta nueva, corre `npm install` y después `npm run instalar`.

Tus datos y claves se conservan. Si instalaste con el botón, desde ahora actualiza siempre así: un cambio hecho en tu repositorio de GitHub vuelve a publicar la versión que está allá.

---

## Si algo falla

| Qué ves | Qué hacer |
| --- | --- |
| La pantalla dice **Falta poner la clave de instalación** | En Cloudflare: **Workers & Pages**, tu proyecto, **Settings**, **Variables and Secrets**, **Add**. Tipo **Secret**, nombre `CLAVE_INSTALACION`, y una clave de 12 letras o más. Guarda y vuelve a cargar la página. |
| **La clave de instalación no coincide** | Revisa mayúsculas y guiones. Si la perdiste, cámbiala en el mismo lugar o corre `npm run instalar -- clave-nueva`. |
| **Demasiados intentos** | Espera los minutos que dice y prueba de nuevo. |
| **Esta tienda ya tiene dueña o dueño** y no fuiste tú | Alguien usó tu clave. No escribas datos. Borra el proyecto y la base de datos en Cloudflare y parte de nuevo con otra clave. |
| **Algo falló de nuestro lado** al abrir por primera vez | Las tablas no alcanzaron a crearse. En Cloudflare, en tu proyecto, mira **Deployments** y aprieta **Retry**. En el camino B, corre otra vez `npm run instalar`. |
| El botón termina con error | Confirma el correo de Cloudflare y prueba de nuevo. Si sigue, usa el camino B. |
| `npm` no se reconoce | Falta Node.js, o la terminal estaba abierta antes de instalarlo. Ciérrala y abre otra. |
| Habla de **subdomain** | Entra en Cloudflare a **Workers & Pages** una vez, acepta el nombre que propone y corre de nuevo. |
| **Error 1102** al entrar | Es el límite de cálculo del plan gratis. Espera un minuto y prueba. Si se repite, escríbeme. |
| **Error 1027**, o deja de responder y antes funcionaba | Se llegó al límite diario gratis. Vuelve solo entre las 20:00 y las 21:00. Puedes seguir vendiendo en el equipo donde ya estaba abierto. |
| Olvidé mi contraseña | Otra dueña o dueño entra a **Más, Personas** y aprieta **Nueva contraseña**. Si no hay nadie más, con la carpeta del camino B: `npm run enlace -- tu-usuario https://tu-direccion.workers.dev` |

¿Sigue sin funcionar? Escríbeme por Instagram a [**@andresovallediaz**](https://www.instagram.com/andresovallediaz/) y copia el mensaje completo. **Nunca mandes contraseñas, respaldos, el enlace para crear contraseña ni fotos con datos de clientes.**

## Seguridad en cuatro reglas

1. Cada persona entra con su propio usuario. No compartas el tuyo.
2. Protege tus cuentas de Cloudflare y GitHub: quien entra ahí puede ver y borrar todo. Activa la verificación en dos pasos.
3. Si alguien deja de trabajar contigo, quítale el acceso en **Más, Personas** el mismo día.
4. No publiques la dirección de tu tienda. Ningún sistema en internet es imposible de atacar.

Este sistema no reemplaza a un contador ni emite boletas del SII.
