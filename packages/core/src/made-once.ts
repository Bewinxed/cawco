/**
 * What a build makes from its inputs alone, kept on disk by those inputs:
 * a file per thing made, named for the hash of everything that decides its
 * bytes, so a name never goes stale and nothing needs invalidating.
 *
 * It is written in this machine's cache (`XDG_CACHE_HOME`, default
 * `~/.cache`). Inside a workspace's boundary that is the workspace's alone on
 * top of the host's: it reads what the host made, and what it makes no other
 * workspace sees (agent boundary-env.ts). What every workspace of a project
 * is to have, the agent on the host makes from the project's default branch,
 * into a folder each of them reads and none writes (agent made-store.ts),
 * named by {@link MADE_STORE_ENV} and looked in first.
 *
 * A file nothing has read for {@link UNREAD_DAYS} days goes: an edit leaves
 * what was made of the text before it.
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

/** Names the folder of what was made for this project before, read only here: a folder of each kind in it, as in the cache. */
export const MADE_STORE_ENV = "CAWCO_MADE_STORE";

/** Names a folder to write what is made into, in the cache's place: the agent's, which takes it up into a project's store. */
export const MADE_OUT_ENV = "CAWCO_MADE_OUT";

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

/** Each thing being kept, until it is on disk. */
const keeping = new Set<Promise<void>>();

/** Settles once everything made so far is on disk: what a process that ends as its work does waits on. */
export const madeKept = async (): Promise<void> => {
  await Promise.all(keeping);
};

/** The bytes kept at `path`; null where there are none. */
const keptAt = (path: string): Promise<Buffer | null> =>
  readFile(path).catch(() => null);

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
  const name = hash.digest("hex");
  const store = process.env[MADE_STORE_ENV];
  const shared = store ? await keptAt(join(store, kind, name)) : null;
  if (shared) {
    return new Uint8Array(shared);
  }
  const cache = join(
    process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"),
    "cawco"
  );
  const path = join(cache, kind, name);
  const kept = await keptAt(path);
  if (kept) {
    const now = new Date();
    utimes(path, now, now).catch(() => undefined);
    return new Uint8Array(kept);
  }
  const bytes = new Uint8Array(await make());
  const dir = join(process.env[MADE_OUT_ENV] ?? cache, kind);
  const written = keep(dir, join(dir, name), bytes);
  keeping.add(written);
  written.finally(() => keeping.delete(written));
  return bytes;
}
