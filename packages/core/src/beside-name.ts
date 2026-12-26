/** The name of what stands beside a file or folder for a while, made of that one's own: as long a name as its may be. */
import { createHash } from "node:crypto";

/** How many bytes an entry's name may take (NAME_MAX, on Linux and APFS). */
export const NAME_BYTES = 255;

/** `.<name><mark>`, or, where that is longer than a name may be, the hash of `name` in its place: the same for the same `name` and `mark`. */
export const besideName = (name: string, mark: string): string => {
  const whole = `.${name}${mark}`;
  return Buffer.byteLength(whole) <= NAME_BYTES
    ? whole
    : // By its letters as they are held, so that two names with bytes no letter stands for are two.
      `.${createHash("sha256").update(Buffer.from(name, "utf16le")).digest("hex")}${mark}`;
};
