/**
 * A host-scope delegate's scratch dir (core protocol.ts
 * `SpawnPayload.hostScratch`): its host workspace's, at the same path a
 * bounded workspace's is (core paths/workspace.ts `workspaceScratchDir`), made on each
 * spawn of its session with `outputs/` in it, and given its commands as
 * `TMPDIR` though they run on the host. What it leaves in `outputs/` is the
 * one way a file of this machine reaches its parent on another: the hub
 * lists it here ({@link CONTROL_HOST_OUTPUTS}), reads each file into its
 * project's folder ({@link CONTROL_OUTPUT_READ}), has what the folder does
 * not take carried ({@link CONTROL_OUTPUTS_CARRY}), and once nothing of the
 * session is attached removes the dir ({@link CONTROL_HOST_SCRATCH_REMOVE}).
 * A clone's `outputs/` is listed, read and carried by the same functions as
 * it closes (workspace.ts `workspaceOutputs`).
 */
import type { BigIntStats } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { errnoCode, isGone, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import {
  forgetWorkspaceTmp,
  linkWorkspaceTmp,
  workspaceCarriesDir,
  workspaceScratchDir,
} from "@cawco/core/paths/workspace";
import { workWords } from "@cawco/core/words/work";
import {
  FOLDER_FILE_LIMIT,
  type HostScratchAsk,
  OUTPUTS_DIR,
  type OutputListed,
  type OutputNamed,
  type OutputRead,
  type OutputsCarried,
  type OutputsCarryAsk,
  type OutputsListed,
} from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import {
  type Bytes,
  bytesOf,
  onDisk,
  pathIn,
  type Stat,
  statAt,
  textOf,
} from "./byte-names";
import { carryFolder, openToOwn } from "./carry";
import { isRemade } from "./folder-inventory";
import {
  inItsFolder,
  letRead,
  NotOwn,
  type ReadEntry,
  withEntry,
} from "./own-tree";
import { removeTree } from "./remove-tree";
import { steady } from "./steady";
import { diskName } from "./text-names";

/** The host workspace id a spawn names (`SpawnPayload.hostScratch`): a workspace the hub made, of the clone kind (core workspace-id.ts); refused for anything else, so nothing else names a folder under the scratch root. */
const hostId = (id: string): string => {
  if (workspaceIdKindOf(id) !== "clone") {
    throw new Error(workWords.hostScratchUnnamed);
  }
  return id;
};

/**
 * The scratch dir of host workspace `id` made, `outputs/` in it, owner-only,
 * as its session is spawned: the `TMPDIR` its commands get (on macOS its
 * short name, core paths/workspace.ts `workspaceTmpDir`). Made again for a session
 * spawned after its removal.
 */
export const hostScratchReady = async (asked: string): Promise<string> => {
  const id = hostId(asked);
  await makeFolder(join(workspaceScratchDir(id), OUTPUTS_DIR), { mode: 0o700 });
  return linkWorkspaceTmp(id);
};

/** The path a listing gave a file (text-names.ts `textName`), as its bytes. */
const listedBytes = (path: string): Bytes => {
  const named = diskName(path);
  return typeof named === "string" ? bytesOf(named) : named.toString("latin1");
};

/** What is in the folder `path` of the scratch dir `root`, in name order; a folder gone since it was listed has nothing, and one its owner may not read is given that back first. Any other failure throws: read as empty, its files would go with the scratch dir. */
const entriesThere = async (
  root: string,
  path: string
): Promise<{ found: BigIntStats | undefined; name: string }[]> => {
  const read = () =>
    inItsFolder(root, `${path}/_`, false, async (folder) => {
      const names = (await folder.list()).sort();
      return await Promise.all(
        names.map(async (name) => ({ found: await folder.stat(name), name }))
      );
    });
  try {
    return await read();
  } catch (error) {
    if (isGone(error)) {
      return [];
    }
    if (errnoCode(error) !== "EACCES") {
      throw error;
    }
    await letRead(root, path);
    return await read();
  }
};

/** The way from workspace `id`'s scratch dir to its listed file `path`; refused when the path leaves `outputs/`. */
const outputAt = (path: string): string => {
  const parts = textOf(listedBytes(path)).split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(workWords.outputUnnamed(path));
  }
  return [OUTPUTS_DIR, ...parts].join("/");
};

/**
 * `act` with the listed file `path` of workspace `id`, read as its tree's
 * own (own-tree.ts): its session may still run, and put a link anywhere on
 * the way. Its owner's to read again where a delegate closed it to itself.
 * Undefined when it is gone; refused when it is no file there.
 */
const withOutput = async <T>(
  id: string,
  path: string,
  act: (
    made: Extract<ReadEntry, { mode: number }>,
    found: BigIntStats
  ) => Promise<T>
): Promise<T | undefined> => {
  const root = workspaceScratchDir(id);
  const at = outputAt(path);
  const read = () =>
    withEntry(root, at, async (made, found) => {
      if ("link" in made) {
        throw new NotOwn(path, "link");
      }
      return await act(made, found);
    });
  try {
    return await steady(async () => {
      try {
        return await read();
      } catch (error) {
        if (errnoCode(error) !== "EACCES") {
          throw error;
        }
        await letRead(root, at);
        return await read();
      }
    });
  } catch (error) {
    if (isGone(error)) {
      return;
    }
    throw error instanceof NotOwn && error.why !== "changed"
      ? new Error(workWords.outputUnnamed(path), { cause: error })
      : error;
  }
};

/** The sha256 of the listed file `path` of workspace `id`; undefined for one that can't be read: its read then says why. */
const hashOf = (id: string, path: string): Promise<string | undefined> =>
  withOutput(id, path, async ({ bytes }) => {
    const hash = new Bun.CryptoHasher("sha256");
    await bytes({
      writeFile: (part) => {
        hash.update(part);
        return Promise.resolve();
      },
    });
    return hash.digest("hex");
  }).catch(() => undefined);

/**
 * What `<scratch>/outputs/` of workspace `id` holds, in path order: each
 * regular file with its size, and its bytes' sha256 while the project's
 * folder could take it; each link, never followed (the folder itself
 * included); and each folder a tool makes again by its path, not gone into.
 * Nothing when it is not there. Its session may still run: each is read as
 * its tree's own (own-tree.ts).
 */
export const outputsListed = async (id: string): Promise<OutputsListed> => {
  const root = workspaceScratchDir(id);
  const listed: OutputListed[] = [];
  const remade: string[] = [];
  const add = async (
    path: string,
    found: BigIntStats | undefined
  ): Promise<void> => {
    const at = `${OUTPUTS_DIR}/${path}`;
    if (found?.isDirectory()) {
      if (await isRemade(bytesOf(join(root, at)))) {
        remade.push(path);
        return;
      }
      await down(path);
    } else if (found?.isSymbolicLink()) {
      listed.push({ path, link: true, size: 0 });
    } else if (found?.isFile()) {
      const size = Number(found.size);
      const sha256 =
        size > FOLDER_FILE_LIMIT ? undefined : await hashOf(id, path);
      listed.push({ path, link: false, size, ...(sha256 ? { sha256 } : {}) });
    }
  };
  const down = async (path: string): Promise<void> => {
    const at = path === "" ? OUTPUTS_DIR : `${OUTPUTS_DIR}/${path}`;
    for (const { found, name } of await entriesThere(root, at)) {
      await add(path === "" ? name : `${path}/${name}`, found);
    }
  };
  const top = await lstat(join(root, OUTPUTS_DIR)).catch(unlessGone(undefined));
  if (top?.isDirectory()) {
    await down("");
  }
  return { listed, ...(remade.length > 0 ? { remade } : {}) };
};

/** {@link CONTROL_HOST_OUTPUTS}: what host workspace `{ id }`'s `$TMPDIR/outputs/` holds, as it stands. */
export const hostOutputs = ({ id }: HostScratchAsk): Promise<OutputsListed> =>
  outputsListed(id);

/** {@link CONTROL_OUTPUT_READ}: one listed file's bytes, no link followed; null when it is gone. */
export const outputRead = async ({
  id,
  path,
}: OutputNamed): Promise<OutputRead> => {
  const content = await withOutput(id, path, async ({ bytes }) => {
    const parts: Buffer[] = [];
    await bytes({
      writeFile: (part) => {
        // It is written over by the next.
        parts.push(Buffer.from(part));
        return Promise.resolve();
      },
    });
    return Buffer.concat(parts).toString("base64");
  });
  return { content: content ?? null };
};

/** Where in a carry the files of `$TMPDIR/outputs/` are, each at its path there. */
const carriedAt = (carry: string, rel: Bytes): Bytes =>
  pathIn(bytesOf(join(carry, OUTPUTS_DIR)), rel);

/** When the file `found` was last written, in whole milliseconds: what a carried copy is given, and is known by. */
const writtenMs = (found: Stat): number => Number(found.mtimeMs);

/** The carry of workspace `id` that holds the file `rel` as `found` is now: one a close that was cut short wrote. */
const carriedBefore = async (
  id: string,
  rel: Bytes,
  found: Stat
): Promise<string | undefined> => {
  const names = await readdir(workspaceCarriesDir()).catch(unlessGone([]));
  for (const name of names.filter((one) => one.startsWith(`${id}-`))) {
    const carry = join(workspaceCarriesDir(), name);
    const held = await statAt(carriedAt(carry, rel));
    if (held?.size === found.size && writtenMs(held) === writtenMs(found)) {
      return carry;
    }
  }
};

/**
 * {@link CONTROL_OUTPUTS_CARRY}: the files `paths` of workspace `id`'s
 * `$TMPDIR/outputs/`, copied into a carry's `outputs/` with a README; those
 * an earlier carry of it holds as they are now stay in that one. A carry
 * that could not be written whole is taken away again, and the close that
 * asked for it waits: the scratch dir still has every file.
 */
export const carryOutputs = async ({
  id,
  paths,
}: OutputsCarryAsk): Promise<OutputsCarried> => {
  const carries = new Set<string>();
  const carry = carryFolder(id);
  try {
    for (const path of paths) {
      const rel = listedBytes(path);
      const holds = await withOutput(id, path, async (made, found) => {
        const before = await carriedBefore(id, rel, found);
        if (before) {
          return before;
        }
        const to = carriedAt(carry, rel);
        await mkdir(onDisk(to.slice(0, to.lastIndexOf("/"))), {
          recursive: true,
          mode: 0o700,
        });
        await rm(onDisk(to), { force: true });
        await made.copyTo(textOf(to));
        await chmod(onDisk(to), openToOwn(made.mode % 0o1000));
        const written = new Date(writtenMs(found));
        await utimes(onDisk(to), written, written);
        return carry;
      });
      if (holds) {
        carries.add(holds);
      }
    }
    if (carries.has(carry)) {
      await writeFile(
        join(carry, "README.md"),
        workWords.outputsCarryReadme(id, new Date().toISOString())
      );
    }
  } catch (error) {
    await rm(carry, { recursive: true, force: true });
    throw error;
  }
  return { carries: [...carries] };
};

/** {@link CONTROL_HOST_SCRATCH_REMOVE}: host workspace `{ id }`'s scratch dir gone, its short name on macOS with it. */
export const removeHostScratch = async ({
  id,
}: HostScratchAsk): Promise<void> => {
  await removeTree(workspaceScratchDir(id));
  forgetWorkspaceTmp(id);
};
