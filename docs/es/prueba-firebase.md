# Prueba manual: frontend con un Firebase real

Recorre a mano el registro, el inicio de sesión y la recuperación de contraseña de un proyecto generado con
`--auth firebase` y una de las dos webs, React o Next.js, con un proyecto de Firebase de verdad. Las pruebas automáticas usan un SDK
simulado: esto comprueba lo que ellas no pueden. English: [manual test](../en/firebase-manual-test.md).

Reserva unos 45 minutos, más las 2 horas de espera del paso 12b. Con Next.js, haz también la sección 7.

> ⚠️ Usa un proyecto de Firebase **desechable**. No pegues en un chat, un issue ni una captura la clave privada, un token
> o un enlace de contraseña: quien abra ese enlace elige la contraseña de la cuenta. Para contar un fallo basta con
> describir lo que ves.

## 1. Preparar Firebase

En la [consola de Firebase](https://console.firebase.google.com):

1. Crea un proyecto (vale el plan gratuito, Spark).
2. _Authentication → Sign-in method_: habilita **Correo electrónico/contraseña**.
3. _Authentication → Settings_:
   - **Protección contra la enumeración de correos**: activada.
   - **Política de contraseñas**, para el paso 1. Pon las tres cosas y guarda:
     - modo de aplicación **obligatorio** (_Require enforcement_);
     - longitud mínima **12**;
     - **exigir una letra mayúscula**. Con solo el mínimo de 12 no se prueba nada: la web ya pide 12, y Firebase aceptaría
       `solominusculas1`, que tiene 15 caracteres y un número pero ninguna mayúscula.
   - **Dominios autorizados**: añade `localhost` si no está. Los proyectos creados después del 28 de abril de 2025 no lo
     traen; quizá no haga falta con correo y contraseña, pero así se descarta como causa.
4. _Configuración del proyecto → General → Tus apps_: registra una app **web**. De ahí salen los tres valores del frontend.
5. _Configuración del proyecto → Cuentas de servicio_: genera una clave privada. Guarda el JSON **fuera del repositorio y
   del proyecto generado**, y ciérrale los permisos con `chmod 600`.

No restrinjas todavía la API key: si la restricción está mal puesta, los fallos parecerán de la aplicación.

Necesitas además **tres buzones reales** que puedas abrir, distintos del correo del superadministrador: uno para los pasos
2–11, otro para el 12a y otro para el 12b. El registro a medias (opcional) pide un cuarto. Si tu proveedor admite alias
(`nombre+uno@…`), sirven.

## 2. Generar el proyecto desde el repositorio

Desde el repositorio, no desde npm: la versión publicada puede no traer todavía esta combinación. Hacen falta Node 24+ y
Docker corriendo.

```bash
REPO=/ruta/a/start-stack                         # tu clon, en main y al día
(cd "$REPO" && git switch main && git pull --ff-only)
(cd "$REPO/cli" && npm ci)

PRUEBA=$(mktemp -d "$HOME/fb-prueba.XXXXXX")     # carpeta desechable, fuera del repositorio
cd "$PRUEBA"
node "$REPO/cli/src/bin.ts" create fb-web --auth firebase --frontend react-vite -y
cd fb-web
```

Para la web de Next.js, cambia `react-vite` por `next`.

`-y` usa la arquitectura hexagonal (añade `--architecture ddd`, `clean` o `mvc` para otra), instala las dependencias,
arranca Postgres y aplica las migraciones.

## 3. Rellenar los `.env`

Hazlo **antes del primer arranque**: `PUBLIC_REGISTRATION` solo es el valor inicial del ajuste.

| Archivo         | Variable                          | Qué poner                                                               |
| --------------- | --------------------------------- | ----------------------------------------------------------------------- |
| `backend/.env`  | `FIREBASE_PROJECT_ID`             | `project_id` del JSON                                                   |
| `backend/.env`  | `FIREBASE_CLIENT_EMAIL`           | `client_email` del JSON                                                 |
| `backend/.env`  | `FIREBASE_PRIVATE_KEY`            | `private_key` del JSON: una línea, entre comillas dobles y con sus `\n` |
| `backend/.env`  | `PUBLIC_REGISTRATION`             | `true`                                                                  |
| `backend/.env`  | `FIREBASE_REQUIRE_EMAIL_VERIFIED` | `true`                                                                  |
| `backend/.env`  | `CORS_ORIGINS`                    | Ya viene con la dirección de la web: no la cambies                      |
| `frontend/.env` | `VITE_FIREBASE_API_KEY`           | `apiKey` de la app web                                                  |
| `frontend/.env` | `VITE_FIREBASE_AUTH_DOMAIN`       | `authDomain` de la app web                                              |
| `frontend/.env` | `VITE_FIREBASE_PROJECT_ID`        | `projectId` de la app web: el mismo proyecto que en el backend          |

Con Next.js, las tres últimas son `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN` y `FIREBASE_WEB_PROJECT_ID`, también en
`frontend/.env`. Pon además `SESSION_COOKIE_TTL_SECONDS=300` en `backend/.env`, para la sección 7.

Compruébalo desde la raíz de `fb-web` (nunca muestra los valores):

```bash
node "$REPO/cli/src/bin.ts" doctor
```

Debe terminar con `Everything is in place.`

## 4. Orden de arranque

```bash
# Terminal 1, en fb-web
(cd backend && npm run admin:create)     # superadministrador; contraseña de 12+ con una mayúscula
(cd backend && npm run dev)              # API en :3000

# Terminal 2, en fb-web
(cd frontend && npm run dev)             # web en :5173
```

Con Next.js, la web sale en :3001. Arráncala **compilada**, con `(cd frontend && npm run build && npm start)`: `npm run dev` usa una
política de seguridad más débil y sus tiempos no valen.

Si Postgres no estuviera arriba: `docker compose --env-file backend/.env up -d --wait postgres` y
`(cd backend && npm run db:migrate)` antes de `admin:create`.

Abre <http://localhost:3000/health/ready> (debe decir `ready`) y <http://localhost:5173> (<http://localhost:3001> con Next.js). Ten al lado la consola de
Firebase en _Authentication → Usuarios_, y recárgala después de cada paso.

## 5. Los pasos

| #   | Acción                                                                                                                                     | En la web                                                                                         | En la consola de Firebase        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | -------------------------------- |
| 1   | En `/register`, prueba la contraseña `corta` (la rechaza la web) y después `solominusculas1` (la rechaza Firebase, por no tener mayúscula) | «Usa entre 12 y 128 caracteres.»; después «La contraseña no cumple los requisitos de seguridad…»  | Ninguna cuenta nueva             |
| 2   | Regístrate con una contraseña válida                                                                                                       | «Verifica tu correo», con tu dirección                                                            | Aparece la cuenta                |
| 3   | Pulsa «Ya lo verifiqué» sin abrir el enlace                                                                                                | «El correo aún no está verificado…»                                                               | Sin cambios ni duplicados        |
| 4   | Pulsa «Reenviar correo»                                                                                                                    | «Correo enviado de nuevo.» y llega otro mensaje (mira en spam)                                    | Sin cambios                      |
| 5   | Abre el enlace del correo más reciente, vuelve a la web y pulsa «Ya lo verifiqué»                                                          | Pasa al login: «Cuenta creada. Inicia sesión para continuar.»                                     | La misma cuenta                  |
| 6   | Inicia sesión y recarga la página                                                                                                          | «Tu cuenta aún no tiene permisos» (es lo normal: no tiene rol). Tras recargar, la sesión sigue    | Cambia la fecha de último acceso |
| 7   | Abre la web en otra pestaña y cierra sesión en una de las dos                                                                              | Las dos vuelven al login, y recargar no recupera la sesión                                        | Sin cambios                      |
| 8   | «¿Olvidaste tu contraseña?» con tu correo                                                                                                  | «Si existe una cuenta con ese correo, le hemos enviado las instrucciones.» y llega el mensaje     | Sin cambios                      |
| 9   | Lo mismo con un correo que no tenga cuenta                                                                                                 | Exactamente el mismo texto que en el 8                                                            | No aparece ninguna cuenta        |
| 10  | Abre el enlace del paso 8 y elige una contraseña nueva                                                                                     | Página de Firebase, con la política de contraseñas de la consola                                  | La misma cuenta                  |
| 11  | Entra con la contraseña vieja y después con la nueva                                                                                       | «Correo o contraseña incorrectos.» y después entra                                                | Cambia la fecha de último acceso |
| 12a | Entra como superadministrador → _Usuarios → Nuevo usuario_, con otro buzón. Abre el enlace en una ventana privada                          | El enlace sale una sola vez, con el aviso de que caduca. La persona elige contraseña y entra      | Aparece la cuenta                |
| 12b | Crea otro usuario con otro buzón, guarda su enlace y ábrelo pasadas unas 2 horas                                                           | Firebase debería decir que el enlace caducó. Si aún funciona, **no** elijas contraseña y apúntalo | La cuenta sigue ahí              |
| 12c | Con ese mismo usuario, que nunca tuvo contraseña: «¿Olvidaste tu contraseña?»                                                              | Llega el correo, elige contraseña y entra                                                         | La misma cuenta                  |

Los que más dicen son el **6** (la API acepta el token de un Firebase real) y el **12c** (quien perdió su enlace puede
entrar sin ayuda).

**Opcional, registro a medias.** Regístrate con otro correo y, en «Verifica tu correo», recarga la página. Regístrate otra vez
con los mismos datos y la misma contraseña: debe volver a esa pantalla sin crear una segunda cuenta en la consola.

## 6. Cookie de sesión

La usa la web de Next.js; la de React no. Con un proyecto de React se prueba solo la API. Un programa hace lo que haría ese servidor y comprueba cada respuesta.
Nunca muestra tokens, cookies ni la contraseña. Tarda menos de un minuto.

> Hecha una vez, el 28 de diciembre de 2026, con la arquitectura hexagonal y un recorrido más amplio que este: 22 casos, todos
> correctos ([resultado y lo que falta por probar](guia-de-uso.md#sesión-con-cookie)). Lo que más aporta ahora es repetirla con
> `ddd`, `clean` o `mvc`, hacer el punto 6 y medir desde un servidor desplegado.

Con un proyecto de Next.js, la web también tiene que estar en marcha: el programa lo detecta y repite lo importante a través de ella.

1. En `backend/.env` pon `SESSION_COOKIE_ENABLED=true` (con Next.js ya viene así) y `SESSION_COOKIE_TTL_SECONDS=300` (5 minutos, el mínimo) y reinicia
   la API.
2. Ejecútalo con la cuenta del superadministrador o la del paso 11:

```bash
# En fb-web; read -s no muestra la contraseña
export CHECK_EMAIL=tu-correo@ejemplo.com
read -rs CHECK_PASSWORD && export CHECK_PASSWORD
node "$REPO/cli/scripts/check-session-cookie.ts"
```

3. Debe terminar con `All checks passed.`: la cookie se crea e identifica, una manipulada se rechaza, las escrituras sin
   CSRF o desde otro origen dan 403, `logout` no anula una copia y `logout-all` cierra todas las sesiones.
4. **Latencia.** Apunta las dos líneas que imprime, `Bearer` y `cookie`: la diferencia es lo que cuesta preguntar a Firebase
   en cada petición. Desde una red local salieron unos 10 ms y 160 ms de mediana. Depende de tu red: mide también, si puedes,
   desde donde vaya a correr la API.
5. Repítelo con `--slow` al final (unos 6 minutos): comprueba además que una cookie caducada se rechaza
   (`SESSION_EXPIRED`) y que un inicio de sesión de hace más de 5 minutos no abre otra.
6. **Permiso** (opcional). Con una cuenta de servicio que no tenga `firebaseauth.users.createSession`, `POST /auth/session`
   debe responder 500, con el motivo en el log de la API, y no crear cookie.

Al terminar, `unset CHECK_EMAIL CHECK_PASSWORD`. Con React, vuelve a poner `SESSION_COOKIE_ENABLED=false`; con Next.js déjala en
`true`.

## 7. La web de Next.js

Con la web compilada (sección 4), `SESSION_COOKIE_TTL_SECONDS=300` y la consola del navegador abierta. Marca cada punto:

1. **Recorrido completo.** Los pasos de la sección 5, en <http://localhost:3001>. La sesión dura 5 minutos: es normal que pida
   entrar de nuevo.
2. **Programa.** El de la sección 6, con la cuenta del superadministrador, primero sin `--slow` y después con él. Comprueba, a través
   de la web, que con una cookie falsificada `/users` lleva a la entrada sin ningún dato y una escritura da 401; la defensa CSRF;
   `logout`, `logout-all` y la caducidad. Apunta los tiempos de `/profile` y `/`.
3. **Cookie falsificada, a mano** (opcional). En _Aplicación → Cookies_, cambia una letra de la mitad del último tramo de
   `__session` y recarga `/users`: «Tu sesión ha terminado».
4. **Revocación.** Entra con la misma cuenta en dos navegadores. En uno, menú de usuario → «Cerrar sesión en todos los
   dispositivos»; en el otro, cambia de página: pide entrar. Después, con otra persona dentro en el segundo navegador,
   desactívala desde _Usuarios_: al cambiar de página, sale.
5. **Caducidad.** Entra, espera más de 5 minutos y cambia de página: «Tu sesión ha terminado».
6. **CSP.** Recorre todas las pantallas y abre sus paneles, menús y diálogos. La consola no debe mostrar ningún mensaje de
   _Content Security Policy_.
7. **Otra arquitectura.** Para todo, genera otro proyecto con otro nombre y `--architecture ddd`, `clean` o `mvc`, y repite el punto 2. `admin:create` con el mismo correo enlaza la cuenta que ya existe en Firebase y no cambia su
   contraseña.
8. **API key restringida.** Déjalo para el final: con la clave restringida, el programa de la sección 6 no puede entrar. En Google
   Cloud → _APIs y servicios → Credenciales_, restringe la clave a `http://localhost:3001/*` y a tu
   `FIREBASE_WEB_AUTH_DOMAIN`, espera unos minutos y repite: entrar, registrarse y recuperar la contraseña hasta el final.

Esta prueba es en local. Quedan sin comprobar la latencia de un servidor desplegado y
[`CLIENT_IP_HOPS`](guia-de-uso.md#client_ip_hops) con proxies de verdad.

## 8. Si algo falla

Apunta el número del paso, lo que esperabas, el texto que salió y, en la pestaña _Red_ del navegador, la ruta y el código
HTTP de la petición en rojo. No copies cabeceras, cuerpos ni enlaces.

| Lo que ves                                                          | Causa habitual                                                                         |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| La web de React nombra variables `VITE_FIREBASE_*` en vez del login | Faltan en `frontend/.env`; tras rellenarlas, reinicia `npm run dev`                    |
| La web de Next.js no arranca y nombra una variable                  | Falta o está mal en `frontend/.env`. No muestra el valor                               |
| La API no arranca                                                   | Falta una variable `FIREBASE_*` o la clave privada perdió los `\n`                     |
| El login de Firebase funciona, pero la API responde 401             | Las dos carpetas apuntan a proyectos distintos: ejecuta `doctor`                       |
| No aparece «Crea una» en el login                                   | La API arrancó antes de poner `PUBLIC_REGISTRATION=true`: ábrelo en _Ajustes_          |
| `solominusculas1` se acepta en el paso 1                            | La política de la consola no exige una mayúscula o no es obligatoria. Borra esa cuenta |

## 9. Recoger

1. Para la API y la web con Ctrl+C. En `fb-web`: `docker compose --env-file backend/.env down -v` (borra solo la base de
   datos de esta prueba).
2. En Google Cloud → _IAM y administración → Cuentas de servicio → Claves_, elimina la clave que generaste: borrar el
   JSON no la invalida. Después borra el JSON.
3. Borra la carpeta de `$PRUEBA` y, si no lo vas a reutilizar, el proyecto de Firebase.
