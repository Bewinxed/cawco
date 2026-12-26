/**
 * What a workspace's sandbox is told of the names it closes, so that a name
 * that isn't there leaves nothing on the computer. srt closes an absent name by
 * a mount on it, and bwrap makes what it mounts on: an empty file, in the
 * person's own folder, for as long as the sandbox runs and longer when it is
 * killed. A harness set up meanwhile then finds a file where its folder goes.
 *
 * Every closed name goes through {@link closedNames} on its way there, whoever
 * closes it and whatever the workspace's folder is:
 *
 * - One that is there is bound onto itself, which leaves nothing.
 * - One that isn't there, in a folder no command writes, needs nothing: it can't
 *   be made.
 * - One that isn't there where the workspace writes its own copy or layer is
 *   srt's to stand in for: that is no folder of the person's.
 * - One that isn't there where a command writes the person's own folder is made
 *   as what it would be, a folder or a file, which stands in nobody's way. It
 *   is noted first ({@link makeNoted}) and taken away again once no sandbox
 *   holds it ({@link takeBack}), also after one that was killed.
 *
 * Of `node:fs` and mount-table.ts alone, so the boundary's srt host, a plain Bun
 * script, imports it as the agent does.
 */
import { createHash } from "node:crypto";
import {
  accessSync,
  constants,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  type Stats,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { leftMountPoint, mountedAnywhere } from "./mount-table";

const within = (path: string, root: string): boolean =>
  root === "/" || path === root || path.startsWith(`${root}/`);

/** What is at `path`, itself or, `through` its links, where they lead; undefined for nothing, below what is no folder too, and for what this user may not look at. */
const foundAt = (path: string, through = false): Stats | undefined => {
  try {
    return through ? statSync(path) : lstatSync(path);
  } catch {
    return undefined;
  }
};

/** Takes away the mount point a sandbox left at `path`, if that is what is there (mount-table.ts `leftMountPoint`); `held` while one still stands on it, `none` too where its folder lets nothing go. */
export const takeLeft = (path: string): "gone" | "held" | "none" => {
  const found = foundAt(path);
  if (!(found && leftMountPoint(found))) {
    return "none";
  }
  if (mountedAnywhere(path)) {
    return "held";
  }
  try {
    rmSync(path);
    return "gone";
  } catch {
    return "none";
  }
};

/** A name's first part that isn't there, below a folder; undefined where what is above it is no folder. */
const firstMissing = (path: string): string | undefined => {
  let missing = path;
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    const found = foundAt(dir, true);
    if (found) {
      return found.isDirectory() ? missing : undefined;
    }
    missing = dir;
  }
};

/** Whether this user may make something in folder `dir`, now or once they let themselves (`theirs`): a command runs as the same user. */
const mayMakeIn = (dir: string): "no" | "theirs" | "yes" => {
  try {
    accessSync(dir, constants.W_OK);
    accessSync(dir, constants.X_OK);
    return "yes";
  } catch {
    return foundAt(dir)?.uid === process.getuid?.() ? "theirs" : "no";
  }
};

/** What {@link closedNames} works with: the sandbox's own lists, and whose each folder is. */
export interface Closing {
  readonly allowWrite: readonly string[];
  readonly denyRead: readonly string[];
  readonly denyWrite: readonly string[];
  /** The names of `denyWrite` that are files, there or not; every other is a folder. */
  readonly files: ReadonlySet<string>;
  /** Where every mount stands that the sandbox takes over. */
  readonly mounts: readonly string[];
  /** Whether `path`, which isn't there, would be made in the workspace's own copy or layer. */
  readonly own: (path: string) => boolean;
}

/** An absent name to be made on the host, as what it would be. */
export interface ToMake {
  readonly kind: "file" | "folder";
  readonly path: string;
}

/** The names of `closing` as the sandbox is told them, and those of them to make first. */
export const closedNames = ({
  allowWrite,
  denyRead,
  denyWrite,
  files,
  mounts,
  own,
}: Closing): { readonly closed: string[]; readonly make: ToMake[] } => {
  const make: ToMake[] = [];
  const folders = (paths: readonly string[]): string[] =>
    paths.filter((path) => foundAt(path, true)?.isDirectory());
  const hidden = folders(denyRead);
  const shut = folders(denyWrite);
  const nearest = (path: string, roots: readonly string[]): number =>
    Math.max(
      -1,
      ...roots
        .filter((root) => root !== path && within(path, root))
        .map((root) => root.length)
    );
  /** Whether a command could make `path`: the nearest folder around it that the lists name decides. */
  const writable = (path: string): boolean => {
    const open = nearest(path, allowWrite);
    const hides = nearest(path, hidden);
    if (nearest(path, shut) >= open || hides > open) {
      return false;
    }
    // A hidden folder is read-only in the end, also where the workspace writes
    // that folder itself (boundary-policy.ts `workspaceBwrap`), but not what is
    // mounted in it.
    return (
      hides < open ||
      mounts.some((mount) => mount.length > open && within(path, mount))
    );
  };
  const closed = [...new Set(denyWrite)].flatMap((path) => {
    if (own(path)) {
      return [path];
    }
    if (takeLeft(path) !== "gone" && foundAt(path)) {
      return [path];
    }
    if (!writable(path)) {
      return [];
    }
    const missing = firstMissing(path);
    if (missing === undefined) {
      return [path];
    }
    switch (mayMakeIn(dirname(missing))) {
      case "no":
        return [];
      // Not to be made by us as it stands: srt finds what a command could do there.
      case "theirs":
        return [path];
      case "yes":
        break;
    }
    if (!make.some((one) => one.path === missing)) {
      make.push({
        kind: missing === path && files.has(path) ? "file" : "folder",
        path: missing,
      });
      shut.push(missing);
    }
    return [missing];
  });
  return { closed: [...new Set(closed)], make };
};

/** What stands for one made name in the notes' folder: its path, and the file made there. */
const noteOf = (notes: string, path: string): string =>
  join(notes, createHash("sha256").update(path).digest("hex"));

const identityOf = (stat: Stats): string => `${stat.dev}:${stat.ino}`;

/**
 * Makes each of `make`, noted in the folder `notes` for {@link takeBack}:
 * before it is made, and by what was made once it is.
 */
export const makeNoted = (notes: string, make: readonly ToMake[]): void => {
  mkdirSync(notes, { mode: 0o700, recursive: true });
  for (const { kind, path } of make) {
    const note = noteOf(notes, path);
    writeFileSync(note, `${path}\n`);
    try {
      if (kind === "folder") {
        mkdirSync(path);
      } else {
        writeFileSync(path, "", { flag: "wx", mode: 0o600 });
      }
    } catch (error) {
      rmSync(note, { force: true });
      if (foundAt(path)) {
        // Somebody made it this moment, and it is theirs.
        continue;
      }
      throw error;
    }
    writeFileSync(note, `${path}\n${identityOf(lstatSync(path))}\n`);
  }
};

/** Whether `stat`, at `path`, is what was made there and holds nothing yet. */
const asMade = (path: string, stat: Stats, identity: string): boolean => {
  if (identityOf(stat) !== identity) {
    return false;
  }
  return stat.isDirectory()
    ? readdirSync(path).length === 0
    : stat.isFile() && stat.size === 0 && stat.nlink === 1;
};

/** How long a made name is left for its sandbox to stand on: a boundary starts in seconds. */
// @limit measured: our call: a boundary that takes longer to start is given up (boundary/ensure.ts)
const SETTLED_MS = 60_000;

/**
 * Takes away every name noted in `notes` that is still as it was made and that
 * no sandbox holds, and lets go of each that is somebody's by now. Answers how
 * many are still held, or were made just now for one that is starting; not for
 * `mine`, made for a sandbox that is over.
 */
export const takeBack = (
  notes: string,
  mine: ReadonlySet<string> = new Set()
): number => {
  let held = 0;
  for (const name of noted(notes)) {
    const note = join(notes, name);
    try {
      const [path = "", identity = ""] = readFileSync(note, "utf8").split("\n");
      const settled = Date.now() - statSync(note).mtimeMs > SETTLED_MS;
      const found = foundAt(path);
      const ours = found && identity && asMade(path, found, identity);
      if (!(settled || mine.has(path)) || (ours && mountedAnywhere(path))) {
        held += 1;
        continue;
      }
      if (ours) {
        (found.isDirectory() ? rmdirSync : rmSync)(path);
      }
      rmSync(note, { force: true });
    } catch {
      // Another's look took it this moment, or it is being written in: the next look reads it as it is then.
      held += 1;
    }
  }
  return held;
};

const noted = (notes: string): string[] => {
  try {
    return readdirSync(notes);
  } catch {
    // None was ever made here.
    return [];
  }
};
