import { toast } from "sonner";

/** Avisos al usuario. Un único punto de entrada para poder sustituir la librería o espiarla en las pruebas. */
export const notify = {
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.error(message),
  warning: (message: string) => toast.warning(message),
};
