import type { PlaylistItem } from "./types";
import type { ScreenId } from "./screens";

type MediaEntry = {
  screenId: ScreenId;
  item: PlaylistItem;
};

const byId = new Map<string, MediaEntry>();

export function cacheMediaItem(screenId: ScreenId, item: PlaylistItem) {
  byId.set(item.id, { screenId, item });
}

export function cacheMediaItems(screenId: ScreenId, items: PlaylistItem[]) {
  for (const item of items) cacheMediaItem(screenId, item);
}

export function getCachedMedia(id: string): MediaEntry | null {
  return byId.get(id) || null;
}

export function invalidateMedia(id?: string) {
  if (id) byId.delete(id);
  else byId.clear();
}

export function removeCachedMedia(id: string) {
  byId.delete(id);
}
