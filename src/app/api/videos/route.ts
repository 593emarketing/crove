import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { VIDEOS_DIR } from "@/lib/paths";
import { readPlaylist, writePlaylist, videoPath } from "@/lib/playlist";
import type { PlaylistItem } from "@/lib/types";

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
  const ext = path.extname(file.name) || ".mp4";
  const filename = `${id}${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  await fs.mkdir(VIDEOS_DIR, { recursive: true });
  await fs.writeFile(videoPath(filename), buffer);

  const playlist = await readPlaylist();
  const item: PlaylistItem = {
    id,
    filename,
    originalName: file.name,
    mimeType,
    size: buffer.length,
    enabled: true,
    order: playlist.items.length,
    createdAt: new Date().toISOString(),
  };

  playlist.items.push(item);
  await writePlaylist(playlist);

  return NextResponse.json(item, { status: 201 });
}

export async function DELETE(request: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id gerekli" }, { status: 400 });
  }

  const playlist = await readPlaylist();
  const item = playlist.items.find((entry) => entry.id === id);
  if (!item) {
    return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
  }

  playlist.items = playlist.items
    .filter((entry) => entry.id !== id)
    .map((entry, index) => ({ ...entry, order: index }));

  await writePlaylist(playlist);

  try {
    await fs.unlink(videoPath(item.filename));
  } catch {
    // file may already be gone
  }

  return NextResponse.json({ ok: true });
}
