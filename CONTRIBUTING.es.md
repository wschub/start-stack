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
| `cli/`                                                       | El comando `start-stack`. `cli/variants/firebase/<arq>/` guarda la variante Firebase como una _capa_ sobre cada backend |
| `create-start-stack/`                                        | Envoltorio de `npm create start-stack`                                                                                  |

Los cuatro backends exponen el mismo contrato HTTP ([`docs/list-contract.md`](docs/list-contract.md)). Un cambio
de comportamiento suele tener que hacerse en **las cuatro arquitecturas** (y en la capa Firebase).

## Trabajar en una carpeta

Cada carpeta es un proyecto npm propio:

```bash
cd hex-mockup            # o ddd-mockup, clean-mockup, mvc-mockup, front-mockup, cli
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

## Ejecución semanal

`verify`, `cli CI` y `e2e` corren además cada lunes sobre `main` (y a mano, desde Actions), sin saltarse nada.
Sirve para ver lo que se rompe sin que nadie cambie el código: pruebas que caducan, avisos nuevos de
dependencias, versiones nuevas fuera del repositorio. Añade la integración con el reloj +1 año y un informe de
dependencias de desarrollo en el resumen de la ejecución (informa, no falla).

Los lockfiles de las variantes del CLI (`cli/variants/*/*/files`, que llevan `firebase-admin` y lo que trae) los
audita su propio trabajo de `verify` con `node tools/audit-variants.mjs` (producción, falla con una alta; no
instala nada). Lo dispara cualquier cambio en `cli/variants/` y también la ejecución semanal. El CI de un proyecto
generado repite esa auditoría: un lock vulnerable en una variante pone en rojo todos los proyectos nuevos en su
primer push.

Si algo falla en `main`, se abre una incidencia por workflow; mientras siga abierta, los fallos siguientes se
añaden como comentarios. Ciérrala al arreglarlo.

**GitHub desactiva los workflows programados de un repositorio público tras 60 días sin actividad**, y entonces
no hay aviso: la ejecución simplemente deja de aparecer. Si el repositorio ha estado parado, reactívalos en la
pestaña Actions (o con `gh workflow enable <archivo>`).

## Commits y pull requests

- Los mensajes siguen `tipo(ámbito): descripción` (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`),
  en español.
- Un pull request enfocado y con pruebas que fallen sin el cambio. Rellena la plantilla.
- Problemas de seguridad: **no** abras un issue público, mira [SECURITY.md](SECURITY.md).

## Licencia

Al contribuir aceptas que tu aportación se licencia como el repositorio: [LICENSE](LICENSE).
