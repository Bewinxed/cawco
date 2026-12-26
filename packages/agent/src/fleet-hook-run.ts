/**
 * The fleet's command hooks, run by CawCo for a harness with no hooks of its
 * own (pi's inline extension, pi-runtime.ts `FleetHooks`), as Claude Code
 * runs one: its event's JSON on stdin (code.claude.com/docs/en/hooks,
 * "Hook input"), `CLAUDE_PROJECT_DIR` naming the session's folder, Claude
 * Code's tool names (core `hookToolCall`), its timeout or ten minutes, and
 * its exit and output read as Claude Code reads them (core `hookVerdict`).
 * In a workspace each runs inside the boundary, through the shell prefix
 * every shell-form hook of its Claude Code sessions runs through
 * (boundary/hook-judge.ts `claudePrefixScript`), whose stdin reaches the command.
 * CawCo's OpenCode plugin runs the same steps with its own env and process
 * group (opencode-plugin-module.ts), from the same core readings.
 */
import { spawn } from "node:child_process";
import {
  type HookCommandHandler,
  type HookEvent,
  type HookHarness,
  type HookVerdict,
  hookTestPasses,
  hookUnsupported,
  hookVerdict,
} from "@cawco/core/hooks";
import { lastOutput } from "@cawco/core/output-tail";
import { sessionEnvironment } from "@cawco/core/session-env";
import { signalGroup, spawnedPid } from "@cawco/core/signal";
import { Effect } from "effect";
import { runPromise } from "./daemon-runtime";
import { commandLineOf } from "./fleet-hook-guard";
import type { SetHook } from "./fleet-set-rows";

/** Claude Code's own default for a command hook: "`command`, `http`, `mcp_tool`: 10 minutes" (code.claude.com/docs/en/hooks-guide). */
// @limit external: Claude Code's default for a command hook, 10 minutes (https://code.claude.com/docs/en/hooks-guide)
const DEFAULT_TIMEOUT_S = 600;

/** What one command hook's run printed and how it ended; `exit` null when it was killed. */
interface Ran {
  exit: number | null;
  stderr: string;
  stdout: string;
}

/** Where and how a session's hooks run. */
export interface HookPlace {
  /** The workspace's boundary, when the session runs in one: each hook runs inside it, through its shell `prefix`. */
  boundary?: { readonly prefix: string };
  cwd: string;
  /** What each hook's environment is made of: CawCo's own process's as a session is started with it (core `sessionEnvironment`), unless the harness says. */
  env?: Readonly<Record<string, string | undefined>>;
  /** The session's abort: a hook still running when it fires is ended. */
  signal?: AbortSignal;
}

/**
 * One command hook run with `input` on its stdin, to its close; the promise
 * edge of a callback the child's close resumes.
 */
const runCommand = (
  handler: HookCommandHandler,
  input: string,
  place: HookPlace
): Promise<Ran> => runPromise(commandRun(handler, input, place));

/** {@link runCommand}'s run: interrupted, it ends the hook's group as its timeout does. */
const commandRun = Effect.fnUntraced(function* (
  handler: HookCommandHandler,
  input: string,
  place: HookPlace
) {
  return yield* Effect.callback<Ran>((resume) => {
    const line = commandLineOf(handler);
    const [file, args]: [string, string[]] = place.boundary
      ? [place.boundary.prefix, [line]]
      : ["bash", ["-c", line]];
    const child = spawn(file, args, {
      cwd: place.cwd,
      env: {
        ...(place.env ?? sessionEnvironment(process.env)),
        CLAUDE_PROJECT_DIR: place.cwd,
      },
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    // Its own group (`detached`): the timeout and the session's abort end
    // what it started too.
    const stop = () => {
      const leader = spawnedPid(child);
      if (leader !== undefined && child.exitCode === null) {
        signalGroup(leader, "SIGKILL");
      }
    };
    const timer = setTimeout(
      stop,
      (handler.timeout ?? DEFAULT_TIMEOUT_S) * 1000
    );
    place.signal?.addEventListener("abort", stop, { once: true });
    child.on("error", (error) => {
      stderr += String(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      place.signal?.removeEventListener("abort", stop);
      resume(Effect.succeed({ exit: code, stdout, stderr }));
    });
    child.stdin.on("error", () => {
      // A hook that reads none of its input closes stdin early.
    });
    child.stdin.end(input);
    return Effect.sync(() => {
      clearTimeout(timer);
      place.signal?.removeEventListener("abort", stop);
      stop();
    });
  });
});

/**
 * Every hook of `event` that `harness` takes, of `hooks`, whose matcher
 * passes `match` (a tool's Claude Code name, a session start's source; none
 * for an event with no matcher).
 */
export const dueHooks = (
  harness: HookHarness,
  hooks: readonly SetHook[],
  event: HookEvent,
  match: string | undefined
): SetHook[] =>
  hooks.filter(
    (hook) =>
      hook.event === event &&
      !hookUnsupported(harness, hook) &&
      (match === undefined || hookTestPasses(hook.test, match))
  );

/**
 * {@link dueHooks}, run at once with `input` (the event's JSON
 * after its common fields), as Claude Code runs matching hooks "in
 * parallel". Their verdicts joined: any block blocks, with every reason; an
 * `async` hook runs on and gives none. A hook that failed to start or ended
 * other than 0 or 2 is said on the log and blocks nothing.
 */
export const runFleetHooks = async (
  harness: HookHarness,
  hooks: readonly SetHook[],
  event: HookEvent,
  match: string | undefined,
  input: Record<string, unknown>,
  place: HookPlace & { sessionId: string }
): Promise<HookVerdict> => {
  const due = dueHooks(harness, hooks, event, match);
  if (due.length === 0) {
    return {};
  }
  const stdin = JSON.stringify({
    session_id: place.sessionId,
    transcript_path: "",
    cwd: place.cwd,
    hook_event_name: event,
    ...input,
  });
  // Each verdict in the order its hook finished: "the last one to finish
  // takes effect" for a rewrite (code.claude.com/docs/en/hooks-guide).
  const finished: HookVerdict[] = [];
  await Promise.all(
    due.map(async (hook): Promise<void> => {
      const { handler } = hook;
      if (handler.type !== "command") {
        return;
      }
      const running = runCommand(handler, stdin, place);
      if (handler.async) {
        running.catch(() => undefined);
        return;
      }
      const ran = await running;
      if (ran.exit !== 0 && ran.exit !== 2) {
        console.warn(
          `[${harness}] fleet hook ${hook.name} on ${event} ended ${ran.exit ?? "killed"}: ${lastOutput(ran.stderr.trim())}`
        );
      }
      finished.push(hookVerdict(event, ran));
    })
  );
  const blocks = finished.flatMap((one) => (one.block ? [one.block] : []));
  const contexts = finished.flatMap((one) =>
    one.context ? [one.context] : []
  );
  // A workspace session takes no rewrite: its boundary judged the call as
  // asked (core `hookWorkspaceWords`).
  const rewrite = place.boundary
    ? undefined
    : finished.findLast((one) => one.updatedInput)?.updatedInput;
  return {
    ...(blocks.length > 0 ? { block: blocks.join("\n") } : {}),
    ...(contexts.length > 0 ? { context: contexts.join("\n\n") } : {}),
    ...(rewrite ? { updatedInput: rewrite } : {}),
  };
};
