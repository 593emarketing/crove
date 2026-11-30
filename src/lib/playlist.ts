import { promises as fs } from "fs";
import path from "path";
import { DATA_DIR, PLAYLIST_PATH, VIDEOS_DIR } from "./paths";
import type { Playlist, PlaylistItem } from "./types";

async function ensureDirs() {
  await fs.mkdir(VIDEOS_DIR, { recursive: true });
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function readPlaylist(): Promise<Playlist> {
  await ensureDirs();
  try {
    const raw = await fs.readFile(PLAYLIST_PATH, "utf8");
    return JSON.parse(raw) as Playlist;
  } catch {
    const empty: Playlist = { items: [], updatedAt: new Date().toISOString() };
    await writePlaylist(empty);
    return empty;
  }
}

export async function writePlaylist(playlist: Playlist): Promise<void> {
  await ensureDirs();
  playlist.updatedAt = new Date().toISOString();
  await fs.writeFile(PLAYLIST_PATH, JSON.stringify(playlist, null, 2), "utf8");
}

export async function getEnabledItems(): Promise<PlaylistItem[]> {
  const playlist = await readPlaylist();
  return playlist.items
    .filter((item) => item.enabled)
    .sort((a, b) => a.order - b.order);
}

export function videoPath(filename: string): string {
  return path.join(VIDEOS_DIR, filename);
}
