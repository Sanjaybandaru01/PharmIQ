import AsyncStorage from "@react-native-async-storage/async-storage";

export const MOBILE_API_BASE =
  process.env.EXPO_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export async function mobileFetch<T = any>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, ...rest } = options;
  const headers: Record<string, string> = {
    ...(rest.headers as Record<string, string>),
  };

  if (!(rest.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  if (!skipAuth) {
    const token = await AsyncStorage.getItem("pharmiq_mobile_access");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const res = await fetch(`${MOBILE_API_BASE}${path}`, { ...rest, headers });
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const err = await res.json();
      msg = err?.error?.message || err?.detail || msg;
    } catch {}
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}
