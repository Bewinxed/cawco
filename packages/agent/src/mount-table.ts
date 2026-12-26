/**
 * Whether a path is a mount point anywhere on this machine, read from the
 * kernel's own tables. Dependency-free (`node:fs` alone), so the boundary's
 * srt host, a plain Bun script, imports it as the agent does.
 */
import { readdirSync, readFileSync, readlinkSync, type Stats } from "node:fs";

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

/** The mount points of `pid`'s mount namespace, as `/proc/<pid>/mountinfo` spells them (octal escapes read). */
export const mountPointsOf = (pid: number | string): Set<string> | undefined =>
  readOr<Set<string> | undefined>(
    () =>
      new Set(
        readFileSync(`/proc/${pid}/mountinfo`, "utf8")
          .split("\n")
          .map((line) =>
            (line.split(" ")[4] ?? "").replace(
              OCTAL_ESCAPE,
              (_, code: string) => String.fromCharCode(Number.parseInt(code, 8))
            )
          )
          .filter(Boolean)
      ),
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
    const space = readOr(() => readlinkSync(`/proc/${pid}/ns/mnt`), "");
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
