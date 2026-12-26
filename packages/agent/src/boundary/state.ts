/**
 * A workspace boundary's records and the paths of its state: what
 * `boundary.json` keeps, the sandbox a Linux host runs now, each generation's
 * dir and files, the retiring boundaries' records, and the keepers that hold
 * them.
 */

import { randomUUID } from "node:crypto";
import {
  appendFile,
  lstat,
  readdir,
  readFile,
  rename,
  rm,
} from "node:fs/promises";
import { basename, join } from "node:path";
import { errnoCode, isGone, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import type { KeeperName } from "@cawco/core/keepers";
import { machineEndpoint } from "@cawco/core/keepers";
import {
  workspaceClaudeTmpDir,
  workspaceCommandsDir,
  workspaceReadOnlyDir,
  workspaceScratchDir,
  workspaceStateDir,
} from "@cawco/core/paths/workspace";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId } from "@cawco/core/short-id";
import { isAlive, listedPid } from "@cawco/core/signal";
import {
  isDamagedRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { PolicySchema } from "@cawco/core/stored-shapes";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import type { Policy } from "@cawco/core/workspace-judge";
import { Fiber, FiberMap, Option, Scope } from "effect";
import { z } from "zod";
import { runFork, runPromise, runSync } from "../daemon-runtime";
import { reportDamaged } from "../damaged-records";
import { type HeldProc, KeeperPool } from "../keepers";
import { boundaryProcId } from "../proc-id";
import { fromPromise, type Rejected } from "../rejected";
import type { SessiondClient } from "../sessiond-client";
import { HOST_FILES } from "./protocol";

/** A running boundary, as a harness uses it. */
const BoundaryShape = z.object({
  /** The temp root its sessions' Claude Code CLIs run with (`CLAUDE_CODE_TMPDIR`, core `workspaceClaudeTmpDir`): written on the host, read inside, so a background task's output is there for the session's shell. */
  claudeTmp: z.string(),
  /** `exec [--session [--cwd-out FILE] | --claude] COMMAND`: runs COMMAND inside the boundary, in the caller's directory; a session's command (`--session`) shows the workspace's notice first ({@link noticeOf}), and FILE gets the directory it ended in; `--claude` is a claude session's shell prefix's (exec.ts `execScript`). */
  exec: z.string(),
  /** The PreToolUse hook a claude session runs before each tool call (hook-judge.ts `hookScript`). */
  hook: z.string(),
  /** The process sessiond holds: the srt host (Linux) or the runner (macOS). */
  pid: z.number(),
  /** The workspace's policy file, which every harness judges its file tools by (`workspace-policy.ts`). */
  policy: z.string(),
  /** A claude session's shell prefix, `CLAUDE_CODE_SHELL_PREFIX` (hook-judge.ts `claudePrefixScript`): every shell command, shell-form hook and stdio MCP start of its CLI runs through it, inside the boundary. */
  prefix: z.string(),
  /** The workspace's scratch dir, its commands' `TMPDIR` (on macOS by its short name, `workspaceTmpDir`): `~/.cawco/tmp/<id8>` (`workspaceScratchDir`), on disk and outside the clone. */
  scratch: z.string(),
});

export type Boundary = Readonly<z.infer<typeof BoundaryShape>>;

/** A form's parts, each by name with its own hash (plan.ts `Plan.parts`). */
const FormPartsSchema = z.record(z.string(), z.string()).readonly();

export type FormParts = z.infer<typeof FormPartsSchema>;

/** What `boundary.json` keeps: the boundary, and what proves it is still the one this machine started. */
const HeldSchema = BoundaryShape.extend({
  /**
   * The form it was started in (plan.ts `formOf`). One of another form, or of
   * none, is handed over (ensure.ts `handOver`).
   */
  form: z.string().optional(),
  /**
   * Its generation: its sessiond id, its files in the state dir, its FIFO and
   * srt's temp dir are its own ({@link generationDir}), so an older one runs
   * on beside it.
   */
  gen: z.string(),
  /**
   * What its form was made of, part by part (plan.ts `Plan.parts`), so a move
   * names what moved (plan.ts `movedParts`). None on one an earlier build
   * started.
   */
  parts: FormPartsSchema.optional(),
  path: z.string(),
}).readonly();

export type Held = z.infer<typeof HeldSchema>;

/**
 * {@link HeldSchema} as workspace `id`'s records are read. A boundary started
 * before its sessions' temp root and shell prefix were recorded (2026-10-19,
 * 2026-10-23) has neither: both are the workspace's own places, whatever the
 * record says, so its record reads whole, and it is handed over or closed as
 * any older one is. Read as damaged, it was said so at every agent start, its
 * workspace ran nothing, and the process it names stayed with its keeper for
 * good.
 */
const heldOf = (id: string) =>
  HeldSchema.unwrap().extend({
    claudeTmp: z.string().default(workspaceClaudeTmpDir(id)),
    prefix: z.string().default(claudePrefixOf(id)),
  });

/**
 * An older boundary still running beside the current one (ensure.ts `handOver`):
 * its record. The commands still running in it, or on their way into it,
 * are each its executor's own mark for its generation (processes.ts `marksIn`).
 */
export type Retiring = Held;

/**
 * Linux: the sandbox the srt host runs now, as it writes `<state>/sandbox`
 * each time it starts one (`boundary-host.ts`).
 */
export interface Place {
  /**
   * Every process of the sandbox when its runner was ready (its init, srt's
   * shell and socat bridges, the runner): anything else that descends from
   * its init is the workspace's work (processes.ts `inTree`, processes.ts `workRunning`).
   */
  readonly idle: readonly number[];
  /** The sandbox's init, whose mount table the executor checks before each command. */
  readonly inner: number;
  /** The outer bwrap; killing it ends the sandbox with everything in it. */
  readonly outer: number;
}

export const stateDir = workspaceStateDir;

/** A workspace's `claudePrefixScript` (hook-judge.ts), beside its hook and executor in the state dir, which nothing inside the boundary writes. */
export const claudePrefixOf = (id: string): string =>
  join(stateDir(id), "claude-prefix");

export const scratchOf = workspaceScratchDir;

export const roOf = workspaceReadOnlyDir;

/**
 * A boundary generation's own part of the state dir: its srt settings and
 * runner (Linux) or Seatbelt profile (macOS), and the srt host's working
 * dir, where it names its sandbox ({@link placeOf}).
 */
export const generationDir = (id: string, gen: string): string =>
  join(stateDir(id), "boundaries", gen);

/**
 * The policy a boundary generation started with, as plan.ts `planFor` wrote it
 * beside its other files: what that boundary grants for its whole life,
 * whatever the workspace's policy says since (narrowing.ts `narrowing`).
 */
export const grantedOf = (id: string, gen: string): string =>
  join(generationDir(id, gen), "policy.json");

/** The policy generation `gen` of workspace `id` started with ({@link grantedOf}); undefined when none is on record. */
export const grantedPolicy = (
  id: string,
  gen: string
): Promise<Policy | undefined> =>
  readRecord(grantedOf(id, gen), PolicySchema).catch(() => undefined);

/**
 * Lines for a workspace's next session command, which its executor shows on
 * stderr before the command's own output and then removes (exec.ts `execScript`'s `--session`): what CawCo did to the work without being asked
 * (ensure.ts `replaceNarrowed`). In core `workspaceCommandsDir`, which nothing
 * inside writes.
 */
export const noticeOf = (id: string): string =>
  join(workspaceCommandsDir(id), "notice");

/**
 * Makes workspace `id`'s commands folder (core `workspaceCommandsDir`) in its
 * state dir, which is there already: one that has ended is not made again.
 */
export const makeCommandsDir = (id: string): Promise<void> =>
  makeFolder(workspaceCommandsDir(id), { exclusive: true }).catch(
    (error: unknown) => {
      if (errnoCode(error) !== "EEXIST") {
        throw error;
      }
    }
  );

/** Adds `lines`, each ending its line, to workspace `id`'s notice ({@link noticeOf}). */
export const addNotice = async (id: string, lines: string): Promise<void> => {
  await makeCommandsDir(id);
  await appendFile(noticeOf(id), lines, { mode: 0o600 });
};

/** The words of the notice at `path`, taken off it, once; undefined when there is none. */
const takeAt = async (path: string): Promise<string | undefined> => {
  const taken = `${path}.${randomUUID()}`;
  try {
    await rename(path, taken);
  } catch (error) {
    if (isGone(error)) {
      return;
    }
    throw error;
  }
  const words = await readFile(taken, "utf8");
  await rm(taken, { force: true });
  return words;
};

/** The files of workspace `id`'s notice ({@link noticeOf}) by name: what waits, and what a command took, with its process on the end. */
const noticeFiles = async (id: string): Promise<string[]> => {
  const own = basename(noticeOf(id));
  const names = await readdir(workspaceCommandsDir(id)).catch(unlessGone([]));
  return names.filter((name) => name === own || name.startsWith(`${own}.`));
};

/** The process that took a notice's file, by the file's name. */
const TAKEN_BY = /\.(\d+)$/u;

/** Whether the notice's file `name` is anyone's to show: it waits, or whoever took it has ended (exec.ts `noticed`). */
const isLeft = (id: string, name: string): boolean => {
  const by = Number(TAKEN_BY.exec(name)?.[1] ?? 0);
  return name === basename(noticeOf(id)) || (by > 1 && !isAlive(listedPid(by)));
};

/**
 * Workspace `id`'s notice as no command has shown it, taken as an executor
 * takes it (exec.ts): `text`, for whoever says it in a command's place, and
 * `done`, once it is said. Until then it is there under this agent's process,
 * and the next command's to show if that ends first.
 */
export const noticeTaken = async (
  id: string
): Promise<{ done: () => Promise<void>; text: string }> => {
  const dir = workspaceCommandsDir(id);
  const taken: string[] = [];
  let text = "";
  for (const name of (await noticeFiles(id)).filter((one) => isLeft(id, one))) {
    const to = join(dir, `${name}.${randomUUID()}.${process.pid}`);
    const isMine = await rename(join(dir, name), to).then(
      () => true,
      unlessGone(false)
    );
    if (isMine) {
      taken.push(to);
      text += await readFile(to, "utf8");
    }
  }
  return {
    done: async () => {
      for (const path of taken) {
        await rm(path, { force: true });
      }
    },
    text,
  };
};

/**
 * Workspace `id`'s notice ({@link noticeTaken}), taken once: for a session
 * whose commands no executor starts one by one (Codex's, codex-place.ts). None
 * when nothing was said.
 */
export const takeNotice = async (id: string): Promise<string | undefined> => {
  const { done, text } = await noticeTaken(id);
  await done();
  return text.trim() || undefined;
};

/** Workspace `id`'s notice as far as no command is known to have shown it: what waits, and what a command took and has not ended with yet, or was ended with (exec.ts `noticed`). */
export const waitingNotice = async (id: string): Promise<string> => {
  const texts = await Promise.all(
    (await noticeFiles(id)).map((name) =>
      readFile(join(workspaceCommandsDir(id), name), "utf8").catch(
        unlessGone("")
      )
    )
  );
  return texts.join("");
};

/**
 * Until 0.1.26: a notice a build before 0.1.24 queued in the state dir, which
 * no command has shown, added to workspace `id`'s notice ({@link noticeOf}).
 */
export const moveOldNotice = async (id: string): Promise<void> => {
  const lines = await takeAt(join(stateDir(id), "notice"));
  if (lines) {
    await addNotice(id, lines);
  }
};

/** The runner's FIFO, in the part of the state dir a command reads. */
export const fifoOf = (id: string, gen: string): string =>
  join(roOf(id), `runner-${gen}.fifo`);

/**
 * An empty git template: srt denies writes to every `.git/hooks`, so a `git
 * clone` inside (SwiftPM checkouts, git dependencies) fails copying git's
 * template hooks unless it has none to copy (REPORT.md §5g).
 */
export const gitTemplateOf = (id: string): string =>
  join(roOf(id), "git-template");

/**
 * The system gitconfig every command's git reads (`GIT_CONFIG_SYSTEM`, git
 * 2.32+), read-only inside, in place of the host's: Apple's git (Command
 * Line Tools) and Homebrew's each ship one naming
 * `credential.helper=osxkeychain`, which reaches no keychain service inside
 * in any case (`KEYCHAIN_MACH_SERVICES`). It names no helper: a workspace
 * holds no credential, and every push across the network and its clone's
 * own origin go through the git door, which signs in on the host
 * (hub-git.ts). The user's gitconfig, read after it, still applies.
 * `GIT_CONFIG_COUNT` is left alone: srt and the session hand git their own
 * entries through it.
 */
export const gitSystemConfigOf = (id: string): string =>
  join(roOf(id), "gitconfig");

/** {@link gitSystemConfigOf}'s text. */
export const gitSystemConfig = (id: string): string =>
  `# CawCo workspace ${id}: the system gitconfig git reads inside the boundary.\n`;

export const WHITESPACE = /\s+/u;

/** The line the runner prints once a command can be handed to it. */
export const READY = "cawco-boundary-ready";

export const STOP_TIMEOUT_MS = 5000;

/** Linux: where the srt host names the sandbox it runs now ({@link Place}): `sandbox` in its working dir. */
export const placeOf = (id: string, gen: string): string =>
  join(generationDir(id, gen), HOST_FILES.sandbox);

/**
 * Linux: the pid namespace of the sandbox {@link placeOf} names, as
 * `/proc/<pid>/ns/pid` spells it, and its outer bwrap's pid, on one line, then
 * its name (protocol.ts `SANDBOX_NAME_ENV`) on the next; empty while the srt
 * host starts a sandbox. Written by the host before the place (protocol.ts
 * `HOST_FILES`). Until 0.1.26 the namespace stays: an executor a build before
 * this one wrote, back after a rollback, reads the first line alone.
 */
export const namespaceOf = (id: string, gen: string): string =>
  join(generationDir(id, gen), HOST_FILES.namespace);

/**
 * Linux: the protected binds of the sandbox {@link placeOf} names, one mount
 * point a line as `/proc/<pid>/mountinfo` spells it, written by the srt host
 * before the place, so the executor checks what that very sandbox holds.
 */
export const guardedOf = (id: string, gen: string): string =>
  join(generationDir(id, gen), HOST_FILES.guarded);

export const readPlace = async (
  id: string,
  gen: string
): Promise<Place | undefined> => {
  const text = await readFile(placeOf(id, gen), "utf8").catch(() => "");
  const [outer, inner, ...idle] = text
    .trim()
    .split(WHITESPACE)
    .map((pid) => Number.parseInt(pid, 10));
  if (!(outer && inner) || idle.some(Number.isNaN)) {
    return;
  }
  return { outer, inner, idle };
};

/** A session's `command`, as it runs inside the boundary (pi's bash tool): `--session`, so it shows the workspace's notice first. */
export const boundaryCommand = (boundary: Boundary, command: string): string =>
  `${shellQuote(boundary.exec)} --session ${shellQuote(command)}`;

/** Whether `path` is a plain file at `mode` that holds `content` already. */
const holdsAlready = async (
  path: string,
  content: string,
  mode: number
): Promise<boolean> => {
  try {
    const info = await lstat(path);
    return (
      info.isFile() &&
      // biome-ignore lint/suspicious/noBitwiseOperators: a file's permissions are its mode's low bits
      (info.mode & 0o7777) === mode &&
      info.size === Buffer.byteLength(content) &&
      (await readFile(path, "utf8")) === content
    );
  } catch {
    // Not there, or not readable: it is written.
    return false;
  }
};

/**
 * Makes `path` hold `content` at exactly `mode`, whole or not at all: a
 * reader never sees it half written. One that holds it already is left as it
 * is: every command in a workspace arms it again (ensure.ts `armHook`), some
 * fourteen files the same as the last time, and each write is a new file and
 * two flushes of the disk.
 */
export const writeWhole = async (
  path: string,
  content: string,
  mode: number
): Promise<void> => {
  if (!(await holdsAlready(path, content, mode))) {
    await writeStateFile(path, content, { mode });
  }
};

/** The machine's keeper endpoint: its directory, where every keeper's endpoint is, is hidden from a bounded command. */
export const sessiondPath = machineEndpoint;

/**
 * The machine's keepers as this module reaches them, dialled on first use: a
 * boundary or a judge starts on the current keeper, and one a retiring keeper
 * holds is found and stopped there.
 */
const keepers = new KeeperPool();

/** Every process every keeper holds. */
export const procsHeld = (): Promise<HeldProc[]> => keepers.held();

/** The keeper's process holding `procId`, on whichever keeper holds it. */
export const heldProc = (procId: string): Promise<HeldProc | undefined> =>
  keepers.holding(procId);

/** A connection to the keeper named `keeper`, if it is there. */
export const keeperOf = (
  keeper: KeeperName
): Promise<SessiondClient | undefined> => keepers.of(keeper);

/** The keeper every new boundary and judge starts on: the current one. */
export const sessiond = (): Promise<SessiondClient> => keepers.current();

/** Why a boundary can't start, by what it holds (core workspace-id.ts): a clone's runs a delegate, a place's a person's own folder, a design's the stage of a design folder. */
export const refusal = (id: string, why: string): Error => {
  switch (workspaceIdKindOf(id)) {
    case "place":
      return new Error(`place ${id} cannot be bounded on this machine: ${why}`);
    case "design":
      return new Error(
        `design ${shortId(id)}'s stage cannot run on this machine: ${why}`
      );
    case "clone":
    case undefined:
      return new Error(
        `workspace ${shortId(id)} cannot run a delegate on this machine: ${why}`
      );
  }
};

/**
 * `read`'s answer; a ../../core/src/state-file.ts `DamagedRecord` it finds is reported
 * ({@link reportDamaged}) and thrown on: what reads the record stops there,
 * and every other workspace goes on.
 */
export const reported = async <T>(read: Promise<T>): Promise<T> => {
  try {
    return await read;
  } catch (error) {
    if (isDamagedRecord(error)) {
      await reportDamaged(error);
    }
    throw error;
  }
};

/**
 * The record of workspace `id`'s running boundary; undefined when there is
 * none or it cannot be read, and a ../../core/src/state-file.ts `DamagedRecord`, reported, when it
 * is there and does not parse.
 */
export const readHeld = (id: string): Promise<Held | undefined> =>
  reported(
    readRecord(join(stateDir(id), "boundary.json"), heldOf(id)).catch(
      (error: unknown): Promise<Held | undefined> =>
        isDamagedRecord(error)
          ? Promise.reject(error)
          : Promise.resolve(undefined)
    )
  );

/** Whether a keeper, the current one or a retiring one, holds a live process under `procId`. */
export const holding = async (procId: string): Promise<boolean> =>
  Boolean(await heldProc(procId));

/**
 * The keeper's process running the boundary `held` names, on whichever keeper
 * runs it, when it is still the one that was started.
 */
export const running = async (
  id: string,
  held: Held
): Promise<HeldProc | undefined> => {
  const proc = await heldProc(boundaryProcId(id, held.gen));
  return proc?.pid === held.pid ? proc : undefined;
};

/**
 * Each workspace's start of a boundary under way: one at a time, and
 * whatever ensures one meanwhile waits for it. Its fiber waits on the start
 * and leaves the map as the start ends.
 */
const starting = runSync(
  FiberMap.make<string, Boundary>().pipe(Scope.provide(Scope.makeUnsafe()))
);

/** Workspace `id`'s start under way, if any. */
export const startUnderWay = (id: string): Promise<Boundary> | undefined => {
  const underWay = FiberMap.getUnsafe(starting, id);
  // The promise edge of the start under way (ensure.ts, holding.ts, control.ts, looks.ts).
  return Option.isSome(underWay)
    ? runPromise(Fiber.join(underWay.value))
    : undefined;
};

/** Whether a start of workspace `id`'s boundary is under way. */
export const isStarting = (id: string): boolean =>
  Option.isSome(FiberMap.getUnsafe(starting, id));

/**
 * Keeps `underWay` as workspace `id`'s start under way until it settles: the
 * one way a start is recorded, so none forgets its end. Whatever ensures one
 * meanwhile waits for `underWay`; `work` is what its caller goes on with,
 * and `ended`, if any, runs once `work` settles. Answers `work`. Each caller
 * has found no start under way first; one already recorded stays.
 */
export const withStart = <T>(
  id: string,
  underWay: Promise<Boundary>,
  work: Promise<T>,
  ended?: () => void
): Promise<T> => {
  runSync(
    FiberMap.run(
      starting,
      id,
      fromPromise(() => underWay),
      { onlyIfMissing: true }
    )
  );
  return ended ? work.finally(ended) : work;
};

/** Where an older boundary still running beside the current one is recorded ({@link Retiring}). */
export const retiringFileOf = (id: string, old: Pick<Held, "gen">): string =>
  join(stateDir(id), `retiring-${old.gen}.json`);

const RETIRING_FILE = /^retiring-[^/]+\.json$/u;

/** Every older boundary of workspace `id` recorded as still running beside the current one. */
export const readRetiring = async (id: string): Promise<Retiring[]> => {
  const names = await readdir(stateDir(id)).catch(() => []);
  const records = await Promise.all(
    names
      .filter((name) => RETIRING_FILE.test(name))
      .map((name) =>
        reported(readRecord(join(stateDir(id), name), heldOf(id))).catch(
          () => undefined
        )
      )
  );
  return records.filter((record): record is Retiring => Boolean(record));
};

/**
 * Each workspace's close under way (quiet, looks.ts `closeQuietly`, or an
 * archive's, holding.ts `closedWhile`): the fiber that waits on it, which
 * never fails. An ensure waits for it. A close that replaces another waits
 * for that one first (holding.ts `closedWhile`), so the one on record ends
 * last; the one it replaced runs on for whoever waits on it already.
 */
const closing = new Map<string, Fiber.Fiber<void, Rejected>>();

/** Workspace `id`'s close under way, if any. */
export const closeUnderWay = (id: string): Promise<void> | undefined => {
  const underWay = closing.get(id);
  // The promise edge of the close under way (ensure.ts, holding.ts, looks.ts, workspace.ts).
  return underWay && runPromise(Fiber.join(underWay));
};

/** Whether a close of workspace `id`'s boundary is under way. */
export const isClosing = (id: string): boolean => closing.has(id);

/**
 * Keeps `underWay` as workspace `id`'s close under way, in place of any before
 * it, until `work` settles: the one way a close is recorded, so none forgets
 * its end. One that replaced it stays on record. Answers `work`.
 */
export const withClose = <T>(
  id: string,
  underWay: Promise<void>,
  work: Promise<T>
): Promise<T> => {
  const fiber = runFork(fromPromise(() => underWay));
  closing.set(id, fiber);
  return work.finally(() => {
    if (closing.get(id) === fiber) {
      closing.delete(id);
    }
  });
};
