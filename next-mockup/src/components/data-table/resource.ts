import type { FilterKind, ResourceDefinition } from "./types";

/**
 * Declara lo que admite el listado de un recurso. Los literales se conservan (`const`), así los
 * helpers de columnas rechazan en compilación un campo que la API no admita:
 *
 *   export const productsResource = defineResource({
 *     sortable: ["name", "price"],
 *     filters: { category: "select", inStock: "boolean" },
 *     search: true,
 *   });
 */
export function defineResource<
  const S extends string,
  const F extends Record<string, FilterKind>,
  const Q extends boolean,
>(definition: ResourceDefinition<S, F, Q>): ResourceDefinition<S, F, Q> {
  return definition;
}
