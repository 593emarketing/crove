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

/** Browser: map published host port → screen (3010→1, 3011→2). */
export function screenIdFromPort(port: string | number | null | undefined): ScreenId | null {
  const value = String(port || "");
  if (value === "3010") return "1";
  if (value === "3011") return "2";
  return null;
}
