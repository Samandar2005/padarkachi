import { readFile } from "node:fs/promises";
import path from "node:path";

export type PictureName =
  | "salom"
  | "qabul"
  | "tolov"
  | "kuryer"
  | "yetkazildi"
  | "bekor";

/**
 * A picture of the bot, or `logo` for its profile photo. Null when it is not
 * there: the bot then does without it.
 */
export async function readPicture(
  name: PictureName | "logo",
): Promise<Buffer | null> {
  try {
    return await readFile(
      path.join(
        // Without the comment the build would copy the whole project.
        /* turbopackIgnore: true */ process.cwd(),
        "public",
        "bot",
        `${name}.jpg`,
      ),
    );
  } catch {
    return null;
  }
}
