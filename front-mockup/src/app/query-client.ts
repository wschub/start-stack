import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";

/** Un 4xx no mejora al repetirlo; un fallo de red o un 5xx se reintenta un par de veces. */
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: (count, error) =>
          count < 2 && !(error instanceof ApiError && error.status < 500 && error.status !== 0),
        refetchOnWindowFocus: false,
      },
    },
  });
