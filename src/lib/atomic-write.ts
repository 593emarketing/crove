import { promises as fs } from "fs";

/** Write via temp file + rename so concurrent readers never see partial JSON. */
export async function writeFileAtomic(target: string, data: string) {
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data, "utf8");
  await fs.rename(tmp, target);
}
