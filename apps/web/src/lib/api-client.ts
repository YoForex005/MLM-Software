export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type ApiFetchInit = RequestInit & {
  json?: unknown;
  skipAuthRefresh?: boolean;
};

type RefreshChannelMessage = {
  scope: "member" | "admin";
  status: "started" | "succeeded" | "failed";
};

const REFRESH_CHANNEL_NAME = "vnt-auth-refresh";
const inFlightRefresh: Record<"member" | "admin", Promise<boolean> | null> = {
  member: null,
  admin: null,
};

function isAuthEndpoint(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.includes("/auth/refresh") ||
    lower.includes("/auth/login") ||
    lower.includes("/auth/signin") ||
    lower.includes("/auth/signup") ||
    lower.includes("/auth/register") ||
    lower.includes("/auth/legacy-setup") ||
    lower.includes("/auth/impersonation/exchange") ||
    lower.includes("/auth/impersonate/exchange")
  );
}

function getRefreshScope(path: string): "member" | "admin" {
  const lower = path.toLowerCase();
  if (lower.startsWith("/api/v1/admin")) {
    return "admin";
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const pathname = window.location.pathname.toLowerCase();
    if (
      host.startsWith("ops.") ||
      host.includes(".admin.") ||
      pathname === "/console" ||
      pathname.startsWith("/console/")
    ) {
      return "admin";
    }
  }
  return "member";
}

function getRefreshUrl(scope: "member" | "admin"): string {
  return scope === "admin"
    ? "/api/v1/admin/auth/refresh"
    : "/api/v1/auth/refresh";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function postChannelMessage(message: RefreshChannelMessage): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return;
  }
  try {
    const channel = new BroadcastChannel(REFRESH_CHANNEL_NAME);
    channel.postMessage(message);
    channel.close();
  } catch {
    // BroadcastChannel unavailable or blocked; fall back to tab-local mutex.
  }
}

async function performRefreshRequest(scope: "member" | "admin"): Promise<boolean> {
  const url = getRefreshUrl(scope);
  postChannelMessage({ scope, status: "started" });

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
        },
      });

      if (response.ok) {
        postChannelMessage({ scope, status: "succeeded" });
        return true;
      }

      if (response.status === 409 && attempt === 0) {
        let code: string | undefined;
        try {
          const data = (await response.json()) as { code?: unknown; error?: unknown };
          if (typeof data.code === "string") code = data.code;
        } catch {
          // ignore parse error
        }
        if (code === "REFRESH_IN_PROGRESS" || !code) {
          await sleep(300);
          continue;
        }
      }

      postChannelMessage({ scope, status: "failed" });
      return false;
    }

    postChannelMessage({ scope, status: "failed" });
    return false;
  } catch {
    postChannelMessage({ scope, status: "failed" });
    return false;
  }
}

async function refreshSessionSingleFlight(
  scope: "member" | "admin"
): Promise<boolean> {
  if (typeof window === "undefined") {
    return false;
  }

  const existing = inFlightRefresh[scope];
  if (existing) {
    return existing;
  }

  const promise = performRefreshRequest(scope).finally(() => {
    if (inFlightRefresh[scope] === promise) {
      inFlightRefresh[scope] = null;
    }
  });

  inFlightRefresh[scope] = promise;
  return promise;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const contentType = response.headers.get("content-type") ?? "";
  let message = `Request failed (${response.status})`;
  let code: string | undefined;
  let details: unknown;

  if (contentType.includes("application/json")) {
    try {
      const body = (await response.json()) as Record<string, unknown>;
      if (typeof body.message === "string" && body.message.trim().length > 0) {
        message = body.message;
      } else if (
        typeof body.error === "string" &&
        body.error.trim().length > 0
      ) {
        message = body.error;
      } else if (
        typeof body.error === "object" &&
        body.error !== null &&
        "message" in body.error &&
        typeof (body.error as { message: unknown }).message === "string"
      ) {
        message = (body.error as { message: string }).message;
      }

      if (typeof body.code === "string") {
        code = body.code;
      } else if (
        typeof body.error === "object" &&
        body.error !== null &&
        "code" in body.error &&
        typeof (body.error as { code: unknown }).code === "string"
      ) {
        code = (body.error as { code: string }).code;
      }

      if ("details" in body) {
        details = body.details;
      } else if (
        typeof body.error === "object" &&
        body.error !== null &&
        "details" in body.error
      ) {
        details = (body.error as { details: unknown }).details;
      }
    } catch {
      // keep default message
    }
  } else {
    try {
      const text = await response.text();
      if (text.trim().length > 0 && text.trim().length <= 300) {
        message = text.trim();
      }
    } catch {
      // keep default message
    }
  }

  return new ApiError(message, response.status, code, details);
}

export async function apiFetch<T = unknown>(
  path: string,
  init: ApiFetchInit = {}
): Promise<T> {
  const { json, skipAuthRefresh = false, headers: initHeaders, body: initBody, ...rest } = init;

  const headers = new Headers(initHeaders);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  let body: BodyInit | undefined = initBody ?? undefined;
  if (json !== undefined) {
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    body = JSON.stringify(json);
  }

  const response = await fetch(path, {
    ...rest,
    headers,
    body,
    credentials: "include",
  });

  if (
    response.status === 401 &&
    !skipAuthRefresh &&
    !isAuthEndpoint(path) &&
    typeof window !== "undefined"
  ) {
    const scope = getRefreshScope(path);
    const refreshed = await refreshSessionSingleFlight(scope);
    if (refreshed) {
      return apiFetch<T>(path, { ...init, skipAuthRefresh: true });
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentLength = response.headers.get("content-length");
  if (contentLength === "0") {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return (await response.json()) as T;
  }

  return (await response.text()) as unknown as T;
}
