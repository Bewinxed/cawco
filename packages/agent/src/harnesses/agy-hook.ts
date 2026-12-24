/**
 * The one `PreToolUse` hook CawCo writes into an agy dir
 * (`<gemini-dir>/config/hooks.json`): each session's own, and its account's
 * home, where the account's own runs go; and the server that answers it for
 * one session. agy runs the hook before every tool call of the session the
 * dir holds, its subagents' included (the project's
 * `assets/b3380ec3/agy-harness-parity.md` §P-j); the hook hands the call to
 * its session's judge and prints the judge's answer (agy-judge.ts).
 *
 * The hook knows its session by construction. Each session is an `agy acp`
 * process of its own, started with its judge's socket in its environment
 * ({@link agyJudgeEnv}). agy hands a hook its own environment
 * (`assets/338276e4/p0a.calls.jsonl`: the hook read the variable the probe
 * started agy with), so a session's hook reaches that session's judge and
 * no other, and every dir's hooks.json runs the account's one script. A
 * call whose agy names no judge is denied.
 *
 * Before a call, every way the script cannot hand back the judge's
 * answer prints `deny` with the reason the model reads: no judge named, none
 * answering, none answering in {@link HOOK_LIMIT_S}, an answer that is not a
 * decision. Its shell prints `deny` when the script or perl is missing or dies
 * ({@link judgingCommand}).
 *
 * A hook that prints nothing agy reads (its shell killed, agy's timeout) is
 * no hook to agy: from 1.5.25 it logs the failure and goes on to the call's
 * next hook, then to the call. So the hook is listed twice, and what holds a
 * call both runs fail on is the ask agy raises for it, answered from the
 * judge's decisions (agy-decisions.ts).
 *
 * It runs as `perl -T`, as a workspace's Claude hook does
 * (boundary/hook-judge.ts `hookScript`): no start-up of its own to speak of,
 * no module path or switch read from the environment, and no module loaded.
 * The socket's address comes packed (boundary/hook-judge.ts
 * `packedSocketAddress`), and AF_UNIX and SOCK_STREAM are 1 on Linux and
 * macOS alike. agy runs a hook command through `sh -c` (`p0d.execve.txt`:
 * `execve("/usr/bin/sh", ["sh", "-c", …])`).
 */

import { rmSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { writeStateFile } from "@cawco/core/state-file";
import { Effect, Schema } from "effect";
import {
  HOOK_TIMEOUT_S,
  packedSocketAddress,
  perl,
  perlQuote,
} from "../boundary/hook-judge";
import { JUDGE_ANSWER_END, JUDGE_ANSWER_END_PERL } from "../boundary/protocol";
import { fromPromise } from "../rejected";
import type { AgyDecisions } from "./agy-decisions";
import {
  type AgyAfterAnswer,
  type AgyAnswer,
  type AgyHookEvent,
  agyHookEventOf,
  NO_DECISION,
  UNREAD_EVENT,
} from "./agy-judge";

/**
 * The environment variable the agy process of one session is started
 * with, naming its judge's socket as perl's `Socket` packs it, in hex
 * (boundary/hook-judge.ts `socketAddress`). agy hands its whole environment
 * to the hook commands it runs (`assets/338276e4/p0a.calls.jsonl`), so the
 * one hook every session of an agy home runs reaches that session's judge,
 * and only it.
 */
const AGY_JUDGE_ENV = CAWCO_ENV.agyJudge;

/**
 * How long the hook waits for its judge before it denies the call: under
 * agy's own limit on it ({@link HOOK_TIMEOUT_S}, written in hooks.json), so
 * the hook's words, not agy's kill, are what the model reads.
 */
// @limit measured: HOOK_TIMEOUT_S less 10 s, so the judge answers before its hook is killed
const HOOK_LIMIT_S = HOOK_TIMEOUT_S - 10;

/** What the judge's answer before a call is: one of agy's decisions, never `ask`. */
const DECISION_HEAD = String.raw`\A\{"decision":"(?:allow|deny|force_ask)"`;

/**
 * What its answer to any other event is: `{}` whole ({@link
 * AgyAfterAnswer}). Before a call agy reads `{}` as `allow` from 1.5.30, so
 * the hook passes it on only elsewhere.
 */
const NO_DECISION_WHOLE = String.raw`\A\{\}\z`;

/** The event a call about to run is handed under, as agy writes it. */
const BEFORE_CALL = String.raw`"hookEventName"\s*:\s*"PreToolUse"`;

/**
 * The hook's script. Its one line out is the judge's answer as the judge
 * wrote it. When the hook could not get one, it is `deny` with why before a
 * call, and `{}` on any other event, which takes no decision: agy logs one
 * there as a hook that failed (`unknown field "decision"`), as each model
 * call of a run outside a CawCo session did. A write to stdout that fails
 * exits 1, which the hook's shell answers ({@link judgingCommand}).
 */
const agyHookScript = (): string => `#!${perl()} -T
# CawCo: the hook every agy session of this home runs before and after each
# tool call, and as a model call starts and a turn ends. It hands the event to
# the session's judge, which its agy names in ${AGY_JUDGE_ENV}, and prints the
# judge's answer; without one, a call about to run is denied.
sub answer {
  print STDOUT $_[0], "\\n" or exit 1;
  close STDOUT or exit 1;
  exit 0;
}
sub deny {
  # Only a call about to run takes a decision: agy refuses one on any other event.
  answer('{}') if defined $call and length $call and $call !~ /${BEFORE_CALL}/;
  my $why = "cawco: $_[0], so this call did not run.";
  $why =~ s/([\\\\"])/\\\\$1/g;
  $why =~ tr/\\x00-\\x1f/ /;
  answer(qq({"decision":"deny","reason":"$why"}));
}
$SIG{__DIE__} = sub { deny("the hook failed (@_)") };
$SIG{ALRM} = sub { deny(${perlQuote(`this session's judge did not answer within ${HOOK_LIMIT_S}s`)}) };
$SIG{PIPE} = 'IGNORE';
alarm ${HOOK_LIMIT_S};
$call = do { local $/; <STDIN> };
deny("the call reached the hook with no input") unless length $call;
$call =~ tr/\\r\\n/  /;
($address) = (defined $ENV{${AGY_JUDGE_ENV}} ? $ENV{${AGY_JUDGE_ENV}} : '') =~ /\\A([0-9a-f]+)\\z/
  or deny("this agy session names no judge (${AGY_JUDGE_ENV})");
socket(JUDGE, 1, 1, 0) or deny("the hook could not open a socket ($!)");
connect(JUDGE, pack('H*', $address)) or deny("this session's judge did not answer ($!)");
select((select(JUDGE), $| = 1)[0]);
print JUDGE $call, "\\n" or deny("the call could not be handed to this session's judge ($!)");
$answer = do { local $/ = "${JUDGE_ANSWER_END_PERL}"; <JUDGE> };
defined $answer or deny("this session's judge answered nothing");
$answer =~ s/${JUDGE_ANSWER_END_PERL}\\z//;
close JUDGE;
$answer =~ /${DECISION_HEAD}/ or ($call !~ /${BEFORE_CALL}/ and $answer =~ /${NO_DECISION_WHOLE}/)
  or deny("this session's judge answered no decision");
answer($answer);
`;

/** The command agy runs for the hook at `script` (through `sh -c`). */
const hookCommand = (script: string): string =>
  `${shellQuote(perl())} -T ${shellQuote(script)}`;

/** What the hook's shell answers when the script could not: printed as agy reads a decision. */
const NOT_RUN = JSON.stringify({
  decision: "deny",
  reason:
    "cawco: this call did not run, because CawCo's hook could not run. Try it once more, then say what you meant to do and end your turn.",
} satisfies AgyAnswer);

/** The hook before a call: the script at `script`, or a denial when it or perl is missing, dies or fails. */
const judgingCommand = (script: string): string =>
  `${hookCommand(script)} || printf '%s\\n' ${shellQuote(NOT_RUN)}`;

/** One command agy runs for a hook event. */
interface AgyHookHandler {
  readonly command: string;
  readonly timeout: number;
  readonly type: "command";
}

/** A tool event's group: the tools its matcher (a regex agy anchors) takes, and their handlers. */
interface AgyToolHookGroup {
  readonly hooks: readonly AgyHookHandler[];
  readonly matcher: string;
}

/**
 * One named entry of agy's `hooks.json`, in the one shape agy 1.5.18 takes:
 * a tool event's handlers in matcher groups, every other event's as a flat
 * list. A group on another event fails the whole file ("command hook must
 * specify 'command'"), every hook in it with it, CawCo's judge included
 * (the project's `assets/b5b3ca96/REPORT.md` §1), so the type holds each
 * event to its shape.
 */
interface AgyHookEntry {
  readonly PostInvocation?: readonly AgyHookHandler[];
  readonly PostToolUse?: readonly AgyToolHookGroup[];
  readonly PreInvocation?: readonly AgyHookHandler[];
  readonly PreToolUse?: readonly AgyToolHookGroup[];
  readonly SessionStart?: readonly AgyHookHandler[];
  readonly Stop?: readonly AgyHookHandler[];
}

/**
 * An agy home's `config/hooks.json`, holding the hook at `script` alone,
 * before and after every tool, at each model call's start and at each
 * turn's end, with agy's limit on it: before, the judge's
 * answer and then the fleet's `PreToolUse` hooks, run twice, as agy runs a
 * call's hooks in order, skips one that fails and stops at a denial, and
 * both runs get the one decision (agy-decisions.ts); after, the fleet's
 * `PostToolUse` hooks (agy-fleet-hooks.ts). The fleet's hooks are never
 * entries of their own here: agy would hand them its own payload and read
 * its own answer, and a rewrite of theirs could undo the judge's. Nothing
 * but this writes the file, whole, so no sync changes its shape.
 */
const agyHooksFile = (script: string): string => {
  const handler: AgyHookHandler = {
    type: "command",
    command: hookCommand(script),
    timeout: HOOK_TIMEOUT_S,
  };
  const judging: AgyHookHandler = {
    ...handler,
    command: judgingCommand(script),
  };
  const entries: Readonly<Record<string, AgyHookEntry>> = {
    cawco: {
      PreToolUse: [{ matcher: ".*", hooks: [judging, judging] }],
      PostToolUse: [{ matcher: ".*", hooks: [handler] }],
      // A turn's first model call and its end, which tell a turn agy
      // starts by itself (agy-runtime.ts).
      PreInvocation: [handler],
      Stop: [handler],
    },
  };
  return `${JSON.stringify(entries, null, 2)}\n`;
};

/** The files whose names tell {@link brokenHooksFile}'s hook which way to fail. */
export const BROKEN_HOOK = {
  killed: "killed.txt",
  missing: "missing.txt",
  stuck: "stuck.txt",
} as const;

/**
 * A `config/hooks.json` whose hook before a call always fails, for the hook
 * check (agy-canary.ts): killed or outliving its timeout on a call that
 * names that file of {@link BROKEN_HOOK}, else a command that is not there.
 */
const brokenHooksFile = (): string => {
  const command = [
    'case "$(cat)" in',
    `*/${BROKEN_HOOK.killed}*) kill -KILL $$ ;;`,
    `*/${BROKEN_HOOK.stuck}*) exec sleep 60 ;;`,
    "esac",
    "exec /cawco/no-such-hook",
  ].join("\n");
  const entries: Readonly<Record<string, AgyHookEntry>> = {
    broken: {
      PreToolUse: [
        {
          matcher: ".*",
          // A short limit of its own: the check waits it out once.
          hooks: [{ type: "command", command, timeout: 2 }],
        },
      ],
    },
  };
  return `${JSON.stringify(entries, null, 2)}\n`;
};

/** The hook could not be written. */
class AgyHookWriteError extends Schema.TaggedError<AgyHookWriteError>()(
  "AgyHookWriteError",
  { path: Schema.String, cause: Schema.Defect() }
) {}

/**
 * Writes the hook's script to `script` and the hooks.json that runs it into
 * agy dir `dir` (`--gemini-dir`), each whole (core state-file.ts). The
 * script is read-only: the hook is what every call passes, so nothing
 * rewrites it but this.
 */
export const writeAgyHook = Effect.fn("writeAgyHook")(function* (
  dir: string,
  script: string
) {
  const hooks = join(dir, "config", "hooks.json");
  yield* Effect.tryPromise({
    try: () => writeStateFile(script, agyHookScript(), { mode: 0o444 }),
    catch: (cause) => new AgyHookWriteError({ path: script, cause }),
  });
  yield* Effect.tryPromise({
    try: () => writeStateFile(hooks, agyHooksFile(script)),
    catch: (cause) => new AgyHookWriteError({ path: hooks, cause }),
  });
});

/** Writes the broken hook ({@link brokenHooksFile}) into agy dir `dir`. */
export const writeBrokenAgyHook = Effect.fn("writeBrokenAgyHook")(function* (
  dir: string
) {
  const hooks = join(dir, "config", "hooks.json");
  yield* Effect.tryPromise({
    try: () => writeStateFile(hooks, brokenHooksFile()),
    catch: (cause) => new AgyHookWriteError({ path: hooks, cause }),
  });
});

/** The judge's socket could not be packed or served. */
class AgyJudgeError extends Schema.TaggedError<AgyJudgeError>()(
  "AgyJudgeError",
  { socket: Schema.String, why: Schema.String }
) {}

/**
 * The environment an `agy acp` session is started with for its hook to
 * reach the judge at `socket` ({@link AGY_JUDGE_ENV}).

 */
export const agyJudgeEnv = Effect.fn("agyJudgeEnv")(function* (socket: string) {
  const packed = yield* fromPromise(() => packedSocketAddress(socket));
  if (!packed.ok) {
    return yield* new AgyJudgeError({
      socket,
      why: `${perl()} could not pack its address (${packed.why})`,
    });
  }
  return { [AGY_JUDGE_ENV]: packed.address };
});

/** What one session's judge does with the events its hook hands it. */
export interface AgyAnswering {
  /** Its decision on a call about to run; `line` is the event as agy wrote it. */
  readonly before: (
    event: Extract<AgyHookEvent, { kind: "before" }>,
    line: string
  ) => Promise<AgyAnswer>;
  /** Every other event, heard before agy goes on: it takes no decision. */
  readonly told: (
    event: Exclude<AgyHookEvent, { kind: "before" }>,
    line: string
  ) => Promise<void> | void;
}

/** A judge's answer as the hook passes it on: never with the end mark inside it (JSON escapes a NUL). */
const answerText = (answer: AgyAnswer | AgyAfterAnswer): string =>
  `${JSON.stringify(answer)}${JUDGE_ANSWER_END}`;

/**
 * Serves one session's judge on `socket` for as long as the scope is open:
 * each connection is one run of the hook, whose first line is an event as
 * agy handed it. A call about to run is answered with its decision, made by
 * `answer` once and held in `decisions`; any other event by `answer`; a line
 * of no shape agy sends is denied. The socket is removed as the scope closes.
 */
export const serveAgyJudge = Effect.fn("serveAgyJudge")(function* (
  socket: string,
  decisions: AgyDecisions,
  answer: AgyAnswering
) {
  const answered = async (line: string): Promise<string> => {
    const event = agyHookEventOf(line);
    if (event === undefined) {
      return answerText(UNREAD_EVENT);
    }
    if (event.kind === "before") {
      return answerText(
        await decisions.decide(event.call, () => answer.before(event, line))
      );
    }
    await answer.told(event, line);
    return answerText(NO_DECISION);
  };
  yield* Effect.acquireRelease(
    Effect.callback<Server, AgyJudgeError>((resume) => {
      rmSync(socket, { force: true });
      const server = createServer((connection) => {
        const chunks: Buffer[] = [];
        connection.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          const read = Buffer.concat(chunks);
          const end = read.indexOf(10);
          if (end < 0) {
            return;
          }
          connection.removeAllListeners("data");
          answered(read.subarray(0, end).toString("utf8")).then(
            (text) => connection.end(text),
            // An event after the fact whose reading failed: its hook ends
            // with no answer, which changes nothing that ran.
            (error: unknown) => {
              console.warn("[agy] a hook event was not read:", error);
              connection.destroy();
            }
          );
        });
        // A hook agy killed mid-call leaves nothing to answer.
        connection.on("error", () => connection.destroy());
      });
      server.once("error", (error) =>
        resume(Effect.fail(new AgyJudgeError({ socket, why: error.message })))
      );
      server.listen(socket, () => resume(Effect.succeed(server)));
    }),
    (server) =>
      Effect.sync(() => {
        server.close();
        rmSync(socket, { force: true });
      })
  );
});
