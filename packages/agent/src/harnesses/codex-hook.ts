/**
 * The one hook CawCo gives every Codex session, on Codex's own hook events:
 * it holds the tools the session is denied and the person's own rules for
 * commands (codex-rules.ts), then runs the fleet's hooks, the
 * fleet's own and those of the project placed at the session's folder
 * (fleet-harness-set.ts `hooksAt`), read again at each event, so a change
 * reaches a running session. Each command hook runs as Claude Code runs it
 * (fleet-hook-run.ts), in a workspace inside its boundary.
 *
 * The hook is in the thread's own config ({@link codexHookConfig}), which
 * the adapter hands Codex over the connection as it opens the thread, so it
 * is that session's alone and no file of the account's home holds it. Codex
 * runs a hook only once its hash is trusted in the person's or the thread's
 * config (0.180.0, hooks/src/engine/discovery.rs `hook_trust_status`): this
 * one's stands beside it. A hook a clone brings (`.codex/hooks.json`) has
 * none, and Codex reads no project config of a clone marked untrusted
 * (codex-home.ts `HomeLaunch.untrust`), so it never runs.
 *
 * Its script hands each event to the session's agent on a socket
 * (hook-socket.ts) named in the app-server's environment, which Codex hands
 * its hooks ({@link codexHookEnv}). The app-server outlives an agent restart
 * and its turn runs on, so an event with no agent there waits for the next
 * one, as Codex's own asks do. Before a call, a hook that fails in any way
 * refuses it, by its own exit and by Codex's `onFailure: "block"`.
 *
 * Codex says each of its compactions to a `SessionStart` hook with the
 * source `compact`, before the first request that follows, in the turn it
 * compacted in too: the session's open items are answered there
 * ({@link CodexHookPlace.openItems}). Codex holds that event in its process,
 * so one started on a conversation that ends in a compaction (an account's
 * move) is told of a `resume` alone, and they are answered to that
 * ({@link CodexHook.owesItems}).
 *
 * The agent there next may be of a build from before this hook, as an update
 * is undone: 0.1.21 and earlier answer none. The machine's agent says who it
 * is on a socket of its own from its start, and by that the hook knows one
 * (core sole-socket.ts `ANSWERS_CODEX_HOOK`). It waits no more then, and the event
 * goes on with no fleet hook run, as in a session of that build. Before a
 * call it holds what it can by itself: a tool denied to the session is
 * refused, and so is a call the person's Codex rules or the fleet's hooks
 * could have refused, with words that say why. That build starts the session
 * again as it rests, on a process with no such hook (started-mcp.ts
 * `startedMcpEnv`).
 */

import { createHash } from "node:crypto";
import { join } from "node:path";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { deniedInsteadBy, deniedToolsBy } from "@cawco/core/delegate-types";
import { CODEX } from "@cawco/core/harness/codex";
import {
  type HookEvent,
  type HookVerdict,
  hookToolCall,
  hookToolInputBack,
} from "@cawco/core/hooks";
import { isRecord } from "@cawco/core/is-record";
import { fleetHarnessSetFile, fleetPlacesDir } from "@cawco/core/paths/fleet";
import { harnessRecordsDir } from "@cawco/core/paths/harnesses";
import { agyJudgeSocket, hubCredentialSocket } from "@cawco/core/paths/hub";
import { shellQuote } from "@cawco/core/shell-quote";
import { ANSWERS_CODEX_HOOK, ANSWERS_HEADER } from "@cawco/core/sole-socket";
import { writeStateFile } from "@cawco/core/state-file";
import { codexWords } from "@cawco/core/words/codex";
import { deniedToolWords } from "@cawco/core/words/denied-tools";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { Deferred, Effect, Exit, Schema, Scope } from "effect";
import { perl, perlQuote } from "../boundary/hook-judge";
import { JUDGE_ANSWER_END_PERL } from "../boundary/protocol";
import { runPromise } from "../daemon-runtime";
import { hooksNow, type RulesTaken } from "../fleet-harness-set";
import { runFleetHooks } from "../fleet-hook-run";
import type { Rejected } from "../rejected";
import { socketPlace } from "../tool-door";
import type { JsonValue } from "./codex-protocol/json.gen";
import { type CodexRuling, HOLDS_BACK, SYSTEM_RULES } from "./codex-rules";
import { startedWith } from "./command-env";
import {
  type HookSocketError,
  hookSocketAddress,
  serveHookSocket,
} from "./hook-socket";

/** The hook's script, one for the machine. */
const hookScript = (): string =>
  join(harnessRecordsDir("codex"), "cawco-hook.pl");

/** The socket session `instanceId`'s hook asks on, beside Antigravity's own. */
const hookSocket = (instanceId: string): string =>
  agyJudgeSocket(`codex-${instanceId}`);

/**
 * How long Codex lets one run of the hook take, in seconds: a day, so it is
 * never what ends one. Each fleet hook has its own timeout (fleet-hook-run.ts),
 * and an event that waits for its agent waits as long as an ask of Codex's.
 */
// @limit measured: Codex reads no "none" and defaults to 600 s, under the timeout a fleet hook may name
const HOOK_TIMEOUT_S = 86_400;

/** How long the hook waits before it looks for its agent again, in seconds. */
// @limit measured: an agent restart takes seconds, and a look costs two connects
const AGENT_LOOK_S = 0.25;

/** Codex's shell, by the name its hooks give it. */
const SHELL_TOOLS: readonly string[] = CODEX.tools.shell;

/** What a file of the fleet's rules says that a hook of it may refuse a call by; a damaged one, which doesn't end as JSON does, may too. */
const CALL_HOOKS = String.raw`"PreToolUse"|\A(?!.*\}\s*\z)`;

/**
 * The script. Its answer is the agent's: `{}` or JSON as Codex reads one on
 * stdout, or a refusal. A refusal before a call exits 2 with its words on
 * stderr, which Codex blocks the call on; on any other event a hook that
 * could not ask exits 1, which changes nothing.
 *
 * A call's own input is in what Codex hands the hook, and an MCP tool's may
 * use any key, so an event is before a call, and of a tool, wherever it says
 * so: a call can only make itself refused by that, never let through.
 */
const hookSource = (): string => `#!perl -T
# CawCo: the hook of every Codex session it starts (agent codex-hook.ts). Do
# not edit: CawCo writes it again. It hands each of Codex's hook events to the
# session's agent, which its app-server names in ${CAWCO_ENV.codexHook}, and says what it answered.
$call = do { local $/; <STDIN> };
sub before {
  return !defined $call || $call !~ /"hook_event_name"/ || $call =~ /"hook_event_name"\\s*:\\s*"PreToolUse"/;
}
sub fail {
  print STDERR "cawco: $_[0]", (before() ? ", so this call did not run" : ""), ".\\n";
  exit(before() ? 2 : 1);
}
sub refuse { print STDERR $_[0], "\\n"; exit 2; }
# Whether the machine's agent, named in ${CAWCO_ENV.codexAgent}, is up and of a build
# that answers no hook of Codex's: it says who it is without saying that.
sub unserved {
  my ($at) = (defined $ENV{${CAWCO_ENV.codexAgent}} ? $ENV{${CAWCO_ENV.codexAgent}} : '') =~ /\\A([0-9a-f]+)\\z/ or return 0;
  socket(HERE, 1, 1, 0) and connect(HERE, pack('H*', $at)) or return 0;
  select((select(HERE), $| = 1)[0]);
  print HERE "GET / HTTP/1.1\\r\\nHost: cawco\\r\\nConnection: close\\r\\n\\r\\n" or return 0;
  my ($head, $who) = split /\\r\\n\\r\\n/, do { local $/; my $said = <HERE>; defined $said ? $said : '' }, 2;
  close HERE;
  return defined $who && $head =~ /\\AHTTP\\/1\\.1 200 / && $who =~ /'s agent, process [0-9]+, /
    && $head !~ /^${ANSWERS_HEADER}:.*${ANSWERS_CODEX_HOOK}/mi;
}
# Whether the file $_[0] says $_[1]. One that is there and can't be read may.
sub says {
  my ($file, $what) = @_;
  open(my $from, '<', $file) or return -e $file;
  my $said = do { local $/; <$from> };
  return !defined $said || $said =~ /$what/s;
}
# Whether a file in the folder $_[0] whose name ends as $_[1] says $_[2].
sub one_says {
  my ($folder, $end, $what) = @_;
  opendir(my $in, $folder) or return -e $folder;
  for my $name (readdir $in) { return 1 if $name =~ /\\Q$end\\E\\z/ and says("$folder/$name", $what); }
  return 0;
}
sub of_tool { return $call =~ /"tool_name"\\s*:\\s*"\\Q$_[0]\\E"/; }
# What an event comes to that no agent answers: a call that is refused by
# itself, or by what may refuse it, does not run, and all else goes on.
sub alone {
  exit 0 unless before();
  for my $tool (split /,/, defined $ENV{${CAWCO_ENV.codexRefused}} ? $ENV{${CAWCO_ENV.codexRefused}} : '') {
    refuse("${deniedToolWords.refused("$tool")}") if of_tool($tool);
  }
  my $home = defined $ENV{CODEX_HOME} ? $ENV{CODEX_HOME} : '';
  refuse(${perlQuote(codexWords.callUnchecked("commands"))})
    if grep { of_tool($_) } ${SHELL_TOOLS.map(perlQuote).join(", ")}
    and grep { one_says($_, '.rules', ${perlQuote(HOLDS_BACK.source)}) } "$home/rules", ${perlQuote(SYSTEM_RULES)};
  refuse(${perlQuote(codexWords.callUnchecked("hooks"))})
    if says(${perlQuote(fleetHarnessSetFile())}, ${perlQuote(CALL_HOOKS)})
    or one_says(${perlQuote(fleetPlacesDir())}, '.json', ${perlQuote(CALL_HOOKS)});
  exit 0;
}
$SIG{__DIE__} = sub { fail("the hook failed (@_)") };
$codex = getppid;
$SIG{PIPE} = 'IGNORE';
fail("the event reached the hook with no words") unless defined $call and length $call;
$call =~ tr/\\r\\n/  /;
($address) = (defined $ENV{${CAWCO_ENV.codexHook}} ? $ENV{${CAWCO_ENV.codexHook}} : '') =~ /\\A([0-9a-f]+)\\z/
  or fail("this Codex session names no agent (${CAWCO_ENV.codexHook})");
while (1) {
  socket(AGENT, 1, 1, 0) or fail("the hook could not open a socket ($!)");
  if (connect(AGENT, pack('H*', $address))) {
    select((select(AGENT), $| = 1)[0]);
    if (print AGENT $call, "\\n") {
      $answer = do { local $/ = "${JUDGE_ANSWER_END_PERL}"; <AGENT> };
      # An agent that went away before its end mark answered nothing.
      last if defined $answer and $answer =~ s/${JUDGE_ANSWER_END_PERL}\\z//;
    }
  }
  close AGENT;
  # Codex, or its shell, is gone: nothing waits for an answer.
  exit 1 if getppid != $codex;
  alone() if unserved();
  select(undef, undef, undef, ${AGENT_LOOK_S});
}
refuse($answer) if $answer =~ s/\\Arefuse\\n//;
# Words a login shell's profile printed first would make it no JSON, so an
# answer that says nothing is left unsaid.
exit 0 if $answer eq '{}';
print STDOUT $answer or fail("its answer could not be written ($!)");
close STDOUT or fail("its answer could not be written ($!)");
exit 0;
`;

/** The Codex hook events the fleet's hooks run on (descriptor `hooks.events`), by the key Codex names one's trust by (its hooks/src/lib.rs `hook_event_key_label`). */
const EVENT_KEYS = {
  PreToolUse: "pre_tool_use",
  PostToolUse: "post_tool_use",
  SessionStart: "session_start",
  UserPromptSubmit: "user_prompt_submit",
  Stop: "stop",
} as const satisfies Record<(typeof CODEX)["hooks"]["events"][number], string>;
type CodexHookEvent = keyof typeof EVENT_KEYS;

/** What Codex names the config a client hands it with a thread, in a hook's trust (discovery.rs `ConfigLayerSource::SessionFlags`). */
const THREAD_CONFIG = "/<session-flags>/config.toml";

/** `value` with every object's keys in order, as Codex hashes a hook (config/src/fingerprint.rs `version_for_toml`). */
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sorted);
  }
  return isRecord(value)
    ? Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([key, one]) => [key, sorted(one)])
      )
    : value;
};

/**
 * The hook in a thread's config, with its trust: every event Codex runs it
 * on, each handler Codex's whole normalized form (its protocol/src/hooks.rs
 * `HookHandlerConfig`), so the hash here is the one Codex takes.
 */
export const codexHookConfig = (): Record<string, JsonValue> => {
  const events: Record<string, JsonValue> = {};
  const state: Record<string, JsonValue> = {};
  for (const [event, key] of Object.entries(EVENT_KEYS)) {
    const handler = {
      type: "command",
      command: `${shellQuote(perl())} -T ${shellQuote(hookScript())}`,
      timeout: HOOK_TIMEOUT_S,
      async: false,
      // What a hook says reaches the model whole: past Codex's own limit it
      // is a file the model is pointed at, outside a workspace's boundary.
      ...(event === "Stop" ? {} : { additionalContextLimit: 0 }),
      // Before a call, any failure of the hook refuses it.
      ...(event === "PreToolUse" ? { onFailure: "block" } : {}),
    };
    events[event] = [{ hooks: [handler] }];
    state[`${THREAD_CONFIG}:${key}:0:0`] = {
      trusted_hash: `sha256:${createHash("sha256")
        .update(JSON.stringify(sorted({ event_name: key, hooks: [handler] })))
        .digest("hex")}`,
    };
  }
  return { ...events, state };
};

/** The tools a session is started without, in Claude Code's names, with what each is told to use instead. */
const CodexHeldSchema = Schema.Struct({
  denied: Schema.Array(Schema.String),
  useInstead: Schema.Record(Schema.String, Schema.String),
});
export type CodexHeld = typeof CodexHeldSchema.Type;
const decodeHeld = Schema.decodeUnknownSync(
  Schema.fromJsonString(CodexHeldSchema)
);

/** The tools a session `held` so is refused, by the names Codex's hook gives them. */
const refusedTools = ({ denied }: CodexHeld): readonly string[] =>
  deniedToolsBy(CODEX.deniedTools, denied).tools;

/** `socket`'s address, as the hook's environment names it. */
const addressOf = (socket: string): Promise<string> =>
  runPromise(hookSocketAddress(socket).pipe(Effect.mapError(notServed)));

/**
 * What session `instanceId`'s app-server is started with for its hook: the
 * socket its agent answers on, what the session is `held` to, for the
 * agent that takes it back ({@link startedHeld}), and what the hook goes by
 * where that agent answers none; the script on disk first.
 */
export const codexHookEnv = async (
  instanceId: string,
  held: CodexHeld
): Promise<Record<string, string>> => {
  await writeStateFile(hookScript(), hookSource());
  return {
    [CAWCO_ENV.codexHook]: await addressOf(hookSocket(instanceId)),
    [CAWCO_ENV.codexDenied]: JSON.stringify(held satisfies CodexHeld),
    [CAWCO_ENV.codexAgent]: await addressOf(hubCredentialSocket()),
    [CAWCO_ENV.codexRefused]: refusedTools(held).join(","),
  };
};

/** What the app-server `pid` was started held to; none for one a build before this hook started, which runs no hook until it is started again. */
export const startedHeld = async (
  pid: number
): Promise<CodexHeld | undefined> => {
  const started = await startedWith(pid);
  const held = started(CAWCO_ENV.codexDenied);
  return held !== undefined && started(CAWCO_ENV.codexHook) !== undefined
    ? decodeHeld(held)
    : undefined;
};

/** Why a session's hook has no socket, for whoever started the session. */
const notServed = (error: HookSocketError | Rejected): Error =>
  new Error(
    `Codex's hook for this session could not be set up (${error._tag === "HookSocketError" ? error.why : error.message}).`
  );

/** What Codex hands its hook on stdin, as far as CawCo reads it (its hooks/src/schema.rs). */
const HookInput = Schema.Struct({
  hook_event_name: Schema.String,
  session_id: Schema.String,
  tool_input: Schema.optional(Schema.Unknown),
  tool_name: Schema.optional(Schema.String),
  tool_response: Schema.optional(Schema.Unknown),
  tool_use_id: Schema.optional(Schema.String),
  prompt: Schema.optional(Schema.String),
  source: Schema.optional(Schema.String),
  stop_hook_active: Schema.optional(Schema.Boolean),
});
type HookInput = typeof HookInput.Type;
const decodeInput = Schema.decodeUnknownSync(Schema.fromJsonString(HookInput));

const isEvent = (name: string): name is CodexHookEvent => name in EVENT_KEYS;

/** The hook's words for a refused call or prompt, as its script reads them. */
const refuse = (reason: string): string => `refuse\n${reason}`;

/** What Codex reads for `verdict` on `event` (its hooks/src/engine/output_parser.rs). */
const answerOf = (
  event: CodexHookEvent,
  tool: string,
  verdict: HookVerdict
): string => {
  const { block, context, updatedInput } = verdict;
  if (block && (event === "PreToolUse" || event === "UserPromptSubmit")) {
    return refuse(block);
  }
  const specific = {
    ...(context ? { additionalContext: context } : {}),
    // Codex takes a rewrite only with `allow`, which answers no ask of its own.
    ...(updatedInput
      ? {
          permissionDecision: "allow",
          updatedInput: hookToolInputBack("codex", tool, updatedInput),
        }
      : {}),
  };
  return JSON.stringify({
    // A session starting is refused nothing, as Claude Code's isn't.
    ...(block && event !== "SessionStart"
      ? { decision: "block", reason: block }
      : {}),
    ...(event !== "Stop" && Object.keys(specific).length > 0
      ? { hookSpecificOutput: { hookEventName: event, ...specific } }
      : {}),
  });
};

/** Where a session's hook runs, and which of the fleet's hooks it takes. */
export interface CodexHookPlace extends RulesTaken {
  /** The session's workspace boundary, when it runs in one: each fleet hook runs inside it, through its shell prefix. */
  readonly boundary?: { readonly prefix: string };
  readonly cwd: string;
  /** What the session's commands run with: its app-server's own environment (core `ownSessionEnvironment`). */
  readonly env: Readonly<Record<string, string>>;
  /** The session's open items, for its model after a compaction. */
  readonly openItems: () => Promise<string>;
  /** What the person's own rules say of a command line (codex-rules.ts); none for a session no account's home runs. */
  readonly ruling?: (line: string) => Promise<CodexRuling | undefined>;
}

/** A command the person's rules bear on, as its session hears of it. */
export interface RuledCommand {
  readonly command: string;
  /** Codex's id for the call, its item's too. */
  readonly id: string;
  readonly why: string;
}

/** What a session does about a command the person's rules bear on. */
export interface HeldCommands {
  /** Puts it to the person: undefined where they let it run, else the words it is refused with. */
  readonly ask: (command: RuledCommand) => Promise<string | undefined>;
  /** Hears of one that was refused. */
  readonly refused: (command: RuledCommand) => void;
}

/** Why an event is answered nothing: the agent that has the session next is asked it again. */
const LET_GO = new Error("this agent let the session go");

/** One session's hook, answered for as long as this agent holds the session. */
export class CodexHook {
  readonly #place: CodexHookPlace;
  /** What each tool refused is told, by the name Codex's hook gives it. */
  readonly #refused: ReadonlyMap<string, string>;
  /** Ends every fleet hook still running as this agent lets the session go. */
  readonly #abort = new AbortController();
  readonly #scope = Scope.makeUnsafe();
  /** Told of each prompt a fleet hook refused, before Codex is. */
  #promptRefused: (prompt: string, reason: string) => void = () => undefined;
  /** Whether the conversation ends in a compaction this process of Codex's has no event of ({@link owesItems}). */
  #owes = false;
  /** What the session does about a ruled command, once it says ({@link onRuled}): a hook left waiting over an agent's restart is read before its session is taken back. */
  readonly #held = Deferred.makeUnsafe<HeldCommands>();

  constructor(place: CodexHookPlace, held: CodexHeld) {
    this.#place = place;
    const instead = deniedInsteadBy(CODEX.deniedTools, held.useInstead);
    this.#refused = new Map(
      refusedTools(held).map((tool) => [
        tool,
        instead[tool]
          ? deniedToolWords.refusedInstead(tool, instead[tool])
          : deniedToolWords.refused(tool),
      ])
    );
  }

  /** `told` hears each prompt a fleet hook refuses, with its reason: Codex drops the prompt and says nothing of it. */
  onPromptRefused(told: (prompt: string, reason: string) => void): void {
    this.#promptRefused = told;
  }

  /** Whether the open items are owed for a compaction made before Codex's process started: given as it says it resumed. */
  owesItems(owes: boolean): void {
    this.#owes = owes;
  }

  /** `held` says what becomes of a command the person's rules bear on. */
  onRuled(held: HeldCommands): void {
    Deferred.doneUnsafe(this.#held, Exit.succeed(held));
  }

  /** Answers session `instanceId`'s hook from now on. */
  async serve(instanceId: string): Promise<void> {
    const socket = hookSocket(instanceId);
    await socketPlace(socket, "this session's hook");
    await runPromise(
      serveHookSocket(socket, "codex", (line) => this.#answer(line)).pipe(
        Scope.provide(this.#scope),
        Effect.mapError(notServed)
      )
    );
  }

  /** This agent holds the session no more: its hook's events wait for the next that does, one that waits here for the session too. */
  async close(): Promise<void> {
    this.#abort.abort();
    Deferred.doneUnsafe(this.#held, Exit.die(LET_GO));
    // The promise edge of the socket's close.
    await runPromise(Scope.close(this.#scope, Exit.void));
  }

  async #answer(line: string): Promise<string> {
    let input: HookInput;
    try {
      input = decodeInput(line);
    } catch {
      return refuse(
        "cawco: this call did not run, because CawCo could not read what Codex handed its hook."
      );
    }
    const event = input.hook_event_name;
    if (!isEvent(event)) {
      return "{}";
    }
    const tool = input.tool_name ?? "";
    const denied = event === "PreToolUse" ? this.#refused.get(tool) : undefined;
    if (denied !== undefined) {
      return refuse(denied);
    }
    if (event === "PreToolUse") {
      const ruled = await this.#ruledOut(tool, input);
      if (ruled !== undefined) {
        return refuse(ruled);
      }
    }
    const items =
      event === "SessionStart" ? await this.#itemsAt(input.source) : undefined;
    const { match, said } = this.#told(event, tool, input);
    const verdict = await this.#run(event, match, said, input.session_id).catch(
      (error: unknown) => this.#notRun(event, error)
    );
    if (this.#abort.signal.aborted) {
      // Its fleet hooks were ended before they answered: the agent that has
      // the session next runs them.
      throw LET_GO;
    }
    if (event === "UserPromptSubmit" && verdict.block) {
      this.#promptRefused(input.prompt ?? "", verdict.block);
    }
    return answerOf(event, tool, {
      ...verdict,
      ...(items === undefined
        ? {}
        : {
            context: [items, verdict.context].filter(Boolean).join("\n\n"),
          }),
    });
  }

  /** The open items a session that starts from `source` is given: after a compaction, once; none of CawCo's words in a clean one. */
  async #itemsAt(source: string | undefined): Promise<string | undefined> {
    if (this.#place.clean || !(source === "compact" || this.#owes)) {
      return;
    }
    const items = await this.#place.openItems();
    this.#owes = false;
    return items;
  }

  /** The words a command is refused with by the person's own rules, or by them as they are asked; none for one that goes on. */
  async #ruledOut(tool: string, input: HookInput): Promise<string | undefined> {
    const { ruling } = this.#place;
    const { tool_input: said, tool_use_id: id = "" } = input;
    const command = isRecord(said) ? said.command : undefined;
    if (!ruling || typeof command !== "string" || !SHELL_TOOLS.includes(tool)) {
      return;
    }
    let ruled: CodexRuling | undefined;
    try {
      ruled = await ruling(command);
    } catch (error) {
      ruled = {
        effect: "deny",
        why: refusedCallWords.codexRulesUnread(
          error instanceof Error ? error.message : String(error)
        ),
      };
    }
    if (!ruled) {
      return;
    }
    const { effect, why } = ruled;
    // The promise edge of the wait for the session.
    const held = await runPromise(Deferred.await(this.#held));
    if (effect === "ask") {
      return await held.ask({ command, id, why });
    }
    held.refused({ command, id, why });
    return why;
  }

  /** The verdict in place of fleet hooks that could not be run: a call is refused, as any of them might have, and the rest goes on. Never no answer, which the hook's script waits on, taking it for an agent that restarts. */
  #notRun(event: CodexHookEvent, error: unknown): HookVerdict {
    const why = error instanceof Error ? error.message : String(error);
    if (!this.#abort.signal.aborted) {
      console.warn(
        `[codex] the fleet's hooks on ${event} were not run: ${why}`
      );
    }
    return event === "PreToolUse"
      ? { block: `cawco: the fleet's hooks could not be run (${why})` }
      : {};
  }

  /** What a fleet hook on `event` is matched by and handed, in Claude Code's words. */
  #told(
    event: CodexHookEvent,
    tool: string,
    input: HookInput
  ): { match: string | undefined; said: Record<string, unknown> } {
    switch (event) {
      case "PreToolUse":
      case "PostToolUse": {
        const call = hookToolCall("codex", tool, input.tool_input);
        return {
          match: call.name,
          said: {
            tool_name: call.name,
            tool_input: call.input,
            tool_use_id: input.tool_use_id,
            ...(event === "PostToolUse"
              ? { tool_response: input.tool_response }
              : {}),
          },
        };
      }
      case "SessionStart":
        return { match: input.source, said: { source: input.source } };
      case "UserPromptSubmit":
        return { match: undefined, said: { prompt: input.prompt } };
      case "Stop":
        return {
          match: undefined,
          said: { stop_hook_active: input.stop_hook_active ?? false },
        };
      default:
        return event satisfies never;
    }
  }

  async #run(
    event: HookEvent,
    match: string | undefined,
    said: Record<string, unknown>,
    sessionId: string
  ): Promise<HookVerdict> {
    const { boundary, cwd, env } = this.#place;
    const now = await hooksNow(event, cwd, this.#place);
    if ("verdict" in now) {
      return now.verdict;
    }
    return await runFleetHooks("codex", now.hooks, event, match, said, {
      cwd,
      env,
      signal: this.#abort.signal,
      sessionId,
      ...(boundary ? { boundary } : {}),
    });
  }
}
