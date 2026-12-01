import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { VIDEOS_DIR } from "@/lib/paths";
import { cacheMediaItem, removeCachedMedia } from "@/lib/media-cache";
import {
  isFileUsedElsewhere,
  readPlaylist,
  videoPath,
  writePlaylist,
} from "@/lib/playlist";
import { defaultScreenId, resolveScreenId } from "@/lib/screens";
import type { PlaylistItem } from "@/lib/types";
import { bakeFlip180 } from "@/lib/bake-flip";
import { invalidateVideoBuffer } from "@/lib/video-bytes";

const ALLOWED = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
]);

export async function POST(request: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  const form = await request.formData();
  const file = form.get("file");
  const screenId = resolveScreenId(
    typeof form.get("screen") === "string" ? String(form.get("screen")) : null,
    defaultScreenId(),
  );

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Dosya gerekli" }, { status: 400 });
  }

  const mimeType = file.type || "video/mp4";
  if (!ALLOWED.has(mimeType) && !file.name.match(/\.(mp4|webm|mov|m4v)$/i)) {
    return NextResponse.json(
      { error: "Sadece mp4, webm, mov desteklenir" },
      { status: 400 },
    );
  }

  const id = randomUUID();
  // Always store as mp4 after bake-flip re-encode.
  const filename = `${id}.mp4`;
  const target = videoPath(filename);
  const buffer = Buffer.from(await file.arrayBuffer());

  await fs.mkdir(VIDEOS_DIR, { recursive: true });
  await fs.writeFile(target, buffer);
  // Portrait TVs are physically inverted — bake 180° into every new upload.
  // Pass skipBake=1 only for already-flipped repair uploads.
  const skipBake =
    form.get("skipBake") === "1" || form.get("skipBake") === "true";
  if (!skipBake) {
    await bakeFlip180(target);
  }

  let size = buffer.length;
  try {
    size = (await fs.stat(target)).size;
  } catch {
    // keep original size estimate
  }
  invalidateVideoBuffer(target);

  const playlist = await readPlaylist(screenId);
  const item: PlaylistItem = {
    id,
    filename,
    originalName: file.name,
    mimeType: "video/mp4",
    size,
    enabled: true,
    order: playlist.items.length,
    rotation: 0,
    createdAt: new Date().toISOString(),
  };

  playlist.items.push(item);
  await writePlaylist(screenId, playlist);
  cacheMediaItem(screenId, item);

  return NextResponse.json({ ...item, screenId }, { status: 201 });
}

export async function DELETE(request: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const screenId = resolveScreenId(searchParams.get("screen"), defaultScreenId());
  if (!id) {
    return NextResponse.json({ error: "id gerekli" }, { status: 400 });
  }

  const playlist = await readPlaylist(screenId);
  const item = playlist.items.find((entry) => entry.id === id);
  if (!item) {
    return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
  }

  playlist.items = playlist.items
    .filter((entry) => entry.id !== id)
    .map((entry, index) => ({ ...entry, order: index }));

  await writePlaylist(screenId, playlist);
  removeCachedMedia(id);

  const shared = await isFileUsedElsewhere(item.filename, screenId, id);
  if (!shared) {
    const file = videoPath(item.filename);
    invalidateVideoBuffer(file);
    try {
      await fs.unlink(file);
    } catch {
      // file may already be gone
    }
  }

  return NextResponse.json({ ok: true });
}
