import { promises as fs } from "fs";

type CachedFile = {
  path: string;
  mtimeMs: number;
  size: number;
  buffer: Buffer;
};

const fileCache = new Map<string, CachedFile>();
const MAX_CACHE_BYTES = 80 * 1024 * 1024;

function cacheTotalBytes() {
  let total = 0;
  for (const entry of fileCache.values()) total += entry.size;
  return total;
}

/** Read video into memory so Range responses keep a real Content-Length (TV-safe). */
export async function readVideoBuffer(filePath: string): Promise<Buffer> {
  const stat = await fs.stat(filePath);
  const cached = fileCache.get(filePath);
  if (
    cached &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.size === stat.size
  ) {
    return cached.buffer;
  }

  const buffer = await fs.readFile(filePath);

  while (
    cacheTotalBytes() + buffer.length > MAX_CACHE_BYTES &&
    fileCache.size > 0
  ) {
    const oldest = fileCache.keys().next().value;
    if (!oldest) break;
    fileCache.delete(oldest);
  }

  fileCache.set(filePath, {
    path: filePath,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    buffer,
  });

  return buffer;
}

export function invalidateVideoBuffer(filePath?: string) {
  if (filePath) fileCache.delete(filePath);
  else fileCache.clear();
}
