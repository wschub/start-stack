import { handleApi } from "@/server/forward";

// Todos los métodos pasan por la misma lista cerrada (src/server/api-routes.ts), también los que no admite.
export {
  handleApi as DELETE,
  handleApi as GET,
  handleApi as HEAD,
  handleApi as OPTIONS,
  handleApi as PATCH,
  handleApi as POST,
  handleApi as PUT,
};
