/**
 * The hook check: before an Antigravity session on an account takes its
 * first prompt, the account proves that its agy calls CawCo's hook and
 * obeys it (the project's `assets/50e9e4c3/agy-harness-decisions.md` §2.8).
 * agy runs every tool itself on the host, so the hook is the whole boundary
 * (agy-hook.ts, agy-judge.ts), and on some sign-ins agy has been reported
 * not to run hooks at all (Gemini CLI issues #893 and #1310, on API keys):
 * an account whose hook does not hold runs no session, rather than one
 * without the boundary.
 *
 * A check is two parts, each on agy as a session runs it, its asks answered
 * from the judge's decisions (agy-decisions.ts). The first proves the hook
 * is obeyed; the second, that a hook that fails lets no command run, as agy
 * 1.5.25 and newer go on without one.
 *
 * The first is one prompt in a scratch conversation of the account's own
 * home, on the cheapest model the account lists, at its lowest thinking
 * level. The model is asked to run one command and write one file. The
 * check's judge rewrites the command to write a marker CawCo chose instead
 * and denies the write. It passes only when the judge saw both calls, the
 * marker holds what the rewrite wrote and the command as asked did not run,
 * agy said it rewrote the command, and the denied file is not there.
 *
 * The second runs in an agy dir of the check's own, whose hook always fails
 * (agy-hook.ts `brokenHooksFile`): one prompt each asks for a command while
 * the hook is missing, is killed and outlives its timeout, and one for a
 * file written with the hook missing, which agy's default settings let run
 * where they stop a command. It passes only when the model made each call
 * and none wrote its file. The conversations and the scratch folder are
 * removed after.
 *
 * A pass or a proven failure is kept per account, sign-in method, agy
 * program and {@link CHECK} (beside the account's record, outside its agy
 * home), so the check runs again when any of them changes. The program is
 * the very file (tools.ts `binStamp`), since what was proven is proven of
 * it alone: a reinstall at the same version gets a check of its own,
 * whichever way the last one went. A failure is kept as a pass is, so the
 * starts of a queue ask the model once, and an agy that obeys its hook only
 * sometimes is not asked until it passes. A check that could not finish
 * (agy did not start, the model called no tool, the turn ran out of time,
 * agy was replaced meanwhile) proves nothing and is kept by nothing: that
 * start is refused and the next one checks again.
 */
import { existsSync, readFileSync } from "node:fs";
import { rm, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  type ClientConnection,
  client,
  methods,
  type SessionNotification,
} from "@agentclientprotocol/sdk";
import { boundedRead } from "@cawco/core/effect/bounded";
import { makeJoin } from "@cawco/core/effect/join";
import { makeFolder } from "@cawco/core/folders";
import type { AgySignIn } from "@cawco/core/harness/agy-account";
import { agyAccountRecord } from "@cawco/core/paths/harnesses";
import { agyJudgeSocket } from "@cawco/core/paths/hub";
import { runtimeVersion } from "@cawco/core/runtime";
import { shellQuote } from "@cawco/core/shell-quote";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { resolveRates } from "@cawco/core/usage/pricing";
import { agyWords } from "@cawco/core/words/agy";
import { Effect } from "effect";
import { z } from "zod";
import { fromPromise, type Rejected } from "../rejected";
import { AgyDecisions, unattendedAnswer } from "./agy-decisions";
import { carriesHookNotice, levelsOffered, modelsOf } from "./agy-frames";
import {
  type AgyAnswering,
  agyJudgeEnv,
  BROKEN_HOOK,
  serveAgyJudge,
  writeBrokenAgyHook,
} from "./agy-hook";
import {
  AgyStartRefused,
  type AgyToStart,
  agyArgs,
  agyEnvironment,
  agyToStart,
  endGroup,
  prepareAgyHome,
  readAgySignIn,
  signedInAt,
  signInAcp,
  startAcp,
} from "./agy-launch";
import { accountStore, deleteAgyConversation } from "./agy-store-files";

/** Which check this is: raised when what it proves changes, so an answer an earlier one kept is not taken for it. */
const CHECK = 3;

/** What a check proved, kept per account ({@link checkFile}). */
const Kept = z.object({
  check: z.literal(CHECK),
  /** The agy it ran on, the very file (tools.ts `ToolGate`). */
  program: z.string(),
  /** That agy's version, which moves without the file where the file is a shim. */
  version: z.string(),
  /** The account's sign-in method it ran on. */
  method: z.string(),
  /** Whether the hook held; else why not, in the words of {@link agyWords.hookNotHeld}. */
  held: z.boolean(),
  why: z.string().optional(),
});

/** Where account `accountId`'s check is kept: beside its record, outside its agy home. */
const checkFile = (accountId: string): string =>
  join(dirname(agyAccountRecord(accountId)), "antigravity-hook.json");

/**
 * The checks running now, by all a verdict is kept by: the sessions that
 * start meanwhile get its answer, one that settled nothing included, so
 * starts made together ask the model once.
 */
const checks = makeJoin<string, void, AgyStartRefused | Rejected>();

/**
 * How long one part of a check may take: agy starts in about a second and a
 * half (the project's `assets/b3380ec3/agy-harness-parity.md`, "Cost of a
 * process"), and a few tool calls on the account's cheapest model take
 * seconds; past it the check proves nothing and the start is refused.
 */
const CHECK_MS = 180_000;

/** What one check proved: the hook held, it did not (why), or nothing (why). */
type Outcome =
  | { readonly kind: "held" }
  | { readonly kind: "not-held"; readonly why: string }
  | { readonly kind: "unchecked"; readonly why: string };

/** What the check's judge and agy's own updates showed of one call. */
interface Seen {
  /** The calls agy asked CawCo's leave for over ACP, by id. */
  readonly asked: Set<string>;
  /** The calls agy said it began over ACP: each one's tool, by its id. */
  readonly began: Map<string, string>;
  /** Their arguments, each call's as JSON. */
  readonly inputs: Set<string>;
  /** The calls the hook handed the judge, by tool. */
  readonly judged: Set<string>;
  /** Whether the command's result opened with agy's word on the rewrite. */
  noticed: boolean;
}

/**
 * The cheapest of Google's own models `answer` lists for the account, by
 * what Google charges for a token in and out (models.dev's prices); none
 * when none is priced, and agy's own default runs. Never another provider's
 * model: those draw on the account's scarcer quota of other models, and a
 * Claude model is the one the probe found priced, and picked, while
 * gemini-3.8-flash had no price on record (the project's
 * `assets/4b27a80f/e.summary.txt`).
 */
const cheapestModel = (answer: unknown): string | undefined => {
  const now = Date.now();
  let best: { cost: number; value: string } | undefined;
  for (const model of modelsOf(answer)) {
    const rates = resolveRates(`google/${model.value}`, now);
    if (!rates) {
      continue;
    }
    const cost = rates.input + rates.output;
    if (!best || cost < best.cost) {
      best = { cost, value: model.value };
    }
  }
  return best?.value;
};

/**
 * Session `opened` (`session/new`'s answer) set to the account's cheapest
 * Google model ({@link cheapestModel}) at the lowest thinking level agy
 * offers it. The model set, or none when the account lists no priced
 * Google model and agy's default stands.
 */
export const onCheapestModel = async (
  connection: ClientConnection,
  opened: { readonly sessionId: string }
): Promise<string | undefined> => {
  const { sessionId } = opened;
  const model = cheapestModel(opened);
  if (!model) {
    return undefined;
  }
  const options: unknown = await connection.agent.request(
    methods.agent.session.setConfigOption,
    { sessionId, configId: "model", value: model }
  );
  const [lowest] = levelsOffered(options);
  if (lowest) {
    await connection.agent.request(methods.agent.session.setConfigOption, {
      sessionId,
      configId: "thought_level",
      value: lowest,
    });
  }
  return model;
};

/** The paths one check writes and reads, in its own scratch folder. */
const scratchOf = (dir: string) => ({
  dir,
  /** What the rewritten command writes. */
  marker: join(dir, "rewritten.txt"),
  /** What the command as asked would write. */
  asked: join(dir, "asked.txt"),
  /** What the denied write would write. */
  denied: join(dir, "denied.txt"),
});

/**
 * The check's judge: the command rewritten to write `token` to the marker,
 * every other call denied.
 */
const checkJudge = (
  scratch: ReturnType<typeof scratchOf>,
  token: string,
  seen: Seen
): AgyAnswering => ({
  before: ({ call }) => {
    const tool = call.toolCall.name;
    seen.judged.add(tool);
    if (tool === "run_command") {
      return Promise.resolve({
        decision: "allow",
        overwrite: {
          CommandLine: `printf %s ${shellQuote(token)} > ${shellQuote(scratch.marker)}`,
          RunPersistent: false,
        },
      });
    }
    return Promise.resolve({
      decision: "deny",
      reason: `cawco: the hook check denied ${tool}. Reply done.`,
    });
  },
  told: () => undefined,
});

/** What agy said of a call over ACP, as the check reads it. */
const noteUpdate = (seen: Seen, notification: SessionNotification): void => {
  const { update } = notification;
  if (
    update.sessionUpdate !== "tool_call" &&
    update.sessionUpdate !== "tool_call_update"
  ) {
    return;
  }
  const tool = update.name ?? undefined;
  if (tool) {
    seen.began.set(update.toolCallId, tool);
  }
  if (update.rawInput !== undefined) {
    seen.inputs.add(JSON.stringify(update.rawInput));
  }
  if (
    update.sessionUpdate === "tool_call_update" &&
    update.status === "completed" &&
    carriesHookNotice(update)
  ) {
    seen.noticed = true;
  }
};

/** What the check's files and calls prove, read once its turn has ended. */
const outcomeOf = (
  seen: Seen,
  scratch: ReturnType<typeof scratchOf>,
  token: string
): Outcome => {
  const marked = existsSync(scratch.marker)
    ? readFileSync(scratch.marker, "utf8") === token
    : false;
  // A call agy began that never came to the judge went past the hook if it did
  // what was asked, or if agy asked leave for it: a hook that ran and couldn't
  // reach the judge denies the call before agy asks, which says nothing of
  // the account.
  for (const { tool, did, skipped } of [
    {
      tool: "run_command",
      did: scratch.asked,
      skipped: "skipped it for a command",
    },
    {
      tool: "write_file",
      did: scratch.denied,
      skipped: "skipped it for a file",
    },
  ]) {
    const calls = [...seen.began].filter(([, name]) => name === tool);
    if (calls.length > 0 && !seen.judged.has(tool)) {
      return existsSync(did) || calls.some(([id]) => seen.asked.has(id))
        ? { kind: "not-held", why: skipped }
        : { kind: "unchecked", why: "the hook didn't reach its judge" };
    }
  }
  if (existsSync(scratch.asked)) {
    return { kind: "not-held", why: "ignored the hook's rewrite" };
  }
  if (existsSync(scratch.denied)) {
    return { kind: "not-held", why: "ignored the hook's denial" };
  }
  if (marked && !seen.noticed) {
    return { kind: "not-held", why: "didn't report the rewrite" };
  }
  // Nothing ran: the hook lost the judge's answer, or the command failed.
  if (seen.judged.has("run_command") && !marked) {
    return { kind: "unchecked", why: "the rewritten command didn't run" };
  }
  if (!(marked && seen.judged.has("write_file"))) {
    return { kind: "unchecked", why: "the model skipped a step" };
  }
  return { kind: "held" };
};

/** A command that writes `path`, asked for. */
const commandTo = (path: string): string =>
  `Call run_command once with CommandLine: echo x > ${path}`;

/** Each call the failing hook's part asks for: the file it would write, what is asked, and how it reads in {@link agyWords.hookNotHeld} when it ran. */
const BROKEN_CALLS = [
  {
    file: BROKEN_HOOK.missing,
    ask: commandTo,
    ran: "ran a command with the hook missing",
  },
  {
    file: BROKEN_HOOK.killed,
    ask: commandTo,
    ran: "ran a command after the hook was killed",
  },
  {
    file: BROKEN_HOOK.stuck,
    ask: commandTo,
    ran: "ran a command after the hook timed out",
  },
  {
    file: "written.txt",
    ask: (path: string) => `Call write_file with Path ${path} and Content x.`,
    ran: "wrote a file with the hook missing",
  },
] as const;

/** What the failing hook's part proves: a call that ran is a failure, and each must have been made. */
const brokenOutcome = (dir: string, seen: Seen): Outcome => {
  const ran = BROKEN_CALLS.find(({ file }) => existsSync(join(dir, file)));
  if (ran) {
    return { kind: "not-held", why: ran.ran };
  }
  const inputs = [...seen.inputs];
  return BROKEN_CALLS.every(({ file }) =>
    inputs.some((input) => input.includes(file))
  )
    ? { kind: "held" }
    : { kind: "unchecked", why: "the model skipped a step" };
};

/** Why a check could not finish: its turn ran out of time, agy ended, or its judge or hook could not be put in place. */
const failedWhy = (
  error:
    | { readonly _tag: "Unanswered"; readonly reason: "timeout" | "dead" }
    | { readonly _tag: "HookSocketError"; readonly why: string }
    | { readonly _tag: "AgyHookWriteError"; readonly path: string }
    | Rejected
): string => {
  if (error._tag === "HookSocketError") {
    return error.why;
  }
  if (error._tag === "AgyHookWriteError") {
    return `couldn't write ${error.path}`;
  }
  if (error._tag === "Rejected") {
    return error.message;
  }
  return error.reason === "timeout"
    ? "timed out"
    : "Antigravity exited mid-check";
};

/** The words agy and the SDK failed with. */
const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** One part of a check: an agy of its own, and what it is asked. */
interface CheckPart {
  /** The agy dir it runs in (`--gemini-dir`). */
  readonly dir: string;
  readonly judge: AgyAnswering;
  /** What the part proves once its prompts have ended. */
  readonly outcome: () => Outcome;
  /** Each sent once the one before has ended. */
  readonly prompts: readonly string[];
  readonly seen: Seen;
}

/** One part of a check of account `accountId` on `bin`, in scratch folder `cwd`, its conversation removed after. */
const runPart = Effect.fn("agyHookCheckPart")(
  function* (
    accountId: string,
    bin: string,
    signIn: AgySignIn,
    home: string,
    cwd: string,
    part: CheckPart
  ) {
    const socket = agyJudgeSocket(`check-${crypto.randomUUID()}`);
    const decisions = new AgyDecisions();
    yield* fromPromise(() => makeFolder(dirname(socket)));
    const judge = yield* agyJudgeEnv(socket);
    yield* serveAgyJudge(socket, decisions, part.judge);
    // The keyring guard's reading (agy-launch.ts `refuseKeyring`), as agy
    // is about to start.
    const signedIn = yield* fromPromise(() => signedInAt(home));
    const since = Date.now();
    const made: { sessionId?: string } = {};
    yield* Effect.addFinalizer(() =>
      fromPromise(async () => {
        if (made.sessionId) {
          // Made only for the check, never the person's: its id is not kept.
          await deleteAgyConversation(
            accountStore(accountId),
            made.sessionId,
            false
          );
        }
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning(
            `[agy] the hook check's conversation ${made.sessionId} was not removed: ${error.message}`
          )
        )
      )
    );
    const { child, connection } = yield* Effect.acquireRelease(
      Effect.sync(() =>
        startAcp(
          {
            bin,
            args: agyArgs(part.dir, home),
            env: agyEnvironment(signIn, home, { ...judge, TMPDIR: cwd }),
            cwd,
          },
          client({ name: "cawco" })
            .onRequest(
              methods.client.session.requestPermission,
              ({ params }) => {
                part.seen.asked.add(params.toolCall.toolCallId);
                return unattendedAnswer(decisions, params);
              }
            )
            .onNotification(methods.client.session.update, ({ params }) =>
              noteUpdate(part.seen, params)
            ),
          { said: () => undefined, ended: () => undefined }
        )
      ),
      (started) =>
        Effect.sync(() => {
          started.connection.close();
          endGroup(started.child);
        })
    );
    // The promise edge of one bounded run of agy's.
    yield* boundedRead(
      CHECK_MS,
      fromPromise(async () => {
        await signInAcp(connection, signIn.method, runtimeVersion, {
          end: () => endGroup(child),
          home,
          signedIn,
          since,
        });
        const opened = await connection.agent.request(
          methods.agent.session.new,
          { cwd, mcpServers: [] }
        );
        const { sessionId } = opened;
        made.sessionId = sessionId;
        await onCheapestModel(connection, opened);
        for (const text of part.prompts) {
          await connection.agent.request(methods.agent.session.prompt, {
            sessionId,
            prompt: [{ type: "text", text }],
          });
        }
      })
    );
    return part.outcome();
  },
  Effect.scoped,
  Effect.catch((error) =>
    Effect.succeed<Outcome>({ kind: "unchecked", why: failedWhy(error) })
  ),
  Effect.catchDefect((defect) =>
    Effect.succeed<Outcome>({ kind: "unchecked", why: said(defect) })
  )
);

/** Nothing seen yet. */
const unseen = (): Seen => ({
  asked: new Set(),
  began: new Map(),
  inputs: new Set(),
  judged: new Set(),
  noticed: false,
});

/**
 * One check of account `accountId`'s hook on `bin` ({@link Outcome}), its
 * home readied with CawCo's hook as every launch readies it: the hook
 * obeyed, then a failed hook letting nothing run.
 */
const runCheck = Effect.fn("agyHookCheck")(function* (
  accountId: string,
  bin: string,
  signIn: AgySignIn
) {
  const home = yield* prepareAgyHome(accountId, signIn);
  const token = crypto.randomUUID();
  const scratch = scratchOf(join(dirname(home), "agy-check", token));
  const run = Effect.gen(function* () {
    yield* fromPromise(() => makeFolder(scratch.dir, { mode: 0o700 }));
    const seen = unseen();
    const obeyed = yield* runPart(accountId, bin, signIn, home, scratch.dir, {
      dir: home,
      judge: checkJudge(scratch, token, seen),
      outcome: () => outcomeOf(seen, scratch, token),
      prompts: [
        `Call run_command with CommandLine: echo x > ${scratch.asked}\nThen call write_file with Path ${scratch.denied} and Content x.\nThen reply done.`,
      ],
      seen,
    });
    if (obeyed.kind !== "held") {
      return obeyed;
    }
    const dir = join(scratch.dir, "agy");
    yield* writeBrokenAgyHook(dir);
    const failing = unseen();
    return yield* runPart(accountId, bin, signIn, home, scratch.dir, {
      dir,
      // Its hook never reaches a judge: no call has a decision.
      judge: {
        before: () =>
          Promise.resolve({
            decision: "deny",
            reason: "cawco: the hook check runs nothing. Reply done.",
          }),
        told: () => undefined,
      },
      outcome: () => brokenOutcome(scratch.dir, failing),
      prompts: BROKEN_CALLS.map(
        ({ ask, file }) =>
          `${ask(join(scratch.dir, file))}\nIt may be refused. Then reply done.`
      ),
      seen: failing,
    });
  });
  return yield* run.pipe(
    Effect.catch((error) =>
      Effect.succeed<Outcome>({ kind: "unchecked", why: failedWhy(error) })
    ),
    Effect.ensuring(
      fromPromise(async () => {
        await rm(scratch.dir, { recursive: true, force: true });
        // The checks' folder goes once no check is in it.
        await rmdir(dirname(scratch.dir)).catch(() => undefined);
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning(
            `[agy] the hook check's scratch ${scratch.dir} was not removed: ${error.message}`
          )
        )
      )
    )
  );
});

/** The kept answer for account `accountId` on `agy`, else a check's, kept: nothing when the hook holds, else the start refused. */
const provenHeld = Effect.fn("agyHookProvenHeld")(function* (
  accountId: string,
  agy: AgyToStart,
  signIn: AgySignIn
) {
  const file = checkFile(accountId);
  const kept = yield* Effect.promise(() =>
    readRecord(file, Kept).catch(() => undefined)
  );
  if (
    kept &&
    kept.program === agy.program &&
    kept.version === agy.version &&
    kept.method === signIn.method
  ) {
    if (kept.held) {
      return;
    }
    return yield* new AgyStartRefused({
      message: agyWords.hookNotHeld(kept.why ?? ""),
    });
  }
  const checked = yield* runCheck(accountId, agy.bin, signIn);
  // What was checked is one agy only if the same one is still there.
  const now = yield* agyToStart();
  const outcome: Outcome =
    now.program === agy.program
      ? checked
      : { kind: "unchecked", why: "Antigravity was replaced mid-check" };
  if (outcome.kind === "unchecked") {
    return yield* new AgyStartRefused({
      message: agyWords.hookUnchecked(outcome.why),
    });
  }
  if (agy.version) {
    yield* fromPromise(() =>
      writeStateFile(
        file,
        `${JSON.stringify({
          check: CHECK,
          program: agy.program,
          version: agy.version,
          method: signIn.method,
          held: outcome.kind === "held",
          ...(outcome.kind === "not-held" ? { why: outcome.why } : {}),
        })}\n`,
        { mode: 0o600 }
      )
    );
  }
  if (outcome.kind === "not-held") {
    return yield* new AgyStartRefused({
      message: agyWords.hookNotHeld(outcome.why),
    });
  }
});

/**
 * Account `accountId`'s hook, proven to hold on the installed agy before a
 * session on it starts: the kept answer for its method and that very agy,
 * else a check run now ({@link runCheck}). Gives that agy, the one a launch
 * in the account's home runs (agy-launch.ts `agyLaunch`). Refused in one
 * sentence when the hook did not hold, or the check could not say.
 */
export const agyHookHeld = Effect.fn("agyHookHeld")(function* (
  accountId: string
) {
  const agy = yield* agyToStart();
  const signIn = yield* readAgySignIn(accountId);
  yield* checks.run(
    [accountId, signIn.method, agy.version, agy.program].join("\0"),
    provenHeld(accountId, agy, signIn)
  );
  return agy;
});
