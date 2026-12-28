# next-mockup

Frontend de referencia con **Next.js 16** (App Router) y Firebase Authentication, para la API de start-stack. Por ahora trae
inicio y cierre de sesión, registro, recuperación de contraseña, rutas protegidas, la página de inicio y un perfil de solo lectura. El CLI **todavía no lo genera**.

[English](README.en.md)

## Arrancar

Necesitas Node 24 y una API de start-stack con Firebase. En el `.env` de la API:

```bash
SESSION_COOKIE_ENABLED=true
CORS_ORIGINS=http://localhost:3001
```

Y en esta carpeta:

```bash
npm ci
cp .env.example .env.local     # rellena FIREBASE_WEB_*, del mismo proyecto que la API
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

## Cómo funciona la sesión

1. El navegador inicia sesión en Firebase, solo en memoria, y manda el ID token a `POST /api/auth/session`.
2. Next.js lo cambia en la API por la cookie `__session` (`HttpOnly`), y el navegador olvida la sesión de Firebase.
3. Cada página protegida pregunta a la API quién es (`requireSession`), también al navegar entre páginas.

- **`/api` no es un proxy abierto.** Son tres rutas (`src/server/api-routes.ts`) hacia una dirección fija. Las cabeceras se
  hacen desde cero: no se reenvían `Host`, `X-Forwarded-*` ni otras cookies.
- **Cuerpos:** solo los admite la ruta que lo declara, y se comprueban antes de llamar a la API: JSON sin comprimir, un tamaño
  máximo y los campos exactos de `src/server/api-bodies.ts`. Si tu API admite un campo más, añádelo también ahí.
- **CSRF:** toda escritura exige `Origin` igual a `APP_ORIGIN` y la cabecera `X-CSRF-Protection`. No se usan Server Actions.
- **Caché:** nada se guarda (`no-store`) en las páginas, la entrada ni `/api`. El lint impide `"use cache"`, `next/cache` y
  llamar a `fetch` fuera de `src/server/api.ts`.
- **Registros:** un fallo de la API deja una línea con el método, la ruta, el estado y el `requestId`. Nunca `Authorization`,
  cookies ni cuerpos.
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

## Lo que conviene saber

- **Latencia y cuotas.** La API consulta a Firebase en cada petición con cookie, para rechazar enseguida una sesión revocada:
  unos 150 ms medidos desde una red local. La página de inicio hace una petición y luego hasta cuatro a la vez: unos 300 ms y
  cinco consultas por visita. Con mucho tráfico, revisa las
  [cuotas de Firebase Authentication](https://firebase.google.com/docs/auth/limits).
- **Dos proyectos en `localhost` se pisan la cookie.** Las cookies no distinguen puertos: entrar en uno cierra la sesión del
  otro. Usa otra ventana privada, u otro nombre para cada uno (`a.localhost`, `b.localhost`) en `APP_ORIGIN` y
  en el `CORS_ORIGINS` de su API.
- **Las firmas falsas solo se prueban con un Firebase real.** El emulador emite cookies sin firmar, así que las pruebas
  automáticas no demuestran que una cookie con la firma falsificada se rechace.
- **Cerrar sesión** borra la cookie de este navegador. Una copia robada vale hasta que caduque o se use
  `POST /auth/logout-all` en la API.
- **Falta** una política de seguridad de contenido (CSP) completa: hoy solo se impide incrustar la web en otra.

## Archivos compartidos con front-mockup

Los componentes base, los textos y los estilos son copias idénticas. Cambia el original en `front-mockup/` y ejecuta
`node tools/shared-front.mjs` desde la raíz: una prueba falla si difieren.
