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
import { constants } from "node:fs";
import {
  copyFile,
  mkdir,
  open,
  readdir,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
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
  hashFile,
  namesIn,
  onDisk,
  openToOwner,
  pathIn,
  type Stat,
  statAt,
} from "./byte-names";
import { carryFolder } from "./carry";
import { isRemade } from "./folder-inventory";
import { removeTree } from "./remove-tree";
import { diskName, textName } from "./text-names";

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

/** Workspace `id`'s `$TMPDIR/outputs/` on this machine. */
const outputsDir = (id: string): Bytes =>
  bytesOf(join(workspaceScratchDir(id), OUTPUTS_DIR));

/** The path a listing gave a file (text-names.ts `textName`), as its bytes. */
const listedBytes = (path: string): Bytes => {
  const named = diskName(path);
  return typeof named === "string" ? bytesOf(named) : named.toString("latin1");
};

/** The names in the folder at `path`; a folder gone since it was listed has none, and one its owner may not read is given that back first. Any other failure throws: read as empty, its files would go with the scratch dir. */
const namesThere = (path: Bytes): Promise<Bytes[]> =>
  namesIn(path)
    .catch(async (error: unknown) => {
      if (errnoCode(error) !== "EACCES") {
        throw error;
      }
      await openToOwner(path, new Set());
      return await namesIn(path);
    })
    .catch(unlessGone([]));

/**
 * What `<scratch>/outputs/` of workspace `id` holds, in path order: each
 * regular file with its size, and its bytes' sha256 while the project's
 * folder could take it; each link, never followed (the folder itself
 * included); and each folder a tool makes again by its path, not gone into.
 * Nothing when it is not there.
 */
export const outputsListed = async (id: string): Promise<OutputsListed> => {
  const root = outputsDir(id);
  const listed: OutputListed[] = [];
  const remade: string[] = [];
  const add = async (rel: Bytes): Promise<void> => {
    const at = pathIn(root, rel);
    const found = await statAt(at);
    const path = textName(onDisk(rel));
    if (found?.isDirectory()) {
      if (await isRemade(at)) {
        remade.push(path);
        return;
      }
      await down(rel);
    } else if (found?.isSymbolicLink()) {
      listed.push({ path, link: true, size: 0 });
    } else if (found?.isFile()) {
      const size = Number(found.size);
      // A file that cannot be read is listed without its hash: its read
      // then says why.
      const sha256 =
        size > FOLDER_FILE_LIMIT
          ? undefined
          : await hashFile(at, new Bun.CryptoHasher("sha256")).catch(
              () => undefined
            );
      listed.push({ path, link: false, size, ...(sha256 ? { sha256 } : {}) });
    }
  };
  const down = async (rel: Bytes): Promise<void> => {
    for (const name of (await namesThere(pathIn(root, rel))).sort()) {
      await add(pathIn(rel, name));
    }
  };
  if ((await statAt(root))?.isDirectory()) {
    await down("");
  }
  return { listed, ...(remade.length > 0 ? { remade } : {}) };
};

/** {@link CONTROL_HOST_OUTPUTS}: what host workspace `{ id }`'s `$TMPDIR/outputs/` holds, as it stands. */
export const hostOutputs = ({ id }: HostScratchAsk): Promise<OutputsListed> =>
  outputsListed(id);

/** Where the listed file `path` of workspace `id` stands; refused when the path leaves `outputs/`, or a link stands on the way to it. */
const outputAt = async (id: string, path: string): Promise<Bytes> => {
  const root = outputsDir(id);
  const parts = listedBytes(path).split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(workWords.outputUnnamed(path));
  }
  let at = root;
  for (const part of parts) {
    if ((await statAt(at))?.isSymbolicLink()) {
      throw new Error(workWords.outputUnnamed(path));
    }
    at = pathIn(at, part);
  }
  return at;
};

/** {@link CONTROL_OUTPUT_READ}: one listed file's bytes, no link followed; null when it is gone. */
export const outputRead = async ({
  id,
  path,
}: OutputNamed): Promise<OutputRead> => {
  const at = await outputAt(id, path);
  const opened = () =>
    open(
      onDisk(at),
      // biome-ignore lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set
      constants.O_RDONLY | constants.O_NOFOLLOW
    );
  const handle = await opened()
    .catch(async (error: unknown) => {
      // Its owner's to read again: a delegate may leave a file closed to itself.
      if (errnoCode(error) !== "EACCES") {
        throw error;
      }
      await openToOwner(at, new Set());
      return await opened();
    })
    .catch(unlessGone(undefined));
  if (!handle) {
    return { content: null };
  }
  try {
    return { content: (await handle.readFile()).toString("base64") };
  } finally {
    await handle.close();
  }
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
      const from = await outputAt(id, path);
      await openToOwner(from, new Set());
      const found = await statAt(from);
      if (!found?.isFile()) {
        continue;
      }
      const rel = listedBytes(path);
      const before = await carriedBefore(id, rel, found);
      if (before) {
        carries.add(before);
        continue;
      }
      const to = carriedAt(carry, rel);
      await mkdir(onDisk(to.slice(0, to.lastIndexOf("/"))), {
        recursive: true,
        mode: 0o700,
      });
      await copyFile(onDisk(from), onDisk(to), constants.COPYFILE_FICLONE);
      const written = new Date(writtenMs(found));
      await utimes(onDisk(to), written, written);
      carries.add(carry);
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
