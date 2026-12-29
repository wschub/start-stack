# Contribuir a start-stack

Gracias por tu interés. Este repositorio es un monorepo: el CLI, los proyectos de referencia desde los que
genera y el frontend de referencia. English: [CONTRIBUTING.md](CONTRIBUTING.md).

## Requisitos

- Node 24 (cada carpeta tiene un `.nvmrc`).
- Docker en marcha: las pruebas de integración y las e2e levantan un PostgreSQL real con Testcontainers.

## Cómo encaja todo

| Carpeta                                                      | Qué es                                                                                                                  |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `hex-mockup/`, `ddd-mockup/`, `clean-mockup/`, `mvc-mockup/` | Backends de referencia, uno por arquitectura. **Son las plantillas que copia el CLI.**                                  |
| `front-mockup/`                                              | Frontend de referencia (React + Vite)                                                                                   |
| `next-mockup/`                                               | Frontend de referencia (Next.js). Ya usa Firebase; todavía no hay variante JWT                                          |
| `cli/`                                                       | El comando `start-stack`. `cli/variants/firebase/<arq>/` guarda la variante Firebase como una _capa_ sobre cada backend |
| `create-start-stack/`                                        | Envoltorio de `npm create start-stack`                                                                                  |

Los cuatro backends exponen el mismo contrato HTTP ([`docs/list-contract.md`](docs/list-contract.md)). Un cambio
de comportamiento suele tener que hacerse en **las cuatro arquitecturas** (y en la capa Firebase).

## Trabajar en una carpeta

Cada carpeta es un proyecto npm propio:

```bash
cd hex-mockup            # o ddd-mockup, clean-mockup, mvc-mockup, front-mockup, next-mockup, cli
npm ci
npm run verify           # lint + formato + tipos + pruebas (+ compilación en el frontend)
```

Los hooks de git están en `.githooks/` y ejecutan el `verify` correspondiente antes de cada commit
(`npm install` configura `core.hooksPath`). Por favor, no los saltes.

## Ejecutar el CLI desde un clon

```bash
cd cli
npm install
npm run build && npm link      # deja disponible el comando `start-stack` en tu máquina
```

El comando enlazado ejecuta lo compilado en `cli/dist`: **tras cambiar el código o actualizar el repositorio, repite
`npm run build`**. Sin enlazarlo, ejecútalo desde cualquier carpeta con
`node /ruta/a/start-stack/cli/src/bin.ts <comando>`. Para probar el paquete tal como se publica, `npm pack` dentro
de `cli/` (su `prepack` copia las plantillas). La guía de uso está en [docs/es/guia-de-uso.md](docs/es/guia-de-uso.md).

## Lo que es fácil hacer mal

- **La variante Firebase se deriva, no se edita a mano.** Si cambias un archivo del backend que la capa
  Firebase reemplaza, `cd cli && npm test` falla con «layer is out of date». Vuelve a derivar la capa
  (`cli/scripts/derive-variant.ts`), genera un proyecto Firebase y ejecuta su `verify`.
- **Los documentos compartidos se copian.** Tras editar `docs/list-contract.md`, `cd cli && npm run sync-contract-doc`.
- **El CLI genera desde archivos versionados.** Lo que no está en git no forma parte del proyecto generado.
- **Las pruebas e2e** (`cd cli && npx vitest run --project e2e --no-file-parallelism`) tardan mucho y ocupan
  mucho disco. En un pull request solo corren si lleva la etiqueta `e2e`.
  `tests/e2e/browser.test.ts` abre la web y la API en el Chrome instalado, siempre en puertos libres, y corre en su
  propio trabajo (`e2e · navegador`), que no forma parte de `e2e-result`. Lo mismo hace `browser-next.test.ts` con
  `next-mockup` (`e2e · navegador Next.js`).
- **Lo común de los dos frontends se copia.** Cambia el original en `front-mockup/` y ejecuta
  `node tools/shared-front.mjs`; la lista está en `tools/shared-front.json`.

## Ejecución semanal

`verify`, `cli CI` y `e2e` corren además cada lunes sobre `main` (y a mano, desde Actions), sin saltarse nada.
Sirve para ver lo que se rompe sin que nadie cambie el código: pruebas que caducan, avisos nuevos de
dependencias, versiones nuevas fuera del repositorio. Añade la integración con el reloj +1 año y un informe de
dependencias de desarrollo en el resumen de la ejecución (informa, no falla).

Los lockfiles de las variantes del CLI (`cli/variants/*/*/files`, que llevan `firebase-admin` y lo que trae) y
el de `next-mockup` los audita su propio trabajo de `verify` con `node tools/audit-variants.mjs` (producción,
falla con una alta; no instala nada). Lo dispara cualquier cambio en `cli/variants/` o `next-mockup/` y también
la ejecución semanal. El CI de un proyecto generado repite esa auditoría: un lock vulnerable en una variante
pone en rojo todos los proyectos nuevos en su primer push.

Si algo falla en `main`, se abre una incidencia por workflow; mientras siga abierta, los fallos siguientes se
añaden como comentarios. Ciérrala al arreglarlo.

**GitHub desactiva los workflows programados de un repositorio público tras 60 días sin actividad**, y entonces
no hay aviso: la ejecución simplemente deja de aparecer. Si el repositorio ha estado parado, reactívalos en la
pestaña Actions (o con `gh workflow enable <archivo>`).

## Publicación

Los dos paquetes (`start-stack` y después `create-start-stack`) se publican desde CI con
`.github/workflows/release.yml`, usando el **trusted publishing** de npm (OIDC): sin token de npm, sin OTP y con
procedencia añadida por npm. Un tag `vX.Y.Z` publica; ejecutar el workflow a mano solo hace un ensayo.

**Configuración única, en cada paquete** (npmjs.com → el paquete → Settings → Trusted Publisher → GitHub Actions):

| Campo                | Valor         |
| -------------------- | ------------- |
| Organization or user | `wschub`      |
| Repository           | `start-stack` |
| Workflow filename    | `release.yml` |
| Environment name     | `npm-publish` |

Después, en GitHub → Settings → Environments, crea `npm-publish` con **revisores obligatorios** (aprobarás cada
publicación) y _deployment branches and tags_ limitado al patrón de tag `v*.*.*`. Cuando una publicación real haya
funcionado, puedes poner cada paquete en _Require two-factor authentication and disallow tokens_.

**Publicar**

1. Abre un PR que ponga la versión en `cli/package.json` (y su lockfile) y en `create-start-stack/package.json`
   (que debe exigir `start-stack@^X.Y.Z`), y añada la entrada de `CHANGELOG.md`. Fusiónalo.
2. Espera a que `verify`, `cli CI`, `e2e` y `actionlint` estén en verde **sobre el commit de la fusión en `main`**.
3. Etiqueta ese commit exacto y sube **solo ese tag**: `git tag -a vX.Y.Z <sha> -m "start-stack X.Y.Z" && git push origin vX.Y.Z`
   (nunca `--tags`: subiría también todos los demás tags locales).
4. El trabajo `checks` comprueba que el tag es exactamente `vX.Y.Z`, que su commit está en `main`, que las versiones
   de los dos `package.json` coinciden, que `create-start-stack` exige `^X.Y.Z` y que esos cuatro workflows están en
   verde para ese commit. Si algo falla no se publica nada (`node tools/release-check.mjs vX.Y.Z` hace las mismas
   comprobaciones en local).
5. Aprueba el entorno `npm-publish`. El trabajo publica `start-stack`, **espera a que npm lo sirva**
   (`npm view start-stack@X.Y.Z --prefer-online`, hasta 5 minutos) y solo entonces publica `create-start-stack`.
   Si falla a medias, vuelve a ejecutarlo: lo que ya está publicado se salta.
6. Compruébalo: `latest` de los dos paquetes es `X.Y.Z` y un `npx create-start-stack@latest` limpio funciona.

**Ensayo** (Actions → release → _Run workflow_, con un tag `vX.Y.Z` existente): hace las mismas comprobaciones y
`npm publish --dry-run` de los dos paquetes. No puede publicar: ese trabajo no tiene entorno ni `id-token`. Tampoco
prueba el enlace OIDC; eso lo prueba la primera publicación real.

El ensayo usa el código **del tag**, así que solo funciona con tags creados después de que llegaran las herramientas
de publicación (#60): el tag debe contener `tools/release-check.mjs` y `tools/wait-for-npm.mjs`. Con un tag anterior
(`v0.1.2` y los previos) el trabajo `checks` se detiene enseguida con un mensaje que lo explica. Un tag ya publicado
no se mueve ni se recrea para sortearlo. Tampoco subas tags de prueba: solo un `vX.Y.Z` exacto sobre un commit de
`main` pasa las comprobaciones.

**Plan B manual** (si CI o el trusted publishing no funcionan), desde un checkout limpio del commit etiquetado en
`main`:

```bash
rm -rf cli/templates
(cd cli && npm ci && npm publish --otp=<código>)
npm view start-stack@X.Y.Z version --prefer-online      # espera a que devuelva X.Y.Z
(cd create-start-stack && npm publish --otp=<código>)
```

**Rollback.** Un número publicado no se puede reutilizar, así que el camino de vuelta es siempre hacia delante:

- Devuelve `latest` a la versión buena: `npm dist-tag add start-stack@<buena> latest` (y lo mismo en `create-start-stack`).
- Depreca la mala con el motivo: `npm deprecate start-stack@<mala> "<motivo>; use <buena>"`.
- Corrígela en una rama y publica la siguiente versión de parche.
- Si solo se publicó `start-stack` y `create-start-stack` no, no hay nada roto: vuelve a ejecutar el trabajo.

## Commits y pull requests

- Los mensajes siguen `tipo(ámbito): descripción` (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`),
  en español.
- Un pull request enfocado y con pruebas que fallen sin el cambio. Rellena la plantilla.
- Problemas de seguridad: **no** abras un issue público, mira [SECURITY.md](SECURITY.md).

## Licencia

Al contribuir aceptas que tu aportación se licencia como el repositorio: [LICENSE](LICENSE).
