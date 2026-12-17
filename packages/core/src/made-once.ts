/**
 * What a build makes from its inputs alone, kept on disk by those inputs:
 * a file per thing made, named for the hash of everything that decides its
 * bytes, so a name never goes stale and nothing needs invalidating. It
 * stands in the cache every CawCo workspace on a machine shares
 * (`XDG_CACHE_HOME`, default `~/.cache`, which a workspace's boundary may
 * write), so a fresh clone starts with what any other one made. A file
 * nothing has read for {@link UNREAD_DAYS} days goes: an edit leaves what
 * was made of the text before it.
 */
import { createHash } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** How long a file nothing reads is kept. Our call: past a fortnight away from a branch; the dashboard's whole graph compiled is some 60 MB, and each edit of a component adds 0.1 MB. */
const UNREAD_DAYS = 14;
const DAY_MS = 86_400_000;

/** The dirs this process has swept: each once, at its first write, when it grows. */
const swept = new Set<string>();

/** Every file of `dir` unread for {@link UNREAD_DAYS} taken away. A read dates its file, so its time is its last read. */
async function sweep(dir: string): Promise<void> {
  if (swept.has(dir)) {
    return;
  }
  swept.add(dir);
  const before = Date.now() - UNREAD_DAYS * DAY_MS;
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    const at = await stat(path).catch(() => null);
    if (at && at.mtimeMs < before) {
      await rm(path, { force: true });
    }
  }
}

/** `bytes` written at `path` whole or not at all: two processes making one thing at once each write their own and rename it there. */
async function keep(
  dir: string,
  path: string,
  bytes: Uint8Array
): Promise<void> {
  const part = `${path}.${crypto.randomUUID()}`;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(part, bytes);
    await rename(part, path);
    await sweep(dir);
  } catch {
    // Not kept: it is made again next time.
    await rm(part, { force: true }).catch(() => undefined);
  }
}

/**
 * What `make` makes from `inputs`, read back when those inputs made it
 * before, under `kind`. `inputs` name all that decides its bytes, the
 * tool's version among them. A cache that can't be read or written is only
 * slower: the thing is made again.
 */
export async function madeOnce(
  kind: string,
  inputs: readonly (string | Uint8Array)[],
  make: () => Promise<Uint8Array>
): Promise<Uint8Array<ArrayBuffer>> {
  const hash = createHash("sha256");
  for (const input of inputs) {
    // Its length first, so no two lists of inputs read as one.
    hash.update(`${input.length}\n`).update(input);
  }
  const dir = join(
    process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"),
    "cawco",
    kind
  );
  const path = join(dir, hash.digest("hex"));
  const kept = await readFile(path).catch(() => null);
  if (kept) {
    const now = new Date();
    utimes(path, now, now).catch(() => undefined);
    return new Uint8Array(kept);
  }
  const bytes = new Uint8Array(await make());
  keep(dir, path, bytes);
  return bytes;
}
