# front-mockup

> 🇬🇧 [English version](README.en.md)

Aplicación web en **React + Vite + TypeScript**, el frontend de referencia de start-stack. Hoy es un esqueleto
mínimo que pasa su `verify`; la aplicación real (rutas, autenticación, pantallas de usuarios y roles) llega en las
fases siguientes. Con `start-stack create <nombre> --frontend react-vite` se genera en la carpeta `frontend/` de un
repositorio que también lleva el backend en `backend/`.

## Stack

| Pieza   | Elección                              |
| ------- | ------------------------------------- |
| Runtime | Node.js 24 (LTS), ESM                 |
| UI      | React 19                              |
| Build   | Vite 8, TypeScript 6 en modo `strict` |
| Pruebas | Vitest, Testing Library y jsdom       |
| Calidad | ESLint, Prettier, husky               |

## Puesta en marcha

```bash
npm ci
cp .env.example .env     # ya viene hecho en un proyecto generado
npm run dev              # http://localhost:5173
```

## Scripts

| Script           | Qué hace                                    |
| ---------------- | ------------------------------------------- |
| `npm run dev`    | Servidor de desarrollo en el puerto 5173    |
| `npm run build`  | Comprueba los tipos y compila a `dist/`     |
| `npm test`       | Pruebas (Vitest)                            |
| `npm run verify` | Lint, formato, tipos, pruebas y compilación |

## Variables de entorno

| Variable       | Por defecto             | Para qué sirve                       |
| -------------- | ----------------------- | ------------------------------------ |
| `VITE_API_URL` | `http://localhost:3000` | URL base de la API (sin barra final) |

El backend admite por defecto el origen `http://localhost:5173` (`CORS_ORIGINS`).

## Cookies y proxy

El refresh token de la API viaja en una cookie `HttpOnly` con `SameSite=Strict` y `Path=/auth`:

- **En producción, el frontend y la API deben compartir sitio** (mismo dominio registrable, p. ej.
  `app.ejemplo.com` y `api.ejemplo.com`); con sitios distintos el navegador no enviaría la cookie.
  `localhost:5173` y `localhost:3000` son el mismo sitio, por eso funciona en desarrollo.
- **El proxy de Vite** (`VITE_API_URL=/api`, que reenvía a `localhost:3000` quitando `/api`) **no sirve para las
  rutas de sesión**: la cookie solo viaja a rutas que empiezan por `/auth`, y por el proxy serían `/api/auth`.
