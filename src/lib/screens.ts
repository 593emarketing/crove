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
