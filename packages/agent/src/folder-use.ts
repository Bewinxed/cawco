/**
 * What else on this machine uses a folder: the disks mounted in it and the
 * programs that work in it. Asked before a folder is copied away or removed
 * (folder-move.ts, own-folders.ts). A read that fails throws: it is never
 * answered as nothing found.
 */
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { isAbsolute } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { runCaptured } from "@cawco/core/run-captured";
import { GIT_LOCALE } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { within } from "./remove-folder";

/** A line of macOS's `mount`: where each disk is mounted. */
const MOUNTED_ON = / on (.+) \(/u;
/** A byte as `/proc/<pid>/mountinfo` spells it in a path. */
const OCTAL = /\\([0-7]{3})/gu;
/** A process's entry in `/proc`. */
const PID = /^\d+$/u;

/** `argv` run to its end in the C locale, its stdout; `exits` are the statuses it answers by. */
const said = async (
  argv: readonly string[],
  exits: readonly number[]
): Promise<string> => {
  const ran = await runCaptured(argv, {
    env: { ...hostEnvironment(), ...GIT_LOCALE },
  });
  if (!exits.includes(ran.code)) {
    throw new Error(
      `${argv[0]} failed: ${ran.stderr.trim() || `exit ${ran.code}`}`
    );
  }
  return ran.stdout;
};

/** Each mount on this machine: its id and where it is mounted. */
export const mountTable = async (): Promise<{ id: string; at: string }[]> => {
  if (process.platform === "linux") {
    return readFileSync("/proc/self/mountinfo", "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const fields = line.split(" ");
        return {
          id: fields[0] ?? "",
          at: (fields[4] ?? "").replace(OCTAL, (_, code: string) =>
            String.fromCharCode(Number.parseInt(code, 8))
          ),
        };
      });
  }
  return (await said(["mount"], [0]))
    .split("\n")
    .map((line) => MOUNTED_ON.exec(line)?.[1])
    .filter((at): at is string => !!at)
    .map((at) => ({ id: at, at }));
};

/** What a read of a process's entry in `/proc` meets when it is gone, or another user's. */
const GONE_OR_THEIRS = new Set(["ENOENT", "ESRCH", "EACCES", "EPERM"]);

/** `read()`, or `otherwise` when what it reads is gone or another user's; any other failure stands. */
const readOr = <T>(look: () => T, otherwise: T): T => {
  try {
    return look();
  } catch (error) {
    if (GONE_OR_THEIRS.has(errnoCode(error) ?? "")) {
      return otherwise;
    }
    throw error;
  }
};

/** Whether process `pid` works in `root`: its folder, an open file, the program it runs or the script that was given it is there. */
const worksIn = (pid: string, root: string): boolean => {
  const inside = (link: string): boolean =>
    readOr(() => within(readlinkSync(link), root), false);
  return (
    inside(`/proc/${pid}/cwd`) ||
    inside(`/proc/${pid}/exe`) ||
    readOr(() => readFileSync(`/proc/${pid}/cmdline`, "utf8"), "")
      .split("\0", 2)
      .some((word) => isAbsolute(word) && within(word, root)) ||
    readOr(() => readdirSync(`/proc/${pid}/fd`), []).some((fd) =>
      inside(`/proc/${pid}/fd/${fd}`)
    )
  );
};

/** {@link programsIn} on macOS, off `lsof -F` (lsof(8), "OUTPUT FOR OTHER PROGRAMS": a `p` line a process, its `c` name, an `n` line each file). It exits 1 when any file of any process could not be read, which its others still were. */
const programsByLsof = async (root: string): Promise<string[]> => {
  const uid = String(process.getuid?.());
  const listed = await said(
    ["lsof", "-w", "-n", "-P", "-u", uid, "-F", "pcn"],
    [0, 1]
  );
  const found = new Map<string, string>();
  let pid = "";
  let name = "";
  for (const line of listed.split("\n")) {
    const value = line.slice(1);
    if (line.startsWith("p")) {
      pid = value;
    } else if (line.startsWith("c")) {
      name = value;
    } else if (
      line.startsWith("n/") &&
      pid !== String(process.pid) &&
      within(value, root)
    ) {
      found.set(pid, `${name} (${pid})`);
    }
  }
  return [...found.values()];
};

/** Programs other than this agent that work under `root`, a real path, by name and pid: this user's with their folder, an open file or their program there, and on Linux anyone's given a script there. */
export const programsIn = async (root: string): Promise<string[]> => {
  if (process.platform !== "linux") {
    return await programsByLsof(root);
  }
  const own = String(process.pid);
  return readdirSync("/proc")
    .filter((pid) => PID.test(pid) && pid !== own && worksIn(pid, root))
    .map((pid) =>
      readOr(
        () => `${readFileSync(`/proc/${pid}/comm`, "utf8").trim()} (${pid})`,
        pid
      )
    );
};
