# start-stack

[English](README.md)

Genera un backend Node.js + TypeScript listo para producción: eliges una arquitectura, respondes unas
preguntas y obtienes un proyecto probado (Express, Prisma, PostgreSQL) con autenticación, roles y permisos,
Docker, CI y una suite de pruebas en verde.

```bash
npx start-stack create mi-api
# o
npm create start-stack mi-api
```

> **Estado:** v0.3. Guía de uso: [docs/es/guia-de-uso.md](docs/es/guia-de-uso.md). La referencia de comandos está en
> [`cli/README.md`](cli/README.md) (en inglés).

> ⚠️ **Firebase (`--auth firebase`): probado una sola vez contra un proyecto real desechable (4 de diciembre de
> 2026, sobre `main` tras el PR de despliegue).** No es una garantía general; `FIREBASE_CHECK_REVOKED=true` y las
> credenciales del entorno no se han verificado. El frontend con Firebase se probó a mano una vez contra un
> proyecto real (28 de diciembre de 2026): registro, inicio de sesión, recuperación de contraseña y alta por un
> administrador. No se probaron un enlace caducado ni el rechazo de contraseñas débiles por Firebase. [Qué se probó y qué
> no](docs/es/guia-de-uso.md#autenticación-con-firebase).

## Arquitecturas

| Arquitectura | Organización                                                                        |
| ------------ | ----------------------------------------------------------------------------------- |
| `hexagonal`  | puertos y adaptadores, organizada por módulos                                       |
| `ddd`        | contextos delimitados, agregados, objetos de valor, eventos de dominio              |
| `clean`      | entidades, casos de uso, adaptadores de interfaz, frameworks (regla de dependencia) |
| `mvc`        | rutas, controladores, servicios, acceso a datos (capas simples)                     |

Las cuatro exponen el mismo contrato HTTP, así que se pueden comparar de lado a lado.

## Qué incluye un proyecto generado

- Autenticación con **JWT** (access token + cookie de refresco con rotación, recuperación de contraseña, cambio
  obligatorio) o **Firebase**, roles y permisos, y un superadministrador.
- **Ajustes de la aplicación** editables por el superadministrador (el registro público nace **cerrado**).
- **Frontend React + Vite** opcional (`--frontend react-vite`): pantallas de acceso, registro, perfil, usuarios,
  roles y ajustes.
- O un **frontend Next.js** (`--frontend next`, por ahora solo con `--auth firebase`): las mismas pantallas, con su propio
  servidor y la sesión en una cookie.
- Docker, un workflow de CI, migraciones de Prisma y una batería de pruebas (unitarias, de aceptación, de
  integración).

## Comandos

- `start-stack create <nombre>`: genera un proyecto (asistente interactivo o banderas: `--architecture`,
  `--auth jwt|firebase`, `--frontend react-vite|next`).
- `start-stack add module <nombre>`: añade una pieza completa y probada (entidad, casos de uso, rutas,
  permisos, modelo de Prisma, pruebas) con la organización de tu arquitectura.
- `start-stack add pattern outbox`: añade el patrón _outbox_ transaccional.
- `start-stack doctor`: comprobación de solo lectura de que el manifiesto y el código coinciden.

La referencia completa está en [`cli/README.md`](cli/README.md) (en inglés).

## Estructura del repositorio

| Carpeta               | Qué es                                                           |
| --------------------- | ---------------------------------------------------------------- |
| `cli/`                | el comando `start-stack`                                         |
| `create-start-stack/` | envoltorio para que funcione `npm create start-stack`            |
| `hex-mockup/`         | proyecto de referencia hexagonal: la plantilla que copia el CLI  |
| `ddd-mockup/`         | proyecto de referencia DDD                                       |
| `clean-mockup/`       | proyecto de referencia Clean Architecture                        |
| `mvc-mockup/`         | proyecto de referencia de capas simples (MVC)                    |
| `front-mockup/`       | frontend de referencia, React + Vite (`--frontend react-vite`)   |
| `next-mockup/`        | frontend de referencia, Next.js con Firebase (`--frontend next`) |

Los proyectos de referencia son aplicaciones completas y probadas. El CLI genera a partir de ellos y una
prueba de oro comprueba que lo generado coincide con ellos.

## Contribuir

Cada carpeta es un proyecto npm: ejecuta `npm run verify` dentro de ella (las pruebas de integración
necesitan Docker). Los commits van en español con el estilo `feat(ámbito): ...`. Los hooks de git están en
`.githooks/`. Mira [CONTRIBUTING.es.md](CONTRIBUTING.es.md) y, para problemas de seguridad, [SECURITY.md](SECURITY.md).

## Licencia

[MIT](LICENSE)
