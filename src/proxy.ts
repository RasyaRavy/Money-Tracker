import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

const AUTH_COOKIE_NAMES = [
  "__Secure-authjs.session-token",
  "authjs.session-token",
  "__Secure-next-auth.session-token",
  "next-auth.session-token",
];

async function hasValidSessionToken(request: NextRequest): Promise<{
  isValid: boolean;
  hasAnyCookie: boolean;
}> {
  const hasAnyCookie = AUTH_COOKIE_NAMES.some((name) =>
    Boolean(request.cookies.get(name)?.value)
  );
  if (!hasAnyCookie) {
    return { isValid: false, hasAnyCookie: false };
  }

  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    return { isValid: false, hasAnyCookie };
  }

  // Try matching the exact cookie salt for HTTPS (__Secure-) and HTTP
  for (const cookieName of AUTH_COOKIE_NAMES) {
    if (!request.cookies.get(cookieName)?.value) continue;
    try {
      const token = await getToken({
        req: request,
        secret,
        cookieName,
        salt: cookieName,
      });
      if (token && token.userId) {
        if (typeof token.expiresAt === "number" && Date.now() > token.expiresAt) {
          return { isValid: false, hasAnyCookie };
        }
        return { isValid: true, hasAnyCookie };
      }
    } catch {
      // Invalid / tampered / expired cookie — continue checking or reject
    }
  }

  return { isValid: false, hasAnyCookie };
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isLoginPage = pathname === "/login";
  const { isValid, hasAnyCookie } = await hasValidSessionToken(request);

  // Redirect unauthenticated (or tampered/expired cookie) visitor to /login immediately
  if (!isValid && !isLoginPage) {
    const res = NextResponse.redirect(new URL("/login", request.url));
    if (hasAnyCookie) {
      for (const name of AUTH_COOKIE_NAMES) {
        res.cookies.delete(name);
      }
    }
    return res;
  }

  // Redirect genuinely authenticated user away from /login to dashboard
  if (isValid && isLoginPage) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // If on /login with stale/invalid cookie, clear it cleanly
  if (!isValid && isLoginPage && hasAnyCookie) {
    const res = NextResponse.next();
    for (const name of AUTH_COOKIE_NAMES) {
      res.cookies.delete(name);
    }
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|manifest.json|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
