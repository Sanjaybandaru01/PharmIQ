export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export interface ApiErrorPayload {
  code?: string;
  message?: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: any;

  constructor(status: number, code: string, message: string, details?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredTokens(): { access: string | null; refresh: string | null } {
  if (typeof window === "undefined") return { access: null, refresh: null };
  return {
    access: localStorage.getItem("pharmiq_access_token"),
    refresh: localStorage.getItem("pharmiq_refresh_token"),
  };
}

export function setStoredTokens(access: string, refresh: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem("pharmiq_access_token", access);
  localStorage.setItem("pharmiq_refresh_token", refresh);
}

export function clearStoredTokens() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("pharmiq_access_token");
  localStorage.removeItem("pharmiq_refresh_token");
  localStorage.removeItem("pharmiq_user");
}

async function tryRefreshToken(): Promise<string | null> {
  const { refresh } = getStoredTokens();
  if (!refresh) return null;
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    if (!res.ok) {
      clearStoredTokens();
      return null;
    }
    const data = await res.json();
    setStoredTokens(data.access_token, data.refresh_token);
    localStorage.setItem("pharmiq_user", JSON.stringify(data.user));
    return data.access_token;
  } catch {
    return null;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, ...fetchOpts } = options;
  const headers = new Headers(fetchOpts.headers || {});
  if (!(fetchOpts.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!skipAuth) {
    const { access } = getStoredTokens();
    if (access) {
      headers.set("Authorization", `Bearer ${access}`);
    }
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { cache: "no-store", ...fetchOpts, headers });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Connection problem. Please try again.");
  }
  if (res.status === 401 && !skipAuth) {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      headers.set("Authorization", `Bearer ${newAccess}`);
      try {
        res = await fetch(`${API_BASE}${path}`, { cache: "no-store", ...fetchOpts, headers });
      } catch {
        throw new ApiError(0, "NETWORK_ERROR", "Connection problem. Please try again.");
      }
    }
  }

  if (!res.ok) {
    let code = "REQUEST_FAILED";
    let message = `Request failed with status ${res.status}`;
    let details: any = undefined;
    try {
      const errBody = await res.json();
      if (errBody?.error) {
        code = errBody.error.code || code;
        message = errBody.error.message || message;
        details = errBody.error.diagnostics || errBody.error.details || errBody.error;
      } else if (errBody?.detail) {
        message = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail);
        details = errBody.detail;
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, code, message, details);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}
