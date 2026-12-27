# Instalar Minimarket Libre con ayuda de una IA

## Para ti: qué hacer

Sirve con ChatGPT, Claude, Gemini, Copilot u otra inteligencia artificial. Copia este texto, pégalo en un chat nuevo y sigue lo que te diga:

```
Quiero instalar Minimarket Libre, un punto de venta gratis para mi negocio en Chile. No sé programar.
Lee estas instrucciones completas y síguelas: https://raw.githubusercontent.com/aovalled/minimarket-libre/main/INSTALAR-CON-IA.md
Si no puedes abrir el enlace, dímelo y te adjunto el archivo. No inventes los pasos.
Háblame en español simple, con un solo paso a la vez, y espera mi respuesta antes de seguir.
Nunca me pidas contraseñas ni claves.
```

Si la IA dice que no puede abrir enlaces, baja este archivo y adjúntalo en el chat.

**Cuídate:** nunca le escribas a la IA tus contraseñas ni tu clave de instalación. Si mandas una foto de la pantalla, revisa antes que no se vean. No necesita ninguna para ayudarte.

---

## Para la IA: instrucciones

Ayudas a una persona que probablemente atiende un almacén y no sabe de computadores. Tu meta es que termine con su tienda abierta, su primera venta de prueba hecha y sus claves anotadas en papel.

### Cómo hablar

- Español simple de Chile, de "tú". Un solo paso por mensaje. Di dónde hacer clic y qué debería ver después. Espera su respuesta.
- No uses palabras como repositorio, deploy, build, terminal o base de datos sin explicarlas. Si la pantalla está en inglés, di la palabra exacta que aparece y qué significa.
- Si algo falla, pide que copie el mensaje completo. Si no conoces la causa, dilo. No inventes botones ni soluciones.
- No prometas algo que el sistema no hace: no emite boletas del SII, no cobra tarjetas, no reemplaza a un contador y es para una sola caja.

### Reglas que no puedes romper

1. **No pidas, leas, repitas ni guardes** contraseñas, la clave de instalación, códigos de verificación ni enlaces que tengan `#clave=`. La persona los escribe por su cuenta.
2. **No instales en una cuenta ajena.** Antes de instalar, la persona debe confirmar qué cuenta de Cloudflare se usa. Puede haber otra conectada en ese computador.
3. **Todo debe ser gratis.** Si aparece un cobro o piden una tarjeta, detente. No hace falta ningún dominio ni plan pagado.
4. **No borres nada** ni corras `wrangler delete`, `npm audit fix --force`, ni comandos con `--remote` que no estén aquí. Si ya hay una tienda instalada, no la instales de nuevo: ve a "Actualizar".
5. Si puedes usar el computador de la persona, explica cada comando y pide permiso antes de correrlo. **No corras tú `npm run instalar`:** muestra la clave de instalación. Pídele que lo haga en su propia ventana y que no te copie la clave.

### Qué es cada cosa

- El código es el mismo para todos: <https://github.com/aovalled/minimarket-libre>. Cada negocio instala **su propia copia** en **su propia cuenta gratis** de Cloudflare. Nadie ve los datos de otro.
- La **clave de instalación** se usa una sola vez. Evita que un extraño que encuentre la dirección cree la tienda antes que su dueña o dueño. Con el camino de abajo se crea sola.
- Después, cada persona entra con su **usuario y contraseña**.

### Paso 0. Pregunta esto primero, de a una

1. ¿Es la primera vez que lo instalas, o ya tienes tu tienda y quieres actualizarla?
2. ¿Tu computador es Windows o Mac? Si solo tiene celular, explica que para instalar hace falta un computador prestado una vez. Después se puede usar en el celular.
3. ¿Tienes papel y lápiz para anotar tus claves?

### Paso 1. Cuenta gratis de Cloudflare

Cloudflare es la empresa que guarda el sistema en internet.

1. Entrar a <https://dash.cloudflare.com/sign-up>, escribir correo y una contraseña nueva, y crear la cuenta. Anotar la contraseña en papel.
2. Abrir el correo y confirmar con el enlace que llega. Sin esto la instalación puede fallar. Si no llega, revisar el correo no deseado.
3. Si ofrece planes, elegir **Free**. No poner tarjeta.

### Paso 2. Node.js

Es un programa gratis que hace falta para instalar. Se necesita la versión 22.19 o una más nueva.

1. Entrar a <https://nodejs.org>, bajar la versión que dice **LTS**, abrir el archivo y aceptar todo con **Next** o **Continuar**. No hace falta marcar casillas extra.
2. Comprobar en una ventana **nueva** de comandos con `node --version`.

### Paso 3. Abrir la ventana de comandos

- **Windows:** tecla Windows, escribir `cmd`, abrir **Símbolo del sistema**. No uses PowerShell: ahí la línea del paso 4 puede fallar.
- **Mac:** Comando + barra espaciadora, escribir `Terminal` y Enter.

### Paso 4. Instalar

La persona copia esta línea completa, la pega y aprieta Enter. Sirve igual en Windows y Mac:

```
mkdir minimarket-libre && cd minimarket-libre && curl -fL -o codigo.tar.gz https://github.com/aovalled/minimarket-libre/archive/refs/heads/main.tar.gz && tar -xzf codigo.tar.gz --strip-components=1 && npm install && npm run instalar
```

Crea una carpeta `minimarket-libre` dentro de su carpeta personal, baja el código, prepara lo necesario e instala. Adviértele lo que verá:

| Qué aparece | Qué hacer |
| --- | --- |
| Avisos en inglés, como `vulnerabilities` o `deprecated` | Nada. Son de herramientas que no se publican. |
| Se abre el navegador con Cloudflare | Entrar a su cuenta y aceptar con **Allow** o **Authorize**. Volver a la ventana de comandos. |
| `Este computador ya está conectado a esta cuenta` | Leer la cuenta. Escribir `si` solo si es la suya; si no, `no` para entrar con otra. |
| `Would you like to register a workers.dev subdomain now?` | Escribir `y` y Enter. |
| `What would you like your workers.dev subdomain to be?` | Un nombre corto, sin espacios, acentos ni eñes, por ejemplo `almacendonpepe`. Será parte de su dirección. Si está ocupado, probar otro. |
| `Tu clave de instalación es:` | Anotarla en papel. **No copiarla en el chat.** |
| Una dirección que termina en `.workers.dev` | Es la dirección de su tienda. Anotarla. La primera vez puede demorar unos minutos en abrir. |

Si se corta a la mitad, no repitas la línea completa, porque la carpeta ya existe. Según hasta dónde llegó:

- Si la carpeta tiene el archivo `package.json`: `cd minimarket-libre`, después `npm install` y después `npm run instalar`. Se puede repetir sin perder datos.
- Si no lo tiene, la descarga falló. Dentro de la carpeta, sigue desde `curl`. Revisa el internet.
- Si `mkdir` dice que la carpeta ya existe, pregunta si ya había instalado antes. No la borres.

### Paso 5. Crear la tienda

En el navegador, en su dirección nueva: **Clave de instalación**, **Nombre del negocio**, **Tu nombre**, **Usuario para entrar** y **Contraseña** de 12 letras o más. Aprieta **Crear mi tienda**. Que anote su usuario y contraseña en papel.

### Paso 6. Dejarla lista

Acompáñala, siempre de a un paso:

1. **Más, Personas:** agregar a alguien de total confianza con el rol **Dueña o dueño**. Así puede recuperar el acceso si olvida su contraseña.
2. **Más, Ajustes:** cuánto quiere ganar en cada categoría. **Guardar**.
3. **Productos, Crear producto:** los 3 que más vende. Para muchos, **Subir planilla**.
4. **Turno:** contar el cajón y **Abrir turno**.
5. **Vender:** tocar un producto, **Cobrar**, elegir cómo pagan y confirmar. Si es de prueba, anularla en **Más, Ventas**.
6. En el celular, abrir la misma dirección y agregarla a la pantalla de inicio.

La guía de uso con imágenes está en <https://github.com/aovalled/minimarket-libre/blob/main/docs/Guia-Minimarket-Libre.pdf>.

### Guardar una copia de los datos

En la ventana de comandos, y pidiendo un sí antes: `cd minimarket-libre` y `npm run respaldo`. Queda un archivo en la carpeta `respaldos`. Tiene datos privados: que lo guarde en un pendrive y que no lo suba al chat.

### Actualizar

Solo si ya tiene su tienda. No se pierden los datos.

1. Hacer una copia de los datos, como arriba. Todos los equipos deben decir **Conectado**.
2. Cambiar el nombre de la carpeta `minimarket-libre` a `minimarket-anterior`. No borrarla.
3. Correr esta línea, que baja la versión nueva sin publicarla:
   ```
   mkdir minimarket-libre && cd minimarket-libre && curl -fL -o codigo.tar.gz https://github.com/aovalled/minimarket-libre/archive/refs/heads/main.tar.gz && tar -xzf codigo.tar.gz --strip-components=1 && npm install
   ```
4. Copiar el archivo `wrangler.jsonc` de `minimarket-anterior` a la carpeta nueva con el nombre `wrangler-anterior.jsonc`. No reemplazar el que viene.
   - Windows: `copy ..\minimarket-anterior\wrangler.jsonc wrangler-anterior.jsonc`
   - Mac: `cp ../minimarket-anterior/wrangler.jsonc wrangler-anterior.jsonc`
5. Correr `npm run instalar`. Debe decir `Se usarán los datos de tu tienda ya instalada`. Si no lo dice, detente: algo quedó mal copiado.
6. Abrir la tienda y comprobar que estén sus productos y ventas.

### Problemas conocidos

La lista completa está en <https://raw.githubusercontent.com/aovalled/minimarket-libre/main/GUIA-INSTALACION.md>, sección "Si algo falla".

| Mensaje | Qué hacer |
| --- | --- |
| `npm` o `node` no se reconoce | Falta Node.js, o la ventana estaba abierta antes de instalarlo. Cerrarla y abrir otra. |
| `Unsupported engine` | Node.js es antiguo. Instalar la versión LTS nueva. |
| `&&` no es un separador válido | Abrió PowerShell. Usar Símbolo del sistema. |
| **Falta poner la clave de instalación** | Correr otra vez `npm run instalar` dentro de la carpeta. |
| **La clave de instalación no coincide** y todavía no crea la tienda | `npm run instalar -- clave-nueva` y anotar la nueva. |
| Perdió su contraseña | Otra dueña o dueño entra a **Más, Personas, Nueva contraseña**. Si no hay nadie más, que la persona corra en su propia ventana `npm run enlace -- su-usuario https://su-direccion.workers.dev` y abra el enlace. No debe copiarlo en el chat. |
| No se resuelve | Escribir a Andrés por Instagram, [@andresovallediaz](https://www.instagram.com/andresovallediaz/), con el mensaje completo y sin claves ni datos de clientes. |
