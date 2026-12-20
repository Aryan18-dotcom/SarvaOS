const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4300/api/v1";

export async function api<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const payload = await response.json();
  const isWrapped =
    typeof payload === "object" && payload !== null && "success" in payload;

  if (!response.ok || (isWrapped && !payload.success)) {
    throw new Error(payload?.message || "Request failed");
  }

  return (isWrapped && "data" in payload ? payload.data : payload) as T;
}