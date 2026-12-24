import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/constants";

// The logo is on the sign-in page. The scheduler and the message providers have secrets of their own instead of a session.
const PUBLIC_PREFIXES = ["/login", "/setup", "/clinic-logo", "/api/cron/", "/api/messages/"];

/**
 * Optimistic gate: requests without a session cookie are sent to the login page. The session itself
 * is validated against the database by every page, action and route handler (src/server/auth.ts).
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p))) return NextResponse.next();
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg|apple-icon.png|app-icon-|manifest.webmanifest|favicon.ico|robots.txt).*)"],
};
