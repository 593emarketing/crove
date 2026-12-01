import { createReadStream, promises as fs } from "fs";
import { Readable } from "stream";
import { NextResponse } from "next/server";
import { findItemAnywhere, videoPath } from "@/lib/playlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHUNK = 4 * 1024 * 1024; // 4MB — fewer round-trips on TV browsers
const CACHE =
  "public, max-age=31536000, immutable";

function headers(extra: Record<string, string> = {}) {
  return {
    "Accept-Ranges": "bytes",
    "Cache-Control": CACHE,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
    ...extra,
  };
}

export async function HEAD(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const found = await findItemAnywhere(id);
  if (!found) return new NextResponse(null, { status: 404 });

  const file = videoPath(found.item.filename);
  let stat;
  try {
    stat = await fs.stat(file);
  } catch {
    return new NextResponse(null, { status: 404 });
  }

  return new NextResponse(null, {
    headers: headers({
      "Content-Length": String(stat.size),
      "Content-Type": found.item.mimeType || "video/mp4",
    }),
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const found = await findItemAnywhere(id);

  if (!found) {
    return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
  }

  const file = videoPath(found.item.filename);
  let stat;
  try {
    stat = await fs.stat(file);
  } catch {
    return NextResponse.json({ error: "Dosya yok" }, { status: 404 });
  }

  const size = stat.size;
  const range = request.headers.get("range");
  const contentType = found.item.mimeType || "video/mp4";
  const streamOpts = { highWaterMark: 1024 * 1024 };

  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) {
      return new NextResponse(null, { status: 416 });
    }

    const start = Number(match[1]);
    const end = match[2]
      ? Number(match[2])
      : Math.min(start + CHUNK - 1, size - 1);

    if (Number.isNaN(start) || start >= size || end >= size || start > end) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }

    const stream = createReadStream(file, { ...streamOpts, start, end });
    const webStream = Readable.toWeb(stream) as ReadableStream;

    return new NextResponse(webStream, {
      status: 206,
      headers: headers({
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
        "Content-Type": contentType,
      }),
    });
  }

  const stream = createReadStream(file, streamOpts);
  const webStream = Readable.toWeb(stream) as ReadableStream;

  return new NextResponse(webStream, {
    headers: headers({
      "Content-Length": String(size),
      "Content-Type": contentType,
    }),
  });
}
