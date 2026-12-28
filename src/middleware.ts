import { NextRequest, NextResponse } from "next/server";
import {
  isPinProtectionEnabled,
  SESSION_COOKIE_NAME,
  verifyCronBearer,
  verifySessionToken,
} from "@/lib/auth";

const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/auth/logout", "/manifest.webmanifest"];

export async function middleware(req: NextRequest) {
  // Em desenvolvimento local (sem APP_PIN definido), acesso liberado sem atrito
  if (!isPinProtectionEnabled()) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;

  if (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  // Rotas de automação aceitam Authorization: Bearer <CRON_SECRET> para cron externo gratuito
  if (
    (pathname === "/api/automations" || pathname.startsWith("/api/automations/")) &&
    verifyCronBearer(req.headers.get("authorization"))
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const valid = await verifySessionToken(token);
  if (valid) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Não autenticado. Informe o PIN de acesso." }, { status: 401 });
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
