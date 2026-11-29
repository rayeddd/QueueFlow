import "server-only";

export function isAllowedAiCorsOrigin(origin: string | null): boolean {
  if (!origin) return false;
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    return true;
  }
  if (process.env.NODE_ENV !== "production") {
    return origin === "http://localhost:5173" || origin === "http://localhost:4173";
  }
  return false;
}

export function getAiCorsHeaders(
  origin: string | null,
  methods = "POST, OPTIONS"
): Record<string, string> {
  if (isAllowedAiCorsOrigin(origin)) {
    return {
      "Access-Control-Allow-Origin": origin!,
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
  }
  return {
    Vary: "Origin",
  };
}

