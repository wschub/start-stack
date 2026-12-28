"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";

/**
 * Vuelve a pedir esta página al servidor, sin perder lo que hay abierto ni seleccionado. La promesa se cumple cuando los datos
 * nuevos ya se ven. No hay caché que invalidar: cada petición es de quien la hace.
 */
export function useRefresh(): () => Promise<void> {
  const router = useRouter();
  const [pending, start] = useTransition();
  const waiting = useRef<(() => void)[]>([]);
  useEffect(() => {
    if (pending) return;
    for (const resolve of waiting.current.splice(0)) resolve();
  }, [pending]);
  return useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        start(() => router.refresh());
      }),
    [router],
  );
}
