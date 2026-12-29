function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  return Object.is(a, b);
}

/**
 * Los datos de `after` que son distintos en `before`. Al guardar solo eso no se deshace lo que otra persona cambió después
 * de la lectura: si se guardara todo, editar un nombre reactivaría una cuenta recién desactivada.
 */
export function changedProps<T extends object>(before: T, after: T): Partial<T> {
  const changed: Partial<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (!sameValue(before[key], after[key])) changed[key] = after[key];
  }
  return changed;
}
