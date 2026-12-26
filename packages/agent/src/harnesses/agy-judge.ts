/**
 * The judge of an agy session: its answer to each `PreToolUse` call agy's
 * hook hands it (agy-hook.ts). agy runs its own tools and ignores an ACP
 * client's file system and terminal, and its own modes hold no workspace
 * (its plan mode wrote files, its auto mode ran a shell write outside: the
 * project's `assets/b3380ec3/agy-harness-parity.md` §P-a0, §P-b), so CawCo's
 * mode, the workspace boundary and the fleet's denials are this judge's
 * answers, and agy runs in its own `default` mode under `strict`, where it
 * asks before each call that touches anything and the host answers from the
 * decision given here (agy-decisions.ts).
 *
 * Every answer is an explicit decision, and only one of agy's: `deny` with
 * the reason the model reads, `allow` with an `overwrite` of a workspace
 * command, `force_ask`, or `allow`. agy reads `{}` before a call as a
 * denial up to 1.5.29 and as `allow` from 1.5.30 (its changelog), and its
 * `ask` yields to a rule it keeps, so neither stands for anything.
 * It is an allowlist: a tool agy offers that its table
 * (core harness/agy.ts `AGY_TOOLS`) does not name is denied in words that
 * say so, since agy's list moves by release.
 *
 * Each answer is proven on agy 1.5.18 over ACP (the project's
 * `assets/3c6f6f4e/*.summary.txt`): `deny` stopped the call and the model
 * read the reason; `overwrite` ran a workspace's command through its
 * executor, `allow` and `force_ask` alike (an approved `force_ask` ran the
 * rewritten command, `pb-ws-ask`), with agy's notice "A pre-tool hook
 * changed the arguments … Changed: CommandLine, RunPersistent."; and
 * `force_ask` raised one `session/request_permission` whose `toolCallId`
 * is the hook's `toolCall.id` (`pb-default`).
 */
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { askToolOn } from "@cawco/core/cawco-tools";
import { deniedInsteadBy, deniedToolsBy } from "@cawco/core/delegate-types";
import {
  AGY,
  AGY_BROWSER_PREFIX,
  AGY_DENIED_TOOLS,
  AGY_TASK_INPUT_ACTION,
  AGY_TOOLS,
  type AgyToolClass,
} from "@cawco/core/harness/agy";
import type { SharedMode } from "@cawco/core/harness/modes";
import { shellQuote } from "@cawco/core/shell-quote";
import { unhandled } from "@cawco/core/unhandled";
import { agyWords } from "@cawco/core/words/agy";
import { deniedToolWords } from "@cawco/core/words/denied-tools";
import { stepWaitWords } from "@cawco/core/words/step-waits";
import {
  heldInstructions,
  judgeCall,
  opened,
  type Policy,
  resolveReal,
} from "@cawco/core/workspace-judge";
import { Option, Schema } from "effect";
import { type AgyFolders, agyRuling } from "./agy-rules";

/** What agy hands its `PreToolUse` and `PostToolUse` hooks on stdin (its hooks doc, "Input/Output Contract"). */
const HookInput = Schema.Struct({
  hookEventName: Schema.Literals(["PreToolUse", "PostToolUse"]),
  cwd: Schema.String,
  /** The conversation making the call: a session's own, or its subagent's (agy 1.5.18, `assets/338276e4/p0a.calls.jsonl`). */
  conversationId: Schema.optional(Schema.String),
  toolCall: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    args: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  }),
  /** After a call: what it failed of, in agy's words; empty for one that did not (agy-fleet-hooks.ts). */
  error: Schema.optional(Schema.String),
});

/** A call as agy handed its hook, as the judge reads it. */
export type AgyHookInput = typeof HookInput.Type;

const decodeToolEvent = Schema.decodeUnknownOption(
  Schema.fromJsonString(HookInput)
);

/** One answer, as agy reads it from the hook's stdout. */
export type AgyAnswer =
  | { readonly decision: "deny"; readonly reason: string }
  | {
      readonly decision: "allow";
      readonly overwrite?: Readonly<Record<string, unknown>>;
    }
  | {
      readonly decision: "force_ask";
      readonly overwrite?: Readonly<Record<string, unknown>>;
    };

/**
 * The answer to every event of agy's that takes no decision (`PostToolUse`,
 * `PreInvocation`, `Stop`): an empty object. agy 1.5.18 logs a `decision`
 * there as a hook that failed ("unknown field \"decision\"": after a call,
 * the project's `assets/8c459ba3/q2-agy-log-excerpt.txt`; at a model call's
 * start, `assets/8a34ae57/run-acp.log`) and takes `{}` quietly.
 */
export type AgyAfterAnswer = Readonly<Record<never, never>>;

/** The answer to a model call's start that puts words in the conversation before it: agy gives them to its model as the system's, stores them as a `SYSTEM_MESSAGE` step, and says nothing of them over ACP (1.6.4). */
export interface AgyInjection {
  readonly injectSteps: readonly {
    readonly systemMessage: { readonly systemMessage: string };
  }[];
}

/** `words` put in the conversation before a model call ({@link AgyInjection}). */
export const injecting = (words: string): AgyInjection => ({
  injectSteps: [{ systemMessage: { systemMessage: words } }],
});

/** The one answer to an event that takes no decision ({@link AgyAfterAnswer}). */
export const NO_DECISION: AgyAfterAnswer = {};

/** A workspace session's boundary, as the judge holds it to it. */
interface AgyWorkspace {
  /**
   * The workspace's executor (agent boundary/exec.ts `execScript`): every
   * `run_command` is rewritten to run through it, inside the boundary.
   */
  readonly exec: string;
  /** The workspace's policy, read again for each call, since the agent writes it again as the machine changes. */
  readonly policy: () => Policy;
}

/** What one session's judge knows when a call comes in. */
export interface AgySession {
  /**
   * The tools denied to it, in agy's names ({@link agyDeniedTools}): the
   * fleet's and its delegate type's. An MCP server's every tool is
   * `mcp_<server>_*`.
   */
  readonly denied: ReadonlySet<string>;
  /**
   * The folders it works in, whose Antigravity rules of the person's it is
   * held to (agy-rules.ts); none for a run that is no session of theirs.
   */
  readonly folders?: AgyFolders;
  /** Its permission mode, as CawCo names it (core harness/modes.ts `modeOn` has made `auto` Bypass). */
  readonly mode: SharedMode;
  /**
   * The dirs of its home that are the session's to read (core
   * workspace-judge.ts `Call.ownReads`): its MCP servers' schemas, agy's own
   * skills, and, once agy has opened its conversation, what agy saves there
   * of its outputs and background commands.
   */
  readonly ownReads: readonly string[];
  /** Hears of a call a rule of the person's refused, and why. */
  readonly ruledOut?: (call: AgyHookInput, why: string) => void;
  /**
   * The tool to use instead of one of {@link denied}, by that name
   * ({@link agyInstead}): what its refusal names.
   */
  readonly useInstead: ReadonlyMap<string, string>;
  /** Its workspace's boundary, when it is a work item's session. */
  readonly workspace: AgyWorkspace | undefined;
}

/**
 * A denied-tool list written in Claude Code's names (the fleet's, a
 * delegate type's: agent denied-tools.ts `sessionFleetDenials`), in agy's
 * names, for {@link AgySession.denied}.

 */
export const agyDeniedTools = (names: readonly string[]): ReadonlySet<string> =>
  new Set(deniedToolsBy(AGY_DENIED_TOOLS, names).tools);

/**
 * Each replacement of a denial written in Claude Code's names (the fleet's,
 * a delegate type's), by the agy names that denial is, for
 * {@link AgySession.useInstead}: a `WebSearch` denied as agy's `search_web`
 * keeps its replacement there.
 */
export const agyInstead = (
  useInstead: Readonly<Record<string, string>>
): Record<string, string> => deniedInsteadBy(AGY_DENIED_TOOLS, useInstead);

const deny = (reason: string): AgyAnswer => ({ decision: "deny", reason });

/** The answer to a line the hook sent that is no event agy sends ({@link agyHookEventOf}): a denial, so a call the judge could not read never runs. */
export const UNREAD_EVENT = deny(
  "cawco: this call did not run, because the judge could not read what agy handed its hook."
);

const ALLOW: AgyAnswer = { decision: "allow" };

/** Why each class agy offers is denied in every CawCo session, in the words the model reads. */
const CLASS_DENIED: Partial<Record<AgyToolClass, string>> = {
  subagent:
    "agy's own subagents, workflows and swarms are off in CawCo: hand work off with CawCo's `delegate` tool instead.",
  browser:
    "agy's own browser is off in CawCo: use the chrome-devtools tools CawCo gives this session instead.",
  question: `agy's own question and permission tools are off in CawCo: ask the person with ${askToolOn("agy")} instead, with \`recommended: true\` on the option you recommend.`,
  config:
    "agy's own plugins, marketplace and agent definitions are off in CawCo: they would change agy's setup for later sessions.",
  schedule: stepWaitWords.instead,
};

/**
 * What each mode does with a call of each class that a mode governs: run
 * it, ask the person first, or refuse it. A mode means on agy what it means
 * on every harness (core harness/modes.ts): `default` asks before a command
 * or an edit, `acceptEdits` before a command, `plan` runs neither, Bypass
 * and Full Send ask nothing. Input to a running command follows the command
 * it feeds, which was asked for as it started. Every other class runs in
 * every mode.
 */
const MODE_ACTION: Readonly<
  Record<
    SharedMode,
    Readonly<Record<"shell" | "terminal" | "write", "run" | "ask" | "refuse">>
  >
> = {
  default: { shell: "ask", terminal: "run", write: "ask" },
  acceptEdits: { shell: "ask", terminal: "run", write: "run" },
  plan: { shell: "refuse", terminal: "refuse", write: "refuse" },
  bypassPermissions: { shell: "run", terminal: "run", write: "run" },
  fullSend: { shell: "run", terminal: "run", write: "run" },
};

/** The part of {@link MODE_ACTION} a class answers to, if any. */
const governed = (
  kind: AgyToolClass
): "shell" | "terminal" | "write" | undefined => {
  switch (kind) {
    case "shell":
      return "shell";
    case "terminal":
      return "terminal";
    case "write":
    case "image":
      return "write";
    case "read":
    case "task":
    case "mcp":
    case "mcp-call":
    case "web":
    case "list":
    case "turn":
    case "schedule":
    case "subagent":
    case "browser":
    case "question":
    case "config":
      return undefined;
    default:
      return unhandled("kind", kind);
  }
};

/** agy's MCP tool name, `mcp_<server>_<tool>` (its `mcp_%s_%s`; P-d named `mcp_cawco-probe_probe_echo`). */
const mcpName = (server: string, tool: string): string =>
  `${AGY_DENIED_TOOLS.mcpPrefix}${server}${AGY_DENIED_TOOLS.mcpSeparator}${tool}`;

/**
 * The tool a call reaches and its arguments: `call_mcp_tool`, agy's call of
 * an MCP tool by its server and name, as that MCP tool, so a denial or a
 * path it names is judged as the tool's own.
 */
const reached = (
  name: string,
  args: Readonly<Record<string, unknown>>
): { tool: string; input: Readonly<Record<string, unknown>> } => {
  if (AGY_TOOLS[name] === "mcp-call") {
    const server = args.ServerName;
    const tool = args.ToolName;
    const input = args.Arguments;
    if (typeof server === "string" && typeof tool === "string") {
      return {
        tool: mcpName(server, tool),
        input:
          typeof input === "object" && input !== null && !Array.isArray(input)
            ? Object.fromEntries(Object.entries(input))
            : {},
      };
    }
  }
  return { tool: name, input: args };
};

/** The name of `denied` that denies `tool`, a server's every tool (`mcp_<server>_*`) included; none when it is not denied. */
const denialOf = (
  denied: ReadonlySet<string>,
  tool: string
): string | undefined =>
  denied.has(tool)
    ? tool
    : [...denied].find(
        (name) => name.endsWith("_*") && tool.startsWith(name.slice(0, -1))
      );

/**
 * The class of the tool a call reaches, with what it is handed: an MCP
 * tool and agy's browser's by their prefixes, `manage_task` sending input
 * as input to a running command, every other by agy's table; none for a
 * tool the table does not name.
 */
const classOf = (
  tool: string,
  input: Readonly<Record<string, unknown>>
): AgyToolClass | undefined => {
  if (tool.startsWith(AGY_DENIED_TOOLS.mcpPrefix)) {
    return "mcp";
  }
  if (tool.startsWith(AGY_BROWSER_PREFIX)) {
    return "browser";
  }
  const kind = AGY_TOOLS[tool];
  if (kind === "task" && input.Action === AGY_TASK_INPUT_ACTION) {
    return "terminal";
  }
  return kind === "mcp-call" ? "mcp" : kind;
};

/**
 * What every command line of a session opens with: the lines that give the
 * command the environment a Claude Code session's command gets, in place of
 * agy's own (agy-launch.ts `withCommandEnv`: the person's config dir and
 * session bus, no sign-in switches, openers or method key of agy's), which
 * agy hands every command it runs. Evaluated in the shell agy runs the
 * command line in, so a persistent terminal keeps them for its later
 * commands, where the variable is gone and its evaluation does nothing.
 */
const COMMAND_ENV = `eval "$${CAWCO_ENV.agyCommandEnv}"; `;

/**
 * `command` as this workspace's executor runs it (boundary/exec.ts
 * `--session`), in the session's command environment ({@link COMMAND_ENV}),
 * which the executor carries into the boundary under its own variables: the
 * executor shows the workspace's notice and runs it inside the boundary, in
 * the directory agy started its shell in.
 */
const wrapped = (exec: string, command: string): string =>
  `${COMMAND_ENV}${shellQuote(exec)} --session ${shellQuote(command)}`;

/** One single-quoted POSIX shell word, as {@link shellQuote} writes one. */
const QUOTED_WORD = /^'(?:[^']|'\\'')*'$/u;

/**
 * Whether `command` is already this workspace's executor around one command
 * ({@link wrapped}): a hook run twice for one call (issue #1462) wraps it
 * once. Only the executor's own form is taken, so anything after it would
 * be wrapped again, never run outside.
 */
const isWrapped = (exec: string, command: string): boolean => {
  const head = `${COMMAND_ENV}${shellQuote(exec)} --session `;
  return (
    command.startsWith(head) && QUOTED_WORD.test(command.slice(head.length))
  );
};

/**
 * What a workspace's `run_command` runs as: its command line through the
 * executor, and never in one of agy's persistent terminals, whose later
 * commands run in a shell agy keeps outside the call (changelog 1.5.3:
 * "persistent terminal commands run outside the sandbox"). Undefined when
 * the call already is that ({@link isWrapped}, not persistent).
 */
const throughExecutor = (
  exec: string,
  args: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> | undefined => {
  const command = args.CommandLine;
  if (typeof command !== "string") {
    return;
  }
  if (isWrapped(exec, command)) {
    return args.RunPersistent === true ? { RunPersistent: false } : undefined;
  }
  return { CommandLine: wrapped(exec, command), RunPersistent: false };
};

/**
 * `answer` to a host session's call, its command line, as the judge and the
 * fleet's hooks left it, opened with {@link COMMAND_ENV}; a call that is no
 * command, a denial, and a line already opened that way (a hook agy ran
 * twice for one call, issue #1462) as they are. A workspace's command lines
 * get it in their executor's form ({@link wrapped}).
 */
export const inCommandEnv = (
  call: AgyHookInput,
  answer: AgyAnswer
): AgyAnswer => {
  if (answer.decision === "deny" || AGY_TOOLS[call.toolCall.name] !== "shell") {
    return answer;
  }
  const command =
    answer.overwrite?.CommandLine ?? call.toolCall.args?.CommandLine;
  if (typeof command !== "string" || command.startsWith(COMMAND_ENV)) {
    return answer;
  }
  return {
    ...answer,
    overwrite: { ...answer.overwrite, CommandLine: `${COMMAND_ENV}${command}` },
  };
};

/**
 * Why `tool` (`name` as agy called it) may not run for `session` whatever
 * its mode, if it may not: a tool agy's table does not name or names in a
 * class CawCo refuses (in that class's words, which say what to use
 * instead), a denial of the fleet's or its type's, a recurring schedule, or
 * a path the workspace's policy refuses.
 */
const refusedOutright = (
  call: AgyHookInput,
  reach: { tool: string; input: Readonly<Record<string, unknown>> },
  kind: AgyToolClass | undefined,
  session: AgySession
): string | undefined => {
  const { name } = call.toolCall;
  const { tool, input } = reach;
  if (kind === undefined) {
    return `cawco: ${name} is not a tool CawCo knows on agy, so it did not run. Use another tool.`;
  }
  const classDenied = CLASS_DENIED[kind];
  if (classDenied) {
    return `cawco: ${name} did not run. ${classDenied}`;
  }
  const denial =
    denialOf(session.denied, tool) ?? denialOf(session.denied, name);
  if (denial !== undefined) {
    const instead = session.useInstead.get(denial);
    return instead
      ? deniedToolWords.refusedInstead(tool, instead)
      : deniedToolWords.refused(tool);
  }
  const { workspace } = session;
  if (workspace && kind !== "shell") {
    const policy = workspace.policy();
    const held = heldFile(policy, kind, input, call.cwd);
    if (held !== undefined) {
      return agyWords.instructionsHeld(name, held);
    }
    const verdict = judgeCall(policy, {
      harness: AGY.kind,
      tool,
      input,
      cwd: call.cwd,
      ownReads: session.ownReads,
    });
    return verdict.ok ? undefined : verdict.reason;
  }
};

/**
 * The instruction file a write of `kind` would change, when it is one the
 * workspace holds read-only for agy (core workspace-judge.ts
 * `heldInstructions`): any file its `Path` may name (`opened` there), at its
 * real path, among them.
 */
const heldFile = (
  policy: Policy,
  kind: AgyToolClass,
  input: Readonly<Record<string, unknown>>,
  cwd: string
): string | undefined => {
  const path = input.Path;
  if (
    kind !== "write" ||
    typeof path !== "string" ||
    policy.protectConfig !== undefined
  ) {
    return;
  }
  const { files } = heldInstructions(policy, AGY.kind);
  let named: string[];
  try {
    named = opened(path, { bases: [cwd], home: policy.home }).map(resolveReal);
  } catch {
    // The workspace's judge refuses it, saying what could not be read.
    return;
  }
  return named.some((real) => files.includes(real)) ? path : undefined;
};

/** The judge's answer to one call agy is about to make (a {@link AgyHookEvent} of kind `before`), for `session`. */
export const agyAnswer = (
  call: AgyHookInput,
  session: AgySession
): AgyAnswer => {
  const { name, args } = call.toolCall;
  const reach = reached(name, args ?? {});
  const kind = classOf(reach.tool, reach.input);
  const refused = refusedOutright(call, reach, kind, session);
  if (refused !== undefined || kind === undefined) {
    return deny(refused ?? `cawco: ${name} did not run.`);
  }
  const { workspace } = session;
  if (
    workspace &&
    kind === "shell" &&
    typeof reach.input.CommandLine !== "string"
  ) {
    return deny(
      `cawco: ${name} did not run because it had no command line. Retry with a command line.`
    );
  }
  const ruling =
    session.folders &&
    agyRuling(
      { args: reach.input, cwd: call.cwd, kind, tool: reach.tool },
      session.folders
    );
  if (ruling?.effect === "deny") {
    session.ruledOut?.(call, ruling.why);
    return deny(`cawco: ${name} did not run. ${ruling.why}`);
  }
  const part = governed(kind);
  const moded = part === undefined ? "run" : MODE_ACTION[session.mode][part];
  // What the person's own rule asks about reaches them in every mode but
  // Full Send, which approves what asks.
  const action =
    ruling && moded === "run" && session.mode !== "fullSend" ? "ask" : moded;
  const overwrite =
    workspace && kind === "shell"
      ? throughExecutor(workspace.exec, reach.input)
      : undefined;
  switch (action) {
    case "refuse":
      return deny(
        `cawco: ${name} does not run in plan mode. Read and plan, then say what you would change.`
      );
    case "ask":
      return overwrite
        ? { decision: "force_ask", overwrite }
        : { decision: "force_ask" };
    case "run":
      return overwrite ? { decision: "allow", overwrite } : ALLOW;
    default:
      return unhandled("action", action);
  }
};

/**
 * The subagent an image run's main agent hands its image to, by the
 * `TypeName` of its `invoke_subagent` call, and the tool that subagent
 * makes it with, by the argument naming the references it reads. agy
 * 1.5.18 declares `generate_image` to no main agent of an ACP session, only
 * to its built-in `image-generator` subagent (a session's declared tools
 * listed by the model, the project's `assets/bbb39c69/declared-tools.out`).
 */
const IMAGE_SUBAGENT = "image-generator";
const IMAGE_TOOL = "generate_image";
const IMAGE_REFERENCES = "ImagePaths";
/** The path `read_file` reads (core workspace-judge.ts `BUILT_INS.agy`). */
const READ_PATH = "Path";

/** Whether `path`, read from `cwd`, is `folder` or inside it, by every reading of it (core workspace-judge.ts `opened`). */
const inside = (folder: string, cwd: string, path: unknown): boolean =>
  typeof path === "string" &&
  path !== "" &&
  opened(path, { bases: [cwd], home: homedir() }).every((one) => {
    const from = relative(folder, resolve(one));
    return !(from.startsWith("..") || isAbsolute(from));
  });

/**
 * The image run's answer to one call: its image handed to agy's
 * `image-generator` subagent, that subagent's `generate_image` on
 * references in the run's own `folder` alone, a read of a file in it, and
 * the end of a turn run; everything else is denied, so the run makes one
 * image and reads nothing of the machine's.
 */
const imageRunAnswer = (call: AgyHookInput, folder: string): AgyAnswer => {
  const { name, args = {} } = call.toolCall;
  const kind = AGY_TOOLS[name];
  if (name === IMAGE_TOOL) {
    const references = args[IMAGE_REFERENCES] ?? [];
    return Array.isArray(references) &&
      references.every((path) => inside(folder, call.cwd, path))
      ? ALLOW
      : deny(
          `cawco: ${IMAGE_TOOL} takes only the reference images named in the prompt, by the paths given there.`
        );
  }
  if (kind === "subagent") {
    return name === "invoke_subagent" && args.TypeName === IMAGE_SUBAGENT
      ? ALLOW
      : deny(
          `cawco: ${name} did not run. This run hands its image to the ${IMAGE_SUBAGENT} subagent alone.`
        );
  }
  if (kind === "read") {
    return inside(folder, call.cwd, args[READ_PATH])
      ? ALLOW
      : deny("cawco: this run reads only the files in its own folder.");
  }
  if (kind === "turn") {
    return ALLOW;
  }
  return deny(
    `cawco: ${name} did not run. This run makes one image with ${IMAGE_TOOL} and nothing else.`
  );
};

/**
 * What agy hands the hook at a model call's start (`PreInvocation`) and at
 * a turn's end (`Stop`): the conversation, which call of the turn it is,
 * whether agy is fully idle after it or still holds a command in the
 * background or a wake-up (the project's `assets/b5b3ca96/REPORT.md` §1),
 * and the error a failed turn ended on (empty for one that did not fail).
 */
const TurnEventInput = Schema.Struct({
  hookEventName: Schema.Literals(["PreInvocation", "Stop"]),
  conversationId: Schema.String,
  invocationNum: Schema.optional(Schema.Number),
  fullyIdle: Schema.optional(Schema.Boolean),
  error: Schema.optional(Schema.String),
});

const decodeTurnEvent = Schema.decodeUnknownOption(
  Schema.fromJsonString(TurnEventInput)
);

/** A turn's start or end as agy's hook told it. */
export type AgyTurnEvent =
  | {
      readonly kind: "invocation";
      readonly conversationId: string;
      /** Which model call of its turn, from 0. */
      readonly invocationNum: number;
    }
  | {
      readonly kind: "stop";
      readonly conversationId: string;
      /** What the turn failed of, in agy's words; none for one that did not fail. */
      readonly error?: string;
      /** Whether nothing of the conversation runs on: no background command, no wake-up. */
      readonly fullyIdle: boolean;
    };

/**
 * One event agy handed CawCo's hook (agy-hook.ts `agyHooksFile` registers
 * these four): a call it is about to make (`PreToolUse`), answered with a
 * decision; or a call that ended (`PostToolUse`), a model call's start
 * (`PreInvocation`) or a turn's end (`Stop`), each answered with
 * {@link NO_DECISION}.
 */
export type AgyHookEvent =
  | { readonly kind: "before"; readonly call: AgyHookInput }
  | { readonly kind: "after"; readonly call: AgyHookInput }
  | AgyTurnEvent;

/** The one line the hook sent, read as the event agy handed it; none for a line of no shape agy sends. */
export const agyHookEventOf = (line: string): AgyHookEvent | undefined => {
  const tool = decodeToolEvent(line);
  if (Option.isSome(tool)) {
    const call = tool.value;
    return call.hookEventName === "PreToolUse"
      ? { kind: "before", call }
      : { kind: "after", call };
  }
  return Option.getOrUndefined(
    Option.map(decodeTurnEvent(line), (event): AgyTurnEvent =>
      event.hookEventName === "Stop"
        ? {
            kind: "stop",
            conversationId: event.conversationId,
            // A Stop that says nothing of it is taken as fully idle: the
            // prompt's own answer then ends the turn.
            fullyIdle: event.fullyIdle ?? true,
            ...(event.error ? { error: event.error } : {}),
          }
        : {
            kind: "invocation",
            conversationId: event.conversationId,
            invocationNum: event.invocationNum ?? 0,
          }
    )
  );
};

/** The conversation an event came from, when agy named it. */
const conversationOf = (event: AgyHookEvent): string | undefined =>
  event.kind === "before" || event.kind === "after"
    ? event.call.conversationId
    : event.conversationId;

/** What an image run hears of its agy ({@link agyImageRunJudge}). */
export interface AgyImageRunHeard {
  /** agy's image tool ended: `error` what it failed of, in agy's words; none for one that made its image and saved it. agy goes on once this is done. */
  readonly imageTool: (error: string | undefined) => Promise<void>;
  /** A conversation an event came from: the run's own and its subagent's, whose folders hold the image and whose stores the run removes as it ends. */
  readonly seen: (conversationId: string) => void;
}

/**
 * An image run's judge: a call about to run is judged by the run's
 * allowlist, and `heard` is told of each conversation and of the image
 * tool's end.
 */
export const agyImageRunJudge = (folder: string, heard: AgyImageRunHeard) => {
  const told = (event: AgyHookEvent): void => {
    const conversationId = conversationOf(event);
    if (conversationId) {
      heard.seen(conversationId);
    }
  };
  return {
    before: (
      event: Extract<AgyHookEvent, { kind: "before" }>
    ): Promise<AgyAnswer> => {
      told(event);
      return Promise.resolve(imageRunAnswer(event.call, folder));
    },
    told: async (
      event: Exclude<AgyHookEvent, { kind: "before" }>
    ): Promise<void> => {
      told(event);
      if (event.kind === "after" && event.call.toolCall.name === IMAGE_TOOL) {
        await heard.imageTool(event.call.error || undefined);
      }
    },
  };
};
