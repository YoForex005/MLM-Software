import { NextRequest, NextResponse } from "next/server";

function normalizeHostname(raw: string): string {
  const withoutScheme = raw.trim().toLowerCase().replace(/^https?:\/\//, "");
  const authority = (withoutScheme.split(/[/?#]/)[0] ?? "").trim();
  if (!authority) return "";
  if (authority.startsWith("[")) {
    const endIdx = authority.indexOf("]");
    return endIdx === -1 ? authority : authority.slice(0, endIdx + 1);
  }
  return authority.split(":")[0] ?? "";
}

function getHostname(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-host");
  const rawHost = forwarded?.split(",")[0] ?? request.headers.get("host") ?? "";
  return normalizeHostname(rawHost);
}

function isOpsHostname(hostname: string): boolean {
  if (hostname.startsWith("ops.")) {
    return true;
  }
  const adminDomain = normalizeHostname(process.env.ADMIN_DOMAIN ?? "");
  if (adminDomain && hostname === adminDomain) {
    return true;
  }
  const appDomain = normalizeHostname(process.env.APP_DOMAIN ?? "");
  if (appDomain && hostname === `ops.${appDomain}`) {
    return true;
  }
  return false;
}

const MEMBER_ONLY_PREFIXES = [
  "/signin",
  "/signup",
  "/dashboard",
  "/legacy-setup",
  "/impersonate",
  "/api/v1/auth",
  "/api/v1/member",
] as const;

function matchesPathPrefix(lowerPath: string, prefix: string): boolean {
  return lowerPath === prefix || lowerPath.startsWith(`${prefix}/`);
}

function notFoundResponse(): NextResponse {
  return new NextResponse("Not Found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function proxy(request: NextRequest) {
  const hostname = getHostname(request);
  const opsHost = isOpsHostname(hostname);
  const pathname = request.nextUrl.pathname;
  const lowerPath = pathname.toLowerCase();

  const isConsoleOrAdminPath =
    lowerPath === "/console" ||
    lowerPath.startsWith("/console/") ||
    lowerPath === "/admin" ||
    lowerPath.startsWith("/admin/");

  const isAdminApiPath =
    lowerPath === "/api/v1/admin" ||
    lowerPath.startsWith("/api/v1/admin/");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-vantora-host", hostname);

  if (opsHost) {
    if (pathname === "/") {
      const response = NextResponse.redirect(
        new URL("/console", request.url),
        307
      );
      response.headers.set("Accept-CH", "Sec-CH-Prefers-Color-Scheme");
      return response;
    }

    if (MEMBER_ONLY_PREFIXES.some((prefix) => matchesPathPrefix(lowerPath, prefix))) {
      return notFoundResponse();
    }

    requestHeaders.set("x-vantora-portal", "admin");

    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });
    response.headers.set("Accept-CH", "Sec-CH-Prefers-Color-Scheme");
    return response;
  }

  // Non-ops host (production member host or local member dev host)
  const allowLocalOpsPath =
    process.env.NODE_ENV !== "production" &&
    process.env.ALLOW_LOCAL_OPS_PATH === "true" &&
    (hostname === "localhost" || hostname === "127.0.0.1");

  if ((isConsoleOrAdminPath || isAdminApiPath) && !allowLocalOpsPath) {
    return notFoundResponse();
  }

  requestHeaders.set(
    "x-vantora-portal",
    isConsoleOrAdminPath && allowLocalOpsPath ? "admin" : "member"
  );

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("Accept-CH", "Sec-CH-Prefers-Color-Scheme");
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|brand/|icon.png|apple-icon.png).*)",
  ],
};
