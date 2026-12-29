# next-mockup

Aplicación web con **Next.js 16** (App Router) y Firebase Authentication, para una API de start-stack. Trae inicio y cierre de
sesión, registro, recuperación de contraseña, rutas protegidas, la página de inicio, el perfil y la gestión de usuarios, roles y
ajustes.

[English](README.en.md)

## Arrancar

Necesitas Node 24 y una API de start-stack con Firebase. En el `.env` de la API:

```bash
SESSION_COOKIE_ENABLED=true
CORS_ORIGINS=http://localhost:3001
```

En esta carpeta, rellena `FIREBASE_WEB_*` en `.env`, del mismo proyecto de Firebase que la API. Si no tienes `.env`, copia
`.env.example`. Después:

```bash
npm ci
npm run dev                    # http://localhost:3001
npm run verify                 # lint, formato, tipos, pruebas, compilación y pruebas de la web compilada
```

Con la configuración mal, el servidor termina al arrancar y dice qué variable es, sin mostrar su valor.

## Variables

Se leen en el servidor al arrancar, no al compilar. Ninguna lleva `NEXT_PUBLIC_`.

| Variable         | Qué es                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `API_URL`        | Dirección de la API. El navegador nunca la ve                                                             |
| `APP_ORIGIN`     | Dirección pública de esta web, sin barra final. Toda escritura exige este origen exacto                   |
| `CLIENT_IP_HOPS` | Proxies de confianza delante de esta web. `0`: no se envía la IP de nadie                                 |
| `PROXY_SECRET`   | El mismo que en la API. Obligatorio si `CLIENT_IP_HOPS` no es `0`. Va en `.env.local`                     |
| `FIREBASE_WEB_*` | Configuración web de Firebase. No es secreta: restringe la API key a tus dominios en la consola de Google |

> ⚠️ **`CLIENT_IP_HOPS` es el número exacto de proxies.** De menos, todas las personas comparten los límites de intentos. De
> más, cualquiera puede inventarse su IP y saltárselos.

## Docker

```bash
docker build -t web .
docker run --rm -p 3001:3001 --env-file .env --env-file .env.local -e API_URL=… web
```

- **Ningún `.env` entra en la imagen.** `.dockerignore` los deja fuera y, si aparece alguno, la compilación falla. Next.js copia
  `.env` en el resultado de la compilación, así que sin esto acabaría dentro.
- **La configuración se da al arrancar**, con variables de entorno: la misma imagen vale para cualquier entorno. Sin las
  obligatorias, el servidor termina y dice cuáles faltan.
- **La comprobación de salud** solo mira si este servidor responde, no si la API está disponible.

## Cómo funciona la sesión

1. El navegador inicia sesión en Firebase, solo en memoria, y manda el ID token a `POST /api/auth/session`.
2. Next.js lo cambia en la API por la cookie `__session` (`HttpOnly`), y el navegador olvida la sesión de Firebase.
3. Cada página protegida pregunta a la API quién es (`requireSession`), también al navegar entre páginas.

- **`/api` no es un proxy abierto.** Son las rutas de `src/server/api-routes.ts`, y ninguna más, hacia una dirección fija. En ellas lo único variable es el identificador. Las cabeceras se
  hacen desde cero: no se reenvían `Host`, `X-Forwarded-*` ni otras cookies.
- **Cuerpos:** solo los admite la ruta que lo declara, y se comprueban antes de llamar a la API: JSON sin comprimir, un tamaño
  máximo y los campos exactos de `src/server/api-bodies.ts`. Si tu API admite un campo más, añádelo también ahí.
- **CSRF:** toda escritura exige `Origin` igual a `APP_ORIGIN` y la cabecera `X-CSRF-Protection`. No se usan Server Actions.
- **Caché:** nada se guarda (`no-store`) en las páginas, la entrada ni `/api`. El lint impide `"use cache"`, `next/cache` y
  llamar a `fetch` fuera de `src/server/api.ts`.
- **Política de seguridad de contenido (CSP):** cada página lleva una con un nonce nuevo, hecha en `src/server/csp.ts`. El
  navegador solo ejecuta los scripts de la web y solo se conecta a ella y a `identitytoolkit.googleapis.com`, que es lo que usa el SDK
  de Firebase. En producción no hay `unsafe-inline` ni `unsafe-eval`.
- **Registros:** un fallo de la API deja una línea con el método, la ruta, el estado y el `requestId`. Nunca `Authorization`,
  cookies, cuerpos, identificadores ni lo que alguien busca.
- **Una página nueva** va en `src/app/(app)/` y empieza con `await requireSession("/su-ruta")`. No basta con el layout:
  Next.js no lo vuelve a ejecutar al navegar. Para que se vea sin sesión, añádela a `PUBLIC_PAGES` en `src/proxy.ts`.

## Registro y contraseña

- **Registro:** el navegador crea la cuenta en Firebase y manda el ID token a `POST /api/auth/register`, con el nombre y el
  idioma. No abre sesión. Solo se ofrece si el ajuste `public_registration` de la API está activo.
- **Verificar el correo** (`FIREBASE_REQUIRE_EMAIL_VERIFIED=true` en la API): mientras la persona abre el enlace no se guarda ni
  la contraseña ni la sesión de Firebase, así que después se le pide otra vez la contraseña.
- **Recuperar la contraseña:** el correo y la página para elegir la nueva son de Firebase. La respuesta es la misma exista o no
  la cuenta.
- **Registro a medias:** quien no lo termina deja una cuenta en Firebase sin usuario en la API. Registrarse otra vez con la misma
  contraseña lo retoma.

## Usuarios, roles y ajustes

- **Permisos:** la página mira los de `/auth/me` antes de pedir datos. Sin el de lectura (`users:read`, `roles:read` o `settings:read`) dice «Acceso denegado» y no pide nada. Lo
  que se oculta es solo comodidad: quien autoriza es la API, en cada petición.
- **Leer** lo hace siempre el servidor; el navegador solo llama a `/api` para escribir. La búsqueda, los filtros y la página van en
  la dirección, así que también quedan en el historial del navegador y en los registros de un proxy que tengas delante.
- **Guardar** no cambia nada en pantalla hasta que la API responde y la página se vuelve a leer.
- **Enlace del alta:** si quien crea la cuenta es superadministrador, la API devuelve un enlace para elegir la contraseña. Se ve una
  vez, en el diálogo: no pasa por la dirección, el almacenamiento, los avisos ni los registros.
- **Catálogo de permisos:** lo define la API y aquí solo se elige. Se pide únicamente para quien puede editar roles. Al guardar un rol
  viaja solo lo que cambió.
- **Ajustes:** un interruptor o una lista guardan al elegir; un campo, con su botón. Los nombres de más de 64 letras no se pueden
  cambiar desde aquí.

## Perfil

Cada persona cambia su nombre, su apellido y su idioma, sin ningún permiso especial: la API sabe quién es por la cookie. Viaja solo
lo que cambió. El idioma guardado pasa a ser el de la interfaz en ese navegador, y en los demás al volver a entrar; con la sesión abierta manda el selector. El correo
no se puede cambiar, y el país y el teléfono solo se ven.

## Lo que conviene saber

- **Latencia y cuotas.** La API consulta a Firebase en cada petición con cookie, para rechazar enseguida una sesión revocada:
  unos 150 ms medidos desde una red local. La página de inicio hace una petición y luego hasta cuatro a la vez: unos 300 ms y
  cinco consultas por visita. La de usuarios, una petición y luego dos a la vez: unos 320 ms con esa misma demora, y
  tres consultas. Con mucho tráfico, revisa las
  [cuotas de Firebase Authentication](https://firebase.google.com/docs/auth/limits).
- **Dos proyectos en `localhost` se pisan la cookie.** Las cookies no distinguen puertos: entrar en uno cierra la sesión del
  otro. Usa otra ventana privada, u otro nombre para cada uno (`a.localhost`, `b.localhost`) en `APP_ORIGIN` y
  en el `CORS_ORIGINS` de su API.
- **Las firmas falsas solo se prueban con un Firebase real.** El emulador emite cookies sin firmar, así que las pruebas
  automáticas no demuestran que una cookie con la firma falsificada se rechace.
- **Cerrar sesión** borra la cookie de este navegador. Una copia robada vale hasta que caduque o la persona elija «Cerrar sesión en
  todos los dispositivos», en el menú de usuario.
- **Límites de la CSP:**
  - `next dev` necesita `unsafe-eval` y estilos en línea, así que ahí es más débil. Compruébala con `npm run build` y `npm start`.
  - El emulador de Firebase (`FIREBASE_AUTH_EMULATOR_HOST`) solo se admite con `next dev`.
  - `strict-dynamic` deja que un script de la web cargue otros: no protege de una dependencia maliciosa.
  - No limita a dónde se navega: un enlace puede llevar fuera.
  - Los bloqueos no se envían a ningún sitio: solo se ven en la consola del navegador.
  - Una fuente, una imagen o un servicio de otro dominio se bloquea hasta que lo añadas a `src/server/csp.ts`. Entrar con Google u otro
    proveedor también necesita más direcciones.

### Recalcular los hashes de la CSP

Algunos estilos no admiten nonce y se permiten por su texto exacto. Al actualizar Radix o sonner, o al añadir un `style={…}` que
pinte el servidor, puede fallar una prueba. Mira antes qué ha cambiado: el hash es un permiso.

| Falla                                           | Qué hacer                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `cada atributo style del HTML tiene su hash…`   | Enseña el texto del atributo. Cópialo tal cual en `STYLE_ATTRIBUTES`; el hash se calcula solo. Si sobra uno, quítalo.    |
| `los estilos de las librerías son los de las…`  | Enseña el hash nuevo. Cópialo en `LIBRARY_STYLES`.                                                                       |
| `ninguna pantalla infringe la CSP…` (en Chrome) | Enseña la pantalla, la directiva y el archivo. Es un estilo o script nuevo: usa una clase de CSS o el nonce si se puede. |

Para un `style` propio, mejor una clase de CSS: no necesita hash. Para calcular uno a mano:

```sh
printf '%s' 'pointer-events:none' | openssl dgst -sha256 -binary | openssl base64
```
