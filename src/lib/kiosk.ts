import { promises as fs } from "fs";
import path from "path";
import { DATA_DIR } from "./paths";
import { writeFileAtomic } from "./atomic-write";
import type { ScreenId } from "./screens";

export type KioskState = {
  /** Global bump — all TVs reload */
  token: string;
  /** Per-screen bump */
  byScreen: Partial<Record<ScreenId, string>>;
};

const KIOSK_PATH = path.join(DATA_DIR, "kiosk.json");
let lastKnown: KioskState | null = null;

function emptyState(): KioskState {
  return { token: new Date().toISOString(), byScreen: {} };
}

export async function readKiosk(): Promise<KioskState> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const raw = await fs.readFile(KIOSK_PATH, "utf8");
    const parsed = JSON.parse(raw) as KioskState;
    lastKnown = {
      token: parsed.token || emptyState().token,
      byScreen: parsed.byScreen || {},
    };
    return lastKnown;
  } catch (error) {
    // Only initialise when the file is truly missing. A parse error from a
    // racing read must not mint a new token (that reloads every TV).
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return lastKnown ?? emptyState();
    }
    const state = emptyState();
    await writeKiosk(state);
    return state;
  }
}

export async function writeKiosk(state: KioskState) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  lastKnown = state;
  await writeFileAtomic(KIOSK_PATH, JSON.stringify(state, null, 2));
}

/** Effective reload token for a screen (screen-specific wins if newer bump). */
export function screenReloadToken(state: KioskState, screenId: ScreenId) {
  const local = state.byScreen?.[screenId];
  return local ? `${state.token}|${local}` : state.token;
}

export async function bumpReload(screenId?: ScreenId | "all") {
  const state = await readKiosk();
  const now = new Date().toISOString();
  if (!screenId || screenId === "all") {
    state.token = now;
  } else {
    state.byScreen = { ...state.byScreen, [screenId]: now };
  }
  await writeKiosk(state);
  return state;
}
