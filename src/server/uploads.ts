import { randomUUID } from "node:crypto";
import { access, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { getEnv } from "@/env";

// Uploaded photos on disk. They cannot live in `public/`: `next start` serves
// only the files that were there during the build.

const URL_PREFIX = "/rasm/";
/** Only names the server made itself, so a name can never lead elsewhere. */
const FILE_NAME = /^[0-9a-f]{32}(-foto)?\.webp$/;

/** Without the comment the build would copy the whole project as a dependency. */
const uploadDir = () =>
  path.resolve(/* turbopackIgnore: true */ process.cwd(), getEnv().UPLOAD_DIR);

const filePath = (name: string) =>
  path.join(/* turbopackIgnore: true */ uploadDir(), name);

const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** Null for a wrong name and for a file that is not there. */
export async function readUpload(
  name: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!FILE_NAME.test(name)) return null;
  try {
    return await readFile(filePath(name));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Whether a path from a form is one that `saveUpload` answered with. */
export async function isUploaded(urlPath: string): Promise<boolean> {
  if (!urlPath.startsWith(URL_PREFIX)) return false;
  const name = urlPath.slice(URL_PREFIX.length);
  return FILE_NAME.test(name) && (await exists(filePath(name)));
}

/**
 * Stores a file under a name made from its content, and returns its URL path.
 * It appears under that name only when it is complete.
 */
export async function saveUpload(name: string, data: Buffer): Promise<string> {
  if (!FILE_NAME.test(name)) throw new Error(`Bad upload name: ${name}`);
  const target = filePath(name);
  const urlPath = URL_PREFIX + name;
  // The same name means the same content.
  if (await exists(target)) return urlPath;

  await mkdir(uploadDir(), { recursive: true });
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    const file = await open(temporary, "wx");
    try {
      await file.writeFile(data);
      // Otherwise a power cut could leave an empty file under the final name.
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    // Windows refuses to replace a file that a parallel upload of the same
    // photo has just put there and somebody is reading.
    if (!(await exists(target))) throw error;
  }
  return urlPath;
}
