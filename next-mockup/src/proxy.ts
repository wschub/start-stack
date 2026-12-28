import { type NextRequest, NextResponse } from "next/server";
import { env } from "@/server/env";

/** Las únicas páginas que se ven sin sesión. Una página nueva nace privada. */
const PUBLIC_PAGES: readonly string[] = ["/login", "/register", "/forgot-password"];

/**
 * Un atajo, no la autorización: sin cookie, a la página de entrada. Si la cookie vale lo decide la API, desde
 * `requireSession` en cada página. Por eso `/login` no redirige aunque haya cookie: con una caducada sería un bucle.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, searchParams } = request.nextUrl;
  if (PUBLIC_PAGES.includes(pathname) || request.cookies.has("__session")) {
    return NextResponse.next();
  }
  const query = new URLSearchParams(searchParams);
  query.delete("_rsc");
  const from = `${pathname}${query.size > 0 ? `?${query}` : ""}`;
  // La dirección configurada, no la de `Host`, que la escribe quien llama.
  const login = new URL("/login", env().APP_ORIGIN);
  if (from !== "/") login.searchParams.set("from", from);
  return NextResponse.redirect(login, { status: 307, headers: { "Cache-Control": "no-store" } });
}

export const config = { matcher: ["/((?!api/|_next/|favicon.ico).*)"] };
