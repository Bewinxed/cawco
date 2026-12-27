/**
 * Which claude sessions were launched with the workspace's hook, as the
 * settings their command lines name show.
 */

import { accessSync, constants } from "node:fs";
import { readFile } from "node:fs/promises";
import { commandLine as commandLineOf } from "@cawco/core/process-identity";
import { z } from "zod";
import {
  launchHooksIn,
  launchHooksText,
  launchSettingsIn,
} from "../claude-launch-files";
import { type ClaudeReads, launchedReads } from "../harnesses/claude-reads";
import { HOOK_TIMEOUT_S, perl } from "./hook-judge";
import type { Boundary } from "./state";

/**
 * The tools the boundary hook runs on (a JavaScript regular expression,
 * code.claude.com/docs/en/hooks#matcher-patterns: "Contains any other
 * character | JavaScript regular expression, unanchored"). The shell tools,
 * which it lets through only while the CLI runs them through the workspace's
 * shell prefix, and PowerShell, which it refuses; and every tool that names
 * a local path, which it judges by the
 * workspace's policy: the file tools, LSP, Artifact and SendUserFile (which
 * send a file out), EnterWorktree, and every MCP tool, whose arguments the
 * judge reads for paths. Claude Code runs those in the CLI, on the host. No
 * other tool takes a path (code.claude.com/docs/en/tools-reference), and the
 * hook and its judge run on none of them. A hook's deny holds in every
 * permission mode ("a hook deny applies even in bypassPermissions mode",
 * code.claude.com/docs/en/agent-sdk/permissions).
 */
const HOOKED_TOOLS =
  "^(Bash|Monitor|PowerShell|Read|Write|Edit|MultiEdit|NotebookEdit|NotebookRead|Glob|Grep|LS|LSP|Artifact|SendUserFile|EnterWorktree|mcp__.*)$";

/**
 * The tool that names no path but puts a skill's file, wherever the CLI
 * found it, in front of the model (core workspace-judge.ts `Loaded`): the
 * hook's other matcher, an entry beside {@link HOOKED_TOOLS}, whose words an
 * earlier release knows a CLI's hook by when CawCo goes back to it.
 */
const SKILL_TOOL = "Skill";

/** The hook's arguments before its script: perl's taint mode, which the script's own `#!` line names too. */
const HOOK_ARGS = ["-T"];

/**
 * The compactions the hook runs before (`PreCompact`'s matcher, its
 * `trigger`): the person's `/compact` and the CLI's own. Named, rather than
 * left to match every one, so the hook's entry is known in a launch's settings
 * ({@link LAUNCHED_COMPACT_HOOK}).
 */
const COMPACT_TRIGGERS = "manual|auto";

/**
 * The `query()` options that bound a claude session, none for a session with
 * no boundary: flag settings with a PreToolUse hook on {@link HOOKED_TOOLS}
 * and {@link SKILL_TOOL},
 * and the hook events in the stream, which is how the session hears that the
 * hook failed. The CLI runs the hook itself, so it holds while the agent that
 * started the session restarts. The adapter hands the hook over in the
 * session's one plugin (harnesses/claude-hooks-lock.ts), and merges the
 * other settings with the ones every session carries into the CLI's one
 * `--settings`. A local settings file cannot turn the hook off, because
 * flag settings outrank it.
 *
 * The hook runs in exec form, `perl -T <hook>`: "A command hook runs as exec
 * form when `args` is set … Claude Code resolves `command` as an executable
 * on `PATH` and spawns it directly", and "exec-form hooks run without the
 * prefix" (code.claude.com/docs/en/hooks, /env-vars), so the judge never runs
 * inside the boundary it decides about. `onFailure: "block"` refuses the call
 * on any failure of the hook, a script gone ("Can't open perl script", exit
 * 2) or a perl gone (it cannot start) among them: "To block the action
 * instead, set `"onFailure": "block"`" (/hooks, "Block the action when a
 * hook fails").
 *
 * The same hook runs before each compaction ({@link COMPACT_TRIGGERS}):
 * Claude Code reads its instruction files again once it has compacted
 * (InstructionsLoaded's `load_reason` "compact"), mid-turn, with no tool
 * call between, so a link made since the turn began would reach the request
 * after it. The judge refuses the compaction while an instruction file in
 * the clone leads to a file the workspace does not read (boundary-judge.ts),
 * and the hook's exit 2 blocks it ("Reactive compact blocked by PreCompact
 * hook", Claude Code 2.1.326, whose threshold compaction runs as its
 * reactive one), even when the request cannot go out uncompacted: the CLI
 * compacts past a block only in its own remote sessions
 * (`CLAUDE_CODE_REMOTE`), which CawCo never starts. The turn then ends
 * "Prompt is too long" with no request carrying the file, and the next turn
 * is refused (agent session.ts `instructionsRefused`); the project's
 * `assets/tsk-528/probe`, `cc-compact-full` and `cc-compact-ptl`.
 */
export const claudeBoundaryOptions = (boundary: Boundary | undefined) => {
  if (!boundary) {
    return {};
  }
  const hook = {
    type: "command" as const,
    command: perl(),
    args: [...HOOK_ARGS, boundary.hook],
    onFailure: "block" as const,
    timeout: HOOK_TIMEOUT_S,
  };
  return {
    includeHookEvents: true,
    settings: {
      disableAllHooks: false,
      hooks: {
        PreToolUse: [
          { matcher: HOOKED_TOOLS, hooks: [hook] },
          { matcher: SKILL_TOOL, hooks: [hook] },
        ],
        PreCompact: [{ matcher: COMPACT_TRIGGERS, hooks: [hook] }],
      },
    },
  };
};

/** The matchers the hook has been launched on that judge the file tools: every tool, as builds before this one wrote it, and {@link HOOKED_TOOLS}. */
const GATING_MATCHERS = new Set(["*", HOOKED_TOOLS]);

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** A JSON string, as it stands in the `--settings` JSON. */
const JSON_STRING = String.raw`"(?:[^"\\]|\\.)*"`;

/**
 * The boundary hook's entry in the JSON of the hooks {@link claudeBoundaryOptions}
 * launches a CLI with, its plugin's or, as earlier builds had it, its
 * `--settings`: its matcher — {@link HOOKED_TOOLS}, `*` or `Bash|Monitor`
 * as earlier builds wrote it — its command, still JSON-quoted, and its
 * exec form's `args`, when it has them.
 */
const LAUNCHED_HOOK = new RegExp(
  `"matcher":"(${escapeRegExp(HOOKED_TOOLS)}|\\*|Bash\\|Monitor)","hooks":\\[\\{"type":"command","command":(${JSON_STRING})(?:,"args":(\\[(?:${JSON_STRING}(?:,${JSON_STRING})*)?\\]))?`,
  "u"
);

/** The shell form before the exec form: `'<hook>' || exit 2`. */
const HOOK_COMMAND = /^'([^']+\/hook)' \|\| exit 2$/u;

/** One word of a command ../../core/src/shell-quote.ts `shellQuote` built: `'…'`, with `'\''` for a quote. */
const QUOTED_WORD = /'((?:[^']|'\\'')*)'/gu;

/**
 * An entry on `matcher`: its command, still JSON-quoted, and its exec form's
 * `args`. The boundary's is the one that runs the tools' hook; a project's
 * placed hook may stand before it.
 */
const launchedOn = (matcher: string): RegExp =>
  new RegExp(
    `"matcher":"${escapeRegExp(matcher)}","hooks":\\[\\{"type":"command","command":(${JSON_STRING}),"args":(\\[(?:${JSON_STRING}(?:,${JSON_STRING})*)?\\])`,
    "gu"
  );

/** The `PreCompact` entries on {@link COMPACT_TRIGGERS}. */
const LAUNCHED_COMPACT_HOOK = launchedOn(COMPACT_TRIGGERS);

/** The `PreToolUse` entries on {@link SKILL_TOOL}. */
const LAUNCHED_SKILL_HOOK = launchedOn(SKILL_TOOL);

const HOOK_EVENTS_FLAG = /(^| )--include-hook-events( |$)/u;

const QUOTED_WORDS = /^(?:'(?:[^']|'\\'')*' ?)+$/u;

/** A boundary hook a claude CLI was launched with ({@link launchedHook}). */
export interface LaunchedHook {
  /**
   * Whether the CLI reports its hooks in its stream (`--include-hook-events`).
   * One launched before cawco asked for that says a hook failed only in its
   * transcript, as a `hook_non_blocking_error` record.
   */
  readonly events: boolean;
  /**
   * Whether the hook runs before each compaction too ({@link COMPACT_TRIGGERS}).
   * One launched before it did lets a compaction read an instruction file
   * linked out of the workspace mid-turn: such a CLI is relaunched onto the
   * hook that runs there ({@link hookFailsOpen}).
   */
  readonly gatesCompaction: boolean;
  /**
   * Whether the hook judges the CLI's file tools and MCP calls
   * ({@link GATING_MATCHERS}). One launched on `Bash|Monitor` alone leaves
   * them unjudged: such a CLI is relaunched onto the hook that judges them
   * ({@link hookFailsOpen}).
   */
  readonly gatesFiles: boolean;
  /**
   * Whether the hook judges the skills the CLI loads too ({@link
   * SKILL_TOOL}). One launched before it did lets a skill that a command
   * linked out of the workspace mid-turn be loaded: such a CLI is relaunched
   * onto the hook that judges them ({@link hookFailsOpen}).
   */
  readonly gatesSkills: boolean;
  /** What names the hook when it fails: in its own words, or the shell's when what it runs is gone. */
  readonly names: readonly string[];
  /**
   * What the hook runs, each checked as the CLI would use it, when its
   * failing lets a command through. The workspace's hook-judge.ts `hookScript`
   * refuses on any failure and needs none. The form before it — cawco's own
   * binary, by the version that launched the CLI, then `boundary-hook` —
   * fails open with whatever it names gone.
   */
  readonly needs: readonly { readonly path: string; readonly mode: number }[];
  /**
   * The plugin folder its CLI has its hooks from
   * (harnesses/claude-hooks-lock.ts). An earlier build launched it with them
   * in its settings: such a CLI is relaunched onto its plugin
   * (harnesses/claude.ts `askRelaunch`).
   */
  readonly plugin?: string;
  /**
   * Whether the CLI runs its shell commands through the workspace's shell
   * prefix (hook-judge.ts `claudePrefixScript`): one launched with the exec-form hook
   * was launched with the prefix too (claude.ts `sessionEnv`). One launched
   * before either has its shell calls rewritten through the executor as its
   * build did (the judge tells it by its environment naming no prefix), and
   * is relaunched as its turn ends ({@link hookFailsOpen}).
   */
  readonly prefixed: boolean;
  /**
   * The limits on what it reads by itself that it was launched with
   * (claude-reads.ts). One launched before they went in its settings file
   * has none that can be told or changed as it runs, and is relaunched at
   * rest (harnesses/claude.ts `askRelaunch`).
   */
  readonly reads?: ClaudeReads;
}

/** Whether `hooks` run the hook `command` with `args` on `entries` too ({@link launchedOn}). */
const hookedOn = (
  entries: RegExp,
  hooks: string,
  command: string,
  args: readonly string[]
): boolean =>
  [...hooks.matchAll(entries)].some(
    ([, quoted, quotedArgs]) =>
      quoted !== undefined &&
      quotedArgs !== undefined &&
      z.string().parse(JSON.parse(quoted)) === command &&
      Bun.deepEquals(z.array(z.string()).parse(JSON.parse(quotedArgs)), args)
  );

/** What the CLI with `commandLine` was launched with, as text: its settings, and its hooks, in its plugin or among those settings; undefined for one whose files are gone. */
const launchedText = async (
  commandLine: string
): Promise<
  | {
      readonly hooks: string;
      readonly plugin?: string;
      /** Its settings file's text; none where they are on the command line. */
      readonly settings?: string;
    }
  | undefined
> => {
  const file = launchSettingsIn(commandLine);
  const plugin = launchHooksIn(commandLine);
  try {
    const settings = file ? await readFile(file, "utf8") : undefined;
    return {
      hooks: plugin ? await launchHooksText(plugin) : (settings ?? commandLine),
      plugin,
      settings,
    };
  } catch {
    // Gone, or not to be read: nothing says what it runs.
  }
};

/**
 * The boundary hook the claude CLI `pid` was launched with, read off what
 * {@link claudeBoundaryOptions} wrote: in the plugin its command line names
 * (claude-launch-files.ts), in the settings file it names or on the command
 * line itself, where earlier builds put it. Nothing for a CLI launched
 * without one, `unread` for one whose plugin or settings file is gone, and
 * `unknown` for one whose
 * hook is in no form cawco has written.
 */
export const launchedHook = async (
  pid: number
): Promise<LaunchedHook | "unknown" | "unread" | undefined> => {
  const commandLine =
    process.platform === "linux"
      ? (await readFile(`/proc/${pid}/cmdline`, "utf8")).replaceAll("\0", " ")
      : ((await commandLineOf(pid)) ?? "");
  const launched = await launchedText(commandLine);
  if (!launched) {
    return "unread";
  }
  const { hooks, plugin, settings } = launched;
  const [, matcher, quoted, quotedArgs] = LAUNCHED_HOOK.exec(hooks) ?? [];
  if (!quoted) {
    return;
  }
  const events = HOOK_EVENTS_FLAG.test(commandLine);
  const gatesFiles = matcher !== undefined && GATING_MATCHERS.has(matcher);
  const command = z.string().parse(JSON.parse(quoted));
  if (quotedArgs) {
    const args = z.array(z.string()).parse(JSON.parse(quotedArgs));
    const hook = args.at(-1);
    if (!(
      command === perl() &&
      args.length === HOOK_ARGS.length + 1 &&
      HOOK_ARGS.every((arg, at) => args[at] === arg) &&
      hook?.endsWith("/hook")
    )) {
      return "unknown";
    }
    return {
      events,
      gatesCompaction: hookedOn(LAUNCHED_COMPACT_HOOK, hooks, command, args),
      gatesFiles,
      gatesSkills: hookedOn(LAUNCHED_SKILL_HOOK, hooks, command, args),
      ...(plugin ? { plugin } : {}),
      names: [hook],
      needs: [],
      prefixed: true,
      reads: settings === undefined ? undefined : launchedReads(settings),
    };
  }
  const hook = HOOK_COMMAND.exec(command)?.[1];
  if (hook) {
    return {
      events,
      gatesCompaction: false,
      gatesFiles,
      gatesSkills: false,
      names: [hook],
      needs: [],
      prefixed: false,
    };
  }
  const words = QUOTED_WORDS.test(command)
    ? [...command.matchAll(QUOTED_WORD)].map(([, word]) =>
        word.replaceAll("'\\''", "'")
      )
    : [];
  const [binary, verb] = words;
  if (
    !binary ||
    words.length !== 4 ||
    !(verb === "boundary-hook" || verb?.endsWith("/boundary-hook.ts"))
  ) {
    return "unknown";
  }
  return {
    events,
    gatesCompaction: false,
    gatesFiles,
    gatesSkills: false,
    names: [binary, verb],
    needs: [
      { path: binary, mode: constants.X_OK },
      ...(verb === "boundary-hook"
        ? []
        : [{ path: verb, mode: constants.R_OK }]),
    ],
    prefixed: false,
  };
};

/** The hook a session launched with a workspace boundary runs: its script, which needs nothing, beside the workspace's shell prefix. */
export const workspaceHook = (
  boundary: Boundary | undefined,
  plugin?: string,
  reads?: ClaudeReads
): LaunchedHook | undefined =>
  boundary
    ? {
        events: true,
        gatesCompaction: true,
        gatesFiles: true,
        gatesSkills: true,
        ...(plugin ? { plugin } : {}),
        names: [boundary.hook],
        needs: [],
        prefixed: true,
        reads,
      }
    : undefined;

/**
 * Whether a CLI running `hook` lets a call outside the workspace's policy or
 * its rules: its hook runs what can go missing ({@link LaunchedHook.needs}),
 * it runs on shell tools alone ({@link LaunchedHook.gatesFiles}), it does
 * not run before a compaction ({@link LaunchedHook.gatesCompaction}) or a
 * skill's load ({@link LaunchedHook.gatesSkills}), or the CLI
 * runs its shell commands through no shell prefix of the workspace's
 * ({@link LaunchedHook.prefixed}), so its shell calls meet its permission
 * rules as the judge rewrote them, not as the model wrote them. Such a CLI
 * is relaunched onto the workspace's hook and prefix between turns.
 */
export const hookFailsOpen = (hook: LaunchedHook): boolean =>
  hook.needs.length > 0 ||
  !hook.gatesFiles ||
  !hook.gatesCompaction ||
  !hook.gatesSkills ||
  !hook.prefixed;

/** Why the hook a CLI was launched with ({@link launchedHook}) cannot be trusted to hold, if so. */
export const hookLost = (
  launched: Awaited<ReturnType<typeof launchedHook>>,
  bounded: boolean
): string | undefined => {
  if (!launched) {
    return bounded ? "it shows none" : undefined;
  }
  if (launched === "unknown") {
    return "its boundary hook is in no form cawco writes";
  }
  if (launched === "unread") {
    return "the files it was started with, which name the hook, are gone";
  }
  const missing = hookMissing(launched);
  return missing && `${missing} is gone`;
};

/** The first thing `hook` needs that is no longer there to run, if any. */
export const hookMissing = (hook: LaunchedHook): string | undefined =>
  hook.needs.find(({ path, mode }) => {
    try {
      accessSync(path, mode);
      return false;
    } catch {
      return true;
    }
  })?.path;
