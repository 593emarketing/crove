import { createReadStream, promises as fs } from "fs";
import { Readable } from "stream";
import { NextResponse } from "next/server";
import { readPlaylist, videoPath } from "@/lib/playlist";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const playlist = await readPlaylist();
  const item = playlist.items.find((entry) => entry.id === id);

  if (!item) {
    return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
  }

  const file = videoPath(item.filename);
  let stat;
  try {
    stat = await fs.stat(file);
  } catch {
    return NextResponse.json({ error: "Dosya yok" }, { status: 404 });
  }

  const size = stat.size;
  const range = request.headers.get("range");

  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) {
      return new NextResponse(null, { status: 416 });
    }

    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : Math.min(start + 1024 * 1024 - 1, size - 1);

    if (start >= size || end >= size) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }

    const stream = createReadStream(file, { start, end });
    const webStream = Readable.toWeb(stream) as ReadableStream;

    return new NextResponse(webStream, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
        "Content-Type": item.mimeType || "video/mp4",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  const stream = createReadStream(file);
  const webStream = Readable.toWeb(stream) as ReadableStream;

  return new NextResponse(webStream, {
    headers: {
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Content-Type": item.mimeType || "video/mp4",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
