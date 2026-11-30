export const SCREENS = [
  { id: "1", label: "TV 1", port: 3010 },
  { id: "2", label: "TV 2", port: 3011 },
] as const;

export type ScreenId = (typeof SCREENS)[number]["id"];

export function isScreenId(value: string | null | undefined): value is ScreenId {
  return value === "1" || value === "2";
}

export function resolveScreenId(
  value?: string | null,
  fallback?: string | null,
): ScreenId {
  if (isScreenId(value)) return value;
  if (isScreenId(fallback)) return fallback;
  return "1";
}

export function defaultScreenId(): ScreenId {
  return resolveScreenId(process.env.SCREEN_ID);
}

/** Map published host port → screen (3010→1, 3011→2). */
export function screenIdFromPort(port: string | number | null | undefined): ScreenId | null {
  const value = String(port || "").trim();
  if (value === "3010") return "1";
  if (value === "3011") return "2";
  return null;
}

function portFromHostHeader(host: string): string | null {
  if (!host) return null;
  // strip IPv6 brackets if present
  const cleaned = host.trim().replace(/^\[|\]$/g, "");
  const idx = cleaned.lastIndexOf(":");
  if (idx === -1) return null;
  const maybePort = cleaned.slice(idx + 1);
  return /^\d+$/.test(maybePort) ? maybePort : null;
}

/**
 * Prefer query/path, then public publish ports (3010/3011).
 * Ignore internal container port 3000 from x-forwarded-port.
 */
export function screenIdFromRequest(request: Request, pathScreen?: string | null): ScreenId {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("screen");
  if (isScreenId(fromQuery)) return fromQuery;
  if (isScreenId(pathScreen)) return pathScreen;

  const host =
    request.headers.get("host") ||
    request.headers.get("x-forwarded-host") ||
    "";
  const hostPort = portFromHostHeader(host);
  const forwardedPort = request.headers.get("x-forwarded-port");

  // Only trust forwarded port when it is one of our public TV ports.
  const publicForwarded = screenIdFromPort(forwardedPort);
  const fromHost = screenIdFromPort(hostPort);

  return publicForwarded ?? fromHost ?? defaultScreenId();
}
