import { Skeleton } from "@/components/ui/skeleton";

/** Lo que se ve mientras se descarga el trozo de la primera pantalla. */
export function RouteLoading() {
  return (
    <div className="flex min-h-svh items-center justify-center p-6" aria-busy="true">
      <Skeleton className="h-24 w-full max-w-sm" />
    </div>
  );
}
