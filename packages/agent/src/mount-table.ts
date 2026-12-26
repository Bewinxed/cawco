/**
 * The mounts of this machine and of its processes, read from the kernel's own
 * tables, and whether a path is a mount point anywhere. Of `node:fs` and
 * text-names.ts alone, so the boundary's srt host, a plain Bun script, imports
 * it as the agent does.
 */
import { readdirSync, readFileSync, readlinkSync, type Stats } from "node:fs";
import { textName } from "./text-names";

/** A process's entry in `/proc`. */
const PID = /^\d+$/u;
const OCTAL_ESCAPE = /\\([0-7]{3})/gu;

const readOr = <T>(read: () => T, otherwise: T): T => {
  try {
    return read();
  } catch {
    // Gone, or another user's: nothing of it to read.
    return otherwise;
  }
};

/**
 * The namespace of `kind` process `pid` is in, as `/proc/<pid>/ns/<kind>`
 * spells it; none for one gone or another user's.
 */
export const nsOf = (
  pid: number | string,
  kind: "mnt" | "pid" | "user"
): string | undefined =>
  readOr<string | undefined>(
    () => readlinkSync(`/proc/${pid}/ns/${kind}`),
    undefined
  );

/** One mount: where it stands (text-names.ts `textName`), and the kind of its filesystem. */
export interface MountAt {
  at: string;
  type: string;
}

/**
 * The mounts of `pid`'s mount namespace in the order they were made, off
 * `/proc/<pid>/mountinfo` (proc_pid_mountinfo(5)), which escapes the blanks,
 * line breaks and backslashes of a path in octal and writes every other byte
 * as it is. Throws when it can't be read.
 */
export const mountsIn = (pid: number | string): MountAt[] =>
  readFileSync(`/proc/${pid}/mountinfo`, "latin1")
    .split("\n")
    .flatMap((line) => {
      const [head, tail] = line.split(" - ");
      const at = head?.split(" ")[4];
      return at && tail
        ? [
            {
              at: textName(
                Buffer.from(
                  at.replace(OCTAL_ESCAPE, (_, code: string) =>
                    String.fromCharCode(Number.parseInt(code, 8))
                  ),
                  "latin1"
                )
              ),
              type: tail.split(" ")[0] ?? "",
            },
          ]
        : [];
    });

/** The mount points of `pid`'s mount namespace ({@link mountsIn}); undefined when it is gone or another user's. */
export const mountPointsOf = (pid: number | string): Set<string> | undefined =>
  readOr<Set<string> | undefined>(
    () => new Set(mountsIn(pid).map(({ at }) => at)),
    undefined
  );
/**
 * A mount point an earlier sandbox left on the host: bwrap makes one for an
 * absent path with ensure_file(dest, 0444), and srt where it makes it itself
 * (`makeableMountPoint`, `openSync(entry, 'wx', 0o444)` at 0.0.84), an empty
 * regular file with no write bits and one link, which no checkout or writer
 * makes. srt no longer tells one apart (0.0.84 has no
 * `isStaleBwrapMountPoint`): one left at a deny path is an existing file to
 * it, bound onto itself read-only and never removed, so whoever wants the
 * path replaces it: the boundary's host at a stand-in's (boundary-host.ts
 * `makeStandIn`), the agent at a folder of its own (private-files.ts
 * `keepPrivatePlaces`).
 */
export const leftMountPoint = (stat: Stats): boolean =>
  stat.isFile() &&
  stat.size === 0 &&
  // biome-ignore lint/suspicious/noBitwiseOperators: a file mode's write bits, none on a mount point bwrap left
  (stat.mode & 0o222) === 0 &&
  stat.nlink === 1;

/**
 * Whether any mount namespace this user's processes are in holds a mount at
 * `path`, a real path: one table read per namespace. A sandbox's root is the
 * host's (`--ro-bind / /`), so its mount points read as host paths. On the
 * host, unlinking or renaming a path a sandbox has a bind on detaches that
 * bind in the sandbox, and the deny it held is gone there (REPORT.md §5d).
 */
export const mountedAnywhere = (path: string): boolean => {
  const spaces = new Set<string>();
  for (const pid of readOr((): string[] => readdirSync("/proc"), [])) {
    if (!PID.test(pid)) {
      continue;
    }
    const space = nsOf(pid, "mnt");
    if (!space || spaces.has(space)) {
      continue;
    }
    spaces.add(space);
    if (mountPointsOf(pid)?.has(path)) {
      return true;
    }
  }
  return false;
};
