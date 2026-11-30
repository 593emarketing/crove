import path from "path";
import type { ScreenId } from "./screens";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
export const VIDEOS_DIR = path.join(DATA_DIR, "videos");

export function playlistPath(screenId: ScreenId): string {
  return path.join(DATA_DIR, `playlist-${screenId}.json`);
}

/** Legacy single playlist (migrated to screen 1 on first read). */
export const LEGACY_PLAYLIST_PATH = path.join(DATA_DIR, "playlist.json");
