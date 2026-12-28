import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { CreatedUser } from "../components/created-user-dialog";

/**
 * La persona recién creada y su enlace para elegir la contraseña. Vive solo aquí, mientras el diálogo está abierto: no pasa
 * por la dirección, el almacenamiento ni un aviso, y ninguna ruta lo vuelve a dar.
 */
export function useCreatedUser() {
  const [created, setCreated] = useState<CreatedUser | null>(null);
  useEffect(() => {
    // El navegador puede guardar la página entera para «atrás»: se borra antes de que la guarde.
    const forget = () => flushSync(() => setCreated(null));
    window.addEventListener("pagehide", forget);
    return () => window.removeEventListener("pagehide", forget);
  }, []);
  return [created, setCreated] as const;
}
