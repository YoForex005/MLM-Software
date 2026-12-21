import { NextRequest, NextResponse } from "next/server";

function getHostname(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-host");
  const rawHost = (forwarded?.split(",")[0] ?? request.headers.get("host") ?? "")
    .trim()
    .toLowerCase();
  if (rawHost.startsWith("[")) {
    const endIdx = rawHost.indexOf("]");
    return endIdx === -1 ? rawHost : rawHost.slice(0, endIdx + 1);
  }
  return rawHost.split(":")[0] ?? "";
}

function isOpsHostname(hostname: string): boolean {
  if (hostname.startsWith("ops.")) {
    return true;
  }
  const appDomain = (process.env.APP_DOMAIN ?? "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");
  if (appDomain && hostname === `ops.${appDomain}`) {
    return true;
  }
  return false;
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
    requestHeaders.set("x-vantora-portal", "admin");

    if (pathname === "/") {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = "/console";
      const response = NextResponse.rewrite(rewriteUrl, {
        request: { headers: requestHeaders },
      });
      response.headers.set("Accept-CH", "Sec-CH-Prefers-Color-Scheme");
      return response;
    }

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
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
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
