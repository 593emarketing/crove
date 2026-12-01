import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { getEnabledItems, readPlaylist, writePlaylist } from "@/lib/playlist";
import { resolveScreenId, screenIdFromRequest } from "@/lib/screens";
import {
  normalizeMountRotation,
  normalizeRotation,
  type PlaylistItem,
  type Rotation,
} from "@/lib/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const all = searchParams.get("all") === "1";
  const screenId = screenIdFromRequest(request);
  const playlist = await readPlaylist(screenId);

  if (all) {
    if (!(await isAuthenticated())) {
      return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
    }
    return NextResponse.json({ ...playlist, screenId });
  }

  const items = await getEnabledItems(screenId);
  // Cache-bust query so TV browsers don't keep a stuck immutable media response.
  const bust = encodeURIComponent(playlist.updatedAt || String(Date.now()));
  return NextResponse.json({
    screenId,
    mountRotation: normalizeMountRotation(playlist.mountRotation),
    items: items.map((item) => ({
      id: item.id,
      url: `/api/media/${item.id}?v=${bust}`,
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
    mountRotation?: Rotation;
    items?: Array<{
      id: string;
      enabled?: boolean;
      order?: number;
      rotation?: Rotation;
    }>;
  };

  const screenId = resolveScreenId(body.screen, screenIdFromRequest(request));
  const playlist = await readPlaylist(screenId);

  if (body.mountRotation !== undefined) {
    playlist.mountRotation = normalizeMountRotation(body.mountRotation);
  }

  if (body.items?.length) {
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
  }

  if (body.mountRotation === undefined && !body.items?.length) {
    return NextResponse.json(
      { error: "mountRotation veya items gerekli" },
      { status: 400 },
    );
  }

  await writePlaylist(screenId, playlist);
  return NextResponse.json({ ...playlist, screenId });
}
