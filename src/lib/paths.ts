import path from "path";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
export const VIDEOS_DIR = path.join(DATA_DIR, "videos");
export const PLAYLIST_PATH = path.join(DATA_DIR, "playlist.json");
