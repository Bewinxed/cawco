/**
 * Whether this machine's agent keeps ending by itself, for an install that
 * waits on it to join (CLI await-joined.ts). The hub can't say: it never
 * hears from an agent that ends before it dials, and answers the install's
 * own read as it answers any machine it has not admitted.
 *
 * An agent that is slow to start runs, as one process, however long it
 * takes, and never counts. One that ended is seen between its runs, while the
 * service manager waits to start it again (systemd `RestartSec=`, launchd's
 * throttle of 10 s): {@link ENDS} of those, or {@link DOWN_MS} with none
 * running and none started again, and it isn't coming up.
 */
import { open, stat } from "node:fs/promises";
import { errnoCode } from "@cawco/core/absent";
import { launchdEnded, launchdJob, launchdLog } from "@cawco/core/launchd";
import { type Ran, runInC } from "@cawco/core/run-captured";
import { cutShort } from "@cawco/core/words/helpers";
import { label, unitName } from "./names";

/** How many of the agent's runs end before it is said to keep ending. Our choice: one end, or two, is a start that met something on its way up. */
const ENDS = 3;
/** How long the agent stands ended, no run begun, before it is said not to run: three of launchd's throttles. Our choice. */
const DOWN_MS = 30_000;
/** How much of its log is read for its last words. */
const LOG_TAIL_BYTES = 16 * 1024;
const LOG_LINES = 60;
/** How much of its last words is said. */
const SAID_CHARS = 400;

/** The agent between two of its runs: which run ended, and how. */
interface Ended {
  how: string;
  run: string;
}

/** What the agent's ends come to. */
export interface AgentEnds {
  /** How its last run ended: "it exited with code 1". */
  how: string;
  /** The last thing it said before it did; undefined when its log can't be read or it said nothing. */
  said?: string;
}

/** What ended a process as systemd keeps it: `ExecMainCode` is waitid(2)'s `si_code`, 1 an exit. */
const systemdHow = (code: string | undefined, status = "unknown"): string => {
  if (code === undefined || code === "0") {
    return "it never started";
  }
  return code === "1"
    ? `it exited with code ${status}`
    : `it was ended by signal ${status}`;
};

const systemdEnded = (shown: Ran): Ended | undefined => {
  const property = (name: string): string | undefined =>
    new RegExp(`^${name}=(.*)$`, "mu").exec(shown.stdout)?.[1];
  if (shown.code !== 0 || property("LoadState") !== "loaded") {
    return;
  }
  const active = property("ActiveState");
  if (
    active !== "failed" &&
    active !== "inactive" &&
    !property("SubState")?.startsWith("auto-restart")
  ) {
    return;
  }
  return {
    how: systemdHow(property("ExecMainCode"), property("ExecMainStatus")),
    run: property("NRestarts") ?? "",
  };
};

/** The agent's end, when none of its runs is going now; undefined while one runs or starts, and where no service manager has it. */
const endedNow = async (): Promise<Ended | undefined> => {
  if (process.platform === "darwin") {
    const job = await launchdJob(label("agent"));
    const how = job && launchdEnded(job);
    return how === undefined ? undefined : { how, run: String(job?.lastPid) };
  }
  return systemdEnded(
    await runInC([
      "systemctl",
      "--user",
      "show",
      ...[
        "LoadState",
        "ActiveState",
        "SubState",
        "NRestarts",
        "ExecMainCode",
        "ExecMainStatus",
      ].flatMap((name) => ["-p", name]),
      unitName("agent"),
    ])
  );
};

/** The end of the file at `path`, when it was written at `since` or later. */
const tailSince = async (path: string, since: number): Promise<string> => {
  const { mtimeMs, size } = await stat(path);
  if (mtimeMs < since) {
    return "";
  }
  const file = await open(path);
  try {
    const start = Math.max(0, size - LOG_TAIL_BYTES);
    const { buffer, bytesRead } = await file.read({
      buffer: Buffer.alloc(size - start),
      position: start,
    });
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await file.close();
  }
};

/** What a run leaves under its last words: where the error was thrown, Bun's own closing line, journalctl's word for nothing. */
const NOT_WORDS = /^\s*(?:at\s.*|Bun v[\d.]+.*|-- .* --)?$/u;

/** The last thing the agent said since `since`, in one line; undefined when it said nothing that can be read. */
const lastWords = async (since: number): Promise<string | undefined> => {
  let log: string;
  if (process.platform === "darwin") {
    log = await tailSince(launchdLog("agent"), since).catch(
      (error: unknown) => {
        // Unread or not there, the end is still said, without its words.
        if (errnoCode(error) === undefined) {
          throw error;
        }
        return "";
      }
    );
  } else {
    // The unit's own processes' lines, never systemd's about it.
    log = (
      await runInC([
        "journalctl",
        "--user",
        "--no-pager",
        "-o",
        "cat",
        "-n",
        String(LOG_LINES),
        `--since=@${Math.floor(since / 1000)}`,
        `_SYSTEMD_USER_UNIT=${unitName("agent")}`,
      ])
    ).stdout;
  }
  const said = log.split("\n").findLast((line) => !NOT_WORDS.test(line));
  return said && cutShort(said.trim(), SAID_CHARS);
};

/**
 * A look at the agent, asked over and over by one wait that began now:
 * undefined while it runs, starts, or may still come up; else how it keeps
 * ending. Read while it is ended, so its last words are the ended run's.
 */
export const agentEndsWatch = (): (() => Promise<AgentEnds | undefined>) => {
  const since = Date.now();
  const runs = new Set<string>();
  let downSince: number | undefined;
  return async () => {
    const ended = await endedNow();
    if (!ended) {
      downSince = undefined;
      return;
    }
    runs.add(ended.run);
    downSince ??= Date.now();
    if (runs.size < ENDS && Date.now() - downSince < DOWN_MS) {
      return;
    }
    return { how: ended.how, said: await lastWords(since) };
  };
};
