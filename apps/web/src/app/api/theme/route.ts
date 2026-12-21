import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const theme =
    typeof payload === "object" &&
    payload !== null &&
    "theme" in payload &&
    typeof (payload as { theme: unknown }).theme === "string"
      ? (payload as { theme: string }).theme
      : null;

  if (theme !== "dark" && theme !== "light" && theme !== "system") {
    return NextResponse.json(
      { error: "theme must be 'dark', 'light', or 'system'" },
      { status: 400 }
    );
  }

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const isHttps =
    forwardedProto === "https" || request.nextUrl.protocol === "https:";

  const response = NextResponse.json(
    { theme },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  if (theme === "system") {
    response.cookies.set("vantora_theme", "", {
      path: "/",
      sameSite: "lax",
      secure: isHttps,
      maxAge: 0,
      httpOnly: false,
    });
  } else {
    response.cookies.set("vantora_theme", theme, {
      path: "/",
      sameSite: "lax",
      secure: isHttps,
      maxAge: 31536000,
      httpOnly: false,
    });
  }

  return response;
}
