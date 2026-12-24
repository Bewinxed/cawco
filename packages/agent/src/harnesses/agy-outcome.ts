/**
 * How an agy turn really ended. agy answers a prompt Google's API failed
 * with `end_turn`, writes the failure as an error step in the conversation's
 * own store (`<app-data>/conversations/<id>.db`, its `steps` table), and
 * maps a spent quota to the stop reason `refusal`. So the turn's end reads
 * the steps the prompt added, read-only, and says a spent quota as CawCo's
 * limit stop with its reset time, and any other error in its own words. A
 * turn that ends before agy has written that step says the error agy ended
 * it on (its `Stop` hook's, or its {@link streamedError}). This follows T3
 * Code's `AntigravityTurnOutcome.ts` (its step types and the patterns of
 * agy's error text are read from it).
 *
 * In agy's own default home, which CawCo reads only as plain files and
 * never writes (a SQLite read of a store agy has open writes its shared
 * index beside it), the steps are read from the end of the conversation's
 * transcript instead, whose `ERROR_MESSAGE` step holds the same error
 * (agy-history.ts). agy 1.5.29 writes there the calls to Google it tries
 * again, but not the error that ended the turn, which it only streams.
 */
import { Database } from "bun:sqlite";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { PROVIDER_PAUSE_MS, providerFault } from "@cawco/core/accounts";
import { AGY_APP_DATA, AGY_OWN_APP_DATA } from "@cawco/core/paths/harnesses";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { agyWords } from "@cawco/core/words/agy";
import { Effect } from "effect";
import { runSync } from "../daemon-runtime";
import { type AgyStep, agySteps } from "./agy-history";
import { agyTranscriptPath } from "./agy-store-files";
import { wireField } from "./proto-wire";

/** `CORTEX_STEP_TYPE_ERROR_MESSAGE` in agy's store. */
const ERROR_STEP = 17;
/**
 * Where an error step's payload holds the error in one line: its
 * `error_message`, that message's `error`, and there its short form (1.5.29,
 * a step read off its store; the fields beside it are a sentence of agy's
 * that says none of it, and the error with its stack trace).
 */
const ERROR_FIELDS = [24, 3, 2] as const;

/** A spent quota: Google's reason for it, its status as Google and as agy's image tool write it, and Google's sentence. */
const QUOTA_EXHAUSTED =
  /\breason:QUOTA_EXHAUSTED\b|\bRESOURCE_EXHAUSTED\b|\bResourceExhausted\b|\bexhausted your capacity\b/u;
/** What names the quota's own reset, where a bare `retryDelay` may be a pause between requests. */
const RESET_NAMED =
  /\bquotaReset(?:TimeStamp|Delay):|\bResets in |\bquota (?:will reset|resets) after /u;
const RESET_TIMESTAMP = /\bquotaResetTimeStamp:([^\s\]]+)/u;
const RESET_DELAY =
  /\b(?:quotaResetDelay|retryDelay):((?:\d+(?:\.\d+)?(?:ns|us|µs|ms|h|m|s))+)(?=[\s\]])/u;
const RESETS_IN =
  /(?:\bResets in|\bquota (?:will reset|resets) after) ((?:\d+(?:\.\d+)?(?:ns|us|µs|ms|h|m|s))+)/u;
const DURATION_PART = /(\d+(?:\.\d+)?)(ns|us|µs|ms|h|m|s)/gu;
const UNIT_MS: Readonly<Record<string, number>> = {
  ns: 1e-6,
  us: 1e-3,
  µs: 1e-3,
  ms: 1,
  s: MINUTE_MS / 60,
  m: MINUTE_MS,
  h: HOUR_MS,
};
/** Google's API error as agy renders it: `Error 429, Message: …, Status: RESOURCE_EXHAUSTED`. */
const API_ERROR =
  /Error (\d{3}), Message: ((?:(?!, Status: ).)+), Status: ([A-Z_]+|\d{3}[^,\n]*)/su;
/** agy 1.5 with a Google account: `STATUS (code NNN): message`. */
const STATUS_ERROR = /(?<![A-Z_])([A-Z_]+) \(code (\d{3})\): (\P{Cc}+)/u;

/**
 * How agy 1.5.29 streams the error that ended a turn, as one part of its
 * reply (its binary's format `\n⚠ %s\n`): `agent executor error: …` with the
 * error its `Stop` hook names, or a sentence of its own for a lost network.
 */
const STREAMED_ERROR = /^\n⚠ (?:agent executor error: )?([\s\S]+)\n$/u;
/** What agy's error names of its own steps, before Google's or the network's words. */
const ERROR_LEAD =
  /^(?:agent executor error: )?(?:generating and executing: )*/u;

/** The error that ended agy's turn, when `text`, a part of its reply, is agy saying it. */
export const streamedError = (text: string): string | undefined =>
  STREAMED_ERROR.exec(text)?.[1]?.trim();

/**
 * Where a conversation's steps are read: an account's home, whose store
 * CawCo reads; or agy's own default home, whose transcript it reads.
 */
export interface AgySteps {
  readonly home: string;
  readonly own: boolean;
}

/** The conversation store of session `sessionId` in account home `home`. */
const storeOf = (home: string, sessionId: string): string =>
  join(home, AGY_APP_DATA, "conversations", `${sessionId}.db`);

/** How much of a transcript's end is read for its last steps: the few the turn's end needs. */
const TAIL_BYTES = 256 * 1024;

/** The whole steps of the end of session `sessionId`'s transcript, oldest first. */
export const tailSteps = (
  { home, own }: AgySteps,
  sessionId: string
): AgyStep[] =>
  runSync(
    Effect.acquireUseRelease(
      Effect.try(() =>
        openSync(
          agyTranscriptPath(
            join(home, own ? AGY_OWN_APP_DATA : AGY_APP_DATA),
            sessionId
          ),
          "r"
        )
      ),
      (fd) =>
        Effect.try(() => {
          const { size } = fstatSync(fd);
          const length = Math.min(size, TAIL_BYTES);
          const bytes = Buffer.alloc(length);
          readSync(fd, bytes, 0, length, size - length);
          const lines = bytes.toString("utf8").split("\n");
          // A read that starts mid-line drops that line.
          return agySteps((length < size ? lines.slice(1) : lines).join("\n"));
        }),
      (fd) => Effect.sync(() => closeSync(fd))
    ).pipe(Effect.orElseSucceed(() => []))
  );

/** `work` on the store read-only, or nothing when it is not there or not readable. */
const reading = <A>(
  file: string,
  work: (database: Database) => A
): A | undefined =>
  runSync(
    Effect.acquireUseRelease(
      Effect.try(() => new Database(file, { readonly: true })),
      (database) => Effect.try(() => work(database)),
      (database) => Effect.sync(() => database.close())
    ).pipe(Effect.orElseSucceed(() => undefined))
  );

/** The last step's index of session `sessionId`: where a prompt's steps begin after; -1 for none. */
export const lastStep = (at: AgySteps, sessionId: string): number =>
  at.own
    ? (tailSteps(at, sessionId).at(-1)?.step_index ?? -1)
    : storeLastStep(at.home, sessionId);

const storeLastStep = (home: string, sessionId: string): number =>
  reading(storeOf(home, sessionId), (database) => {
    const row = database
      .query<{ idx: number | null }, []>("SELECT max(idx) AS idx FROM steps")
      .get();
    return row?.idx ?? -1;
  }) ?? -1;

/**
 * The last step of session `sessionId` in agy's own home `home`, when it is
 * the model's closing words of the turn that began after step `after`: a
 * reply that calls no tool. The one word there of a turn's end while a
 * command runs in the background, as no hook of CawCo's runs in that home.
 */
export const closingStep = (
  home: string,
  sessionId: string,
  after: number
): number | undefined => {
  const last = tailSteps({ home, own: true }, sessionId).at(-1);
  return last &&
    last.step_index > after &&
    last.type === "PLANNER_RESPONSE" &&
    last.status === "DONE" &&
    !last.tool_calls?.length
    ? last.step_index
    : undefined;
};

/** The steps after `after` that are prompts of session `sessionId`, by index, in the order agy took them up: none it has not written yet. */
export const promptSteps = (
  at: AgySteps,
  sessionId: string,
  after: number
): number[] =>
  tailSteps(at, sessionId).flatMap((step) =>
    step.type === "USER_INPUT" && step.step_index > after
      ? [step.step_index]
      : []
  );

/** An error step of agy's: its text whole, its details and stack trace with it, and the error in one line where the step holds one. */
interface ErrorStep {
  readonly error: string | undefined;
  readonly text: string;
}

/** The last step after `after`, when that step is an error. */
export const errorAfter = (
  at: AgySteps,
  sessionId: string,
  after: number
): ErrorStep | undefined => {
  if (at.own) {
    const last = tailSteps(at, sessionId).at(-1);
    return last && last.step_index > after && last.type === "ERROR_MESSAGE"
      ? { text: last.error ?? "", error: last.error }
      : undefined;
  }
  return storeErrorAfter(at.home, sessionId, after);
};

const storeErrorAfter = (
  home: string,
  sessionId: string,
  after: number
): ErrorStep | undefined =>
  reading(storeOf(home, sessionId), (database) => {
    const row = database
      .query<{ payload: Uint8Array | null; type: number }, [number]>(
        "SELECT step_type AS type, step_payload AS payload FROM steps WHERE idx > ? ORDER BY idx DESC LIMIT 1"
      )
      .get(after);
    return row?.type === ERROR_STEP && row.payload
      ? {
          text: new TextDecoder().decode(row.payload),
          error: errorLine(row.payload),
        }
      : undefined;
  });

/** The error an error step's payload says in one line ({@link ERROR_FIELDS}); none in a payload of another shape. */
const errorLine = (payload: Uint8Array): string | undefined =>
  runSync(
    Effect.try(() => {
      let at: Uint8Array | undefined = payload;
      for (const field of ERROR_FIELDS) {
        at = at && wireField(at, field)?.body;
      }
      return at && new TextDecoder().decode(at).trim();
    }).pipe(Effect.orElseSucceed(() => undefined))
  );

/** When the quota resets, epoch ms, as the error says it: a time, else a delay from now. */
const resetOf = (text: string, now: number): number | undefined => {
  const stamp = RESET_TIMESTAMP.exec(text)?.[1];
  if (stamp && !Number.isNaN(Date.parse(stamp))) {
    return Date.parse(stamp);
  }
  const delay = RESET_DELAY.exec(text)?.[1] ?? RESETS_IN.exec(text)?.[1];
  if (!delay) {
    return;
  }
  let ms = 0;
  for (const [, amount, unit] of delay.matchAll(DURATION_PART)) {
    ms += Number(amount) * (UNIT_MS[unit ?? ""] ?? 0);
  }
  return ms > 0 ? now + ms : undefined;
};

/** How a turn ended badly, in CawCo's words; none for a turn that did not. */
export type TurnFault =
  | {
      atLimit: true;
      /** When the quota resets, epoch ms, as Google said it; absent when it didn't. */
      resetsAt?: number;
      words: string;
    }
  | {
      atLimit?: undefined;
      /**
       * Google refused the request as invalid (`INVALID_ARGUMENT`, 400):
       * built from the conversation's history, which agy sends again with
       * every later request, so the conversation fails each turn after it.
       */
      invalid?: true;
      /** Google failed the request on its own side (core `providerFault`). */
      providerFault?: true;
      /** Google's own words, when the error said them. */
      said?: string;
      words: string;
    };

/** A turn the account's quota refused, with the reset its error `said` names; a short `retryDelay` alone (core `PROVIDER_PAUSE_MS`) names none. */
const quotaFault = (said: string, now: number): TurnFault => {
  const resetsAt = resetOf(said, now);
  const reset =
    resetsAt !== undefined &&
    (RESET_NAMED.test(said) || resetsAt - now > PROVIDER_PAUSE_MS);
  return {
    atLimit: true,
    ...(reset ? { resetsAt } : {}),
    words: agyWords.quota(resetsAt),
  };
};

/**
 * How the turn of session `sessionId` that began after step `after` ended
 * badly, if it did: agy's stop reason `refusal` or a `QUOTA_EXHAUSTED`
 * error is the account's limit; a 429 from Google's API too; any other
 * error step is said in its own words, a request Google refused as invalid
 * marked so. `told` is the error agy ended the turn on where it said one,
 * read when no step holds it. An error that is agy's own (its toolbox did
 * not build) is in the step alone: no hook runs for it. A turn that was cancelled did not fail,
 * whatever call to Google it was trying again.
 */
export const turnFault = (
  at: AgySteps,
  sessionId: string,
  after: number,
  stopReason: string,
  now: number,
  told?: string
): TurnFault | undefined => {
  if (stopReason === "cancelled") {
    return;
  }
  const step = errorAfter(at, sessionId, after);
  const text = step?.text ?? told;
  if (text === undefined && stopReason !== "refusal") {
    return;
  }
  return stopReason === "refusal"
    ? quotaFault(text ?? "", now)
    : errorFault(text ?? "", told ?? step?.error, now);
};

/** The error agy says as `said`, its details with it, as a fault: a spent quota, or in its own words; `line`, the error in one line where agy says one. */
export const errorFault = (
  said: string,
  line: string | undefined,
  now: number
): TurnFault => {
  if (QUOTA_EXHAUSTED.test(said)) {
    return quotaFault(said, now);
  }
  const api = API_ERROR.exec(said);
  const status = STATUS_ERROR.exec(said);
  const http = api?.[1] ?? status?.[2];
  const name = api?.[3] ?? status?.[1];
  const message = (
    api?.[2] ??
    status?.[3] ??
    line?.replace(ERROR_LEAD, "")
  )?.trim();
  if (http === "429" || name === "RESOURCE_EXHAUSTED") {
    return quotaFault(said, now);
  }
  return {
    words: message ? agyWords.apiError(message) : agyWords.unknownError,
    ...(message ? { said: message } : {}),
    ...(http === "400" || name === "INVALID_ARGUMENT"
      ? { invalid: true as const }
      : {}),
    ...(http && providerFault({ status: Number(http) })
      ? { providerFault: true as const }
      : {}),
  };
};
