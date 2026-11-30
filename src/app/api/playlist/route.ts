import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { getEnabledItems, readPlaylist, writePlaylist } from "@/lib/playlist";
import { defaultScreenId, resolveScreenId } from "@/lib/screens";
import {
  normalizeRotation,
  type PlaylistItem,
  type Rotation,
} from "@/lib/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const all = searchParams.get("all") === "1";
  const screenId = resolveScreenId(searchParams.get("screen"), defaultScreenId());

  if (all) {
    if (!(await isAuthenticated())) {
      return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
    }
    const playlist = await readPlaylist(screenId);
    return NextResponse.json({ ...playlist, screenId });
  }

  const items = await getEnabledItems(screenId);
  return NextResponse.json({
    screenId,
    items: items.map((item) => ({
      id: item.id,
      url: `/api/media/${item.id}`,
      originalName: item.originalName,
      mimeType: item.mimeType,
      rotation: normalizeRotation(item.rotation),
    })),
  });
}

export async function PATCH(request: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  const body = (await request.json()) as {
    screen?: string;
    items?: Array<{
      id: string;
      enabled?: boolean;
      order?: number;
      rotation?: Rotation;
    }>;
  };

  if (!body.items?.length) {
    return NextResponse.json({ error: "items gerekli" }, { status: 400 });
  }

  const screenId = resolveScreenId(body.screen, defaultScreenId());
  const playlist = await readPlaylist(screenId);
  const byId = new Map(playlist.items.map((item) => [item.id, item]));

  for (const patch of body.items) {
    const item = byId.get(patch.id);
    if (!item) continue;
    if (typeof patch.enabled === "boolean") item.enabled = patch.enabled;
    if (typeof patch.order === "number") item.order = patch.order;
    if (patch.rotation !== undefined) {
      item.rotation = normalizeRotation(patch.rotation);
    }
    if (item.rotation === undefined) item.rotation = 0;
  }

  playlist.items = Array.from(byId.values()).sort((a, b) => a.order - b.order);
  playlist.items.forEach((item: PlaylistItem, index) => {
    item.order = index;
  });

  await writePlaylist(screenId, playlist);
  return NextResponse.json({ ...playlist, screenId });
}
