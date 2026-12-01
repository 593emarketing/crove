import { promises as fs } from "fs";
import { NextResponse } from "next/server";
import { findItemAnywhere, videoPath } from "@/lib/playlist";
import { readVideoBuffer } from "@/lib/video-bytes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FULL_FILE_MAX = 25 * 1024 * 1024; // kiosk clips fit; full body avoids TV range stalls
const CHUNK = 4 * 1024 * 1024;
const CACHE = "public, max-age=60, must-revalidate";

function headers(extra: Record<string, string> = {}) {
  return {
    "Cache-Control": CACHE,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers":
      "Content-Range, Content-Length, Accept-Ranges",
    ...extra,
  };
}

function fullBody(buffer: Buffer, contentType: string) {
  const body = new Uint8Array(buffer);
  return new NextResponse(body, {
    status: 200,
    headers: headers({
      "Accept-Ranges": "bytes",
      "Content-Length": String(body.byteLength),
      "Content-Type": contentType,
    }),
  });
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
    status: 200,
    headers: headers({
      "Accept-Ranges": "bytes",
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
  let buffer: Buffer;
  try {
    buffer = await readVideoBuffer(file);
  } catch {
    return NextResponse.json({ error: "Dosya yok" }, { status: 404 });
  }

  const size = buffer.length;
  const contentType = found.item.mimeType || "video/mp4";

  // Small kiosk files: always full 200. Partial/chunked ranges freeze many TVs on loop.
  if (size <= FULL_FILE_MAX) {
    return fullBody(buffer, contentType);
  }

  const range = request.headers.get("range");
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

    const slice = new Uint8Array(buffer.subarray(start, end + 1));
    return new NextResponse(slice, {
      status: 206,
      headers: headers({
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(slice.byteLength),
        "Content-Type": contentType,
      }),
    });
  }

  return fullBody(buffer, contentType);
}
