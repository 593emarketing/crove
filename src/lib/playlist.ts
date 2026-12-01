import { promises as fs } from "fs";
import path from "path";
import {
  DATA_DIR,
  LEGACY_PLAYLIST_PATH,
  VIDEOS_DIR,
  playlistPath,
} from "./paths";
import {
  cacheMediaItems,
  getCachedMedia,
  invalidateMedia,
  removeCachedMedia,
} from "./media-cache";
import { writeFileAtomic } from "./atomic-write";
import { SCREENS, type ScreenId } from "./screens";
import {
  normalizeMountRotation,
  normalizeRotation,
  type Playlist,
  type PlaylistItem,
} from "./types";

const lastGood = new Map<ScreenId, Playlist>();

async function ensureDirs() {
  await fs.mkdir(VIDEOS_DIR, { recursive: true });
  await fs.mkdir(DATA_DIR, { recursive: true });
}

function emptyPlaylist(): Playlist {
  return {
    items: [],
    mountRotation: 0,
    updatedAt: new Date().toISOString(),
  };
}

function normalizePlaylist(parsed: Playlist): Playlist {
  return {
    ...parsed,
    mountRotation: normalizeMountRotation(parsed.mountRotation),
    items: (parsed.items || []).map((item) => ({
      ...item,
      rotation: normalizeRotation(item.rotation),
    })),
  };
}

export async function readPlaylist(screenId: ScreenId): Promise<Playlist> {
  await ensureDirs();
  const target = playlistPath(screenId);

  try {
    const raw = await fs.readFile(target, "utf8");
    const parsed = normalizePlaylist(JSON.parse(raw) as Playlist);
    lastGood.set(screenId, structuredClone(parsed));
    return parsed;
  } catch (error) {
    // Never overwrite an existing playlist because of a transient read/parse error.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      const last = lastGood.get(screenId);
      if (last) return structuredClone(last);
      return emptyPlaylist(); // do not persist; the file may be fine
    }
    if (screenId === "1") {
      try {
        const legacy = await fs.readFile(LEGACY_PLAYLIST_PATH, "utf8");
        const parsed = normalizePlaylist(JSON.parse(legacy) as Playlist);
        await writePlaylist(screenId, parsed);
        return parsed;
      } catch {
        // no legacy
      }
    }
    const empty = emptyPlaylist();
    await writePlaylist(screenId, empty);
    return empty;
  }
}

export async function writePlaylist(
  screenId: ScreenId,
  playlist: Playlist,
): Promise<void> {
  await ensureDirs();
  playlist.updatedAt = new Date().toISOString();
  await writeFileAtomic(playlistPath(screenId), JSON.stringify(playlist, null, 2));
  lastGood.set(screenId, structuredClone(playlist));
  cacheMediaItems(screenId, playlist.items);
}

export async function getEnabledItems(screenId: ScreenId): Promise<PlaylistItem[]> {
  const playlist = await readPlaylist(screenId);
  cacheMediaItems(screenId, playlist.items);
  return playlist.items
    .filter((item) => item.enabled)
    .sort((a, b) => a.order - b.order);
}

export async function findItemAnywhere(
  id: string,
): Promise<{ screenId: ScreenId; item: PlaylistItem } | null> {
  const cached = getCachedMedia(id);
  if (cached) return cached;

  for (const screen of SCREENS) {
    const playlist = await readPlaylist(screen.id);
    cacheMediaItems(screen.id, playlist.items);
    const item = playlist.items.find((entry) => entry.id === id);
    if (item) return { screenId: screen.id, item };
  }
  return null;
}

export { invalidateMedia, removeCachedMedia };

export async function isFileUsedElsewhere(
  filename: string,
  exceptScreen: ScreenId,
  exceptId: string,
): Promise<boolean> {
  for (const screen of SCREENS) {
    const playlist = await readPlaylist(screen.id);
    const used = playlist.items.some(
      (entry) =>
        entry.filename === filename &&
        !(screen.id === exceptScreen && entry.id === exceptId),
    );
    if (used) return true;
  }
  return false;
}

export function videoPath(filename: string): string {
  return path.join(VIDEOS_DIR, filename);
}
