import { spawn } from "child_process";
import { promises as fs } from "fs";
import path from "path";

/**
 * Physically invert video 180° (hflip+vflip) for portrait TVs mounted upside-down.
 * No-ops if ffmpeg is missing or BAKE_FLIP=0.
 */
export async function bakeFlip180(filePath: string): Promise<void> {
  if (process.env.BAKE_FLIP === "0") return;

  const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const tmp = path.join(dir, `.flip-${process.pid}-${base}`);

  try {
    // Dense keyframes + Main@L4.0 keeps Smart TV loop/seek reliable.
    await run(ffmpeg, [
      "-y",
      "-i",
      filePath,
      "-vf",
      "hflip,vflip",
      "-c:v",
      "libx264",
      "-profile:v",
      "main",
      "-level",
      "4.0",
      "-pix_fmt",
      "yuv420p",
      "-g",
      "30",
      "-keyint_min",
      "30",
      "-sc_threshold",
      "0",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-an",
      "-movflags",
      "+faststart",
      tmp,
    ]);
    await fs.rename(tmp, filePath);
  } catch (error) {
    try {
      await fs.unlink(tmp);
    } catch {
      // ignore cleanup errors
    }
    // Keep original upright file rather than failing the whole upload.
    console.error("[bake-flip] failed, keeping original:", error);
  }
}

function run(cmd: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (err) => {
      reject(err);
    });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-500)}`));
    });
  });
}
