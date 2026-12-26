import { nullBodyStatus } from "@cawco/core/null-body";
import { hubFailureWords } from "@cawco/core/words/hub-failure";
import { shellWords } from "@cawco/core/words/shell";
import { toolWords } from "@cawco/core/words/tools";
import { streamResponse } from "@elysia/eden/treaty2";
import { z } from "zod";
import { hubWire } from "./hub-wire.svelte";
import { newerBuild } from "./served-build.svelte";
/**
 * A read from the hub that says how it ended: the value, or the status the
 * hub answered and its own words. Loads use it so a failed read is carried to
 * whatever shows the data, or thrown where the page cannot stand without it —
 * never turned into an empty value that looks like a real answer.
 */

/**
 * A refused read: the status, and why, without its closing stop
 * ({@link hubFailure}). `code` is the hub's stable name for the cause (its
 * problem's `code`: every route's refusal carries one), for a caller that
 * tells causes apart; never shown as it is.
 */
export interface HubFailure {
  code?: string;
  detail: string;
  /** The harness a refused or waiting read names (the hub's `harness-refused`, `harness-updating`). */
  harness?: string;
  /** The machine a refused or waiting read names, as the problem's `machineId` member. */
  machine?: string;
  /** What a tool's own screen said, where the refusal quotes it (core words/tools `signinScreen`): the reason a sign-in gives in its own words. */
  quoted?: string;
  status: number;
}

export type HubRead<T> = { ok: true; value: T } | ({ ok: false } & HubFailure);

/**
 * The machine a transcript read's 503 names as not connected, and, when the
 * hub says it is on its way back (`X-Cawco-Machine-State: reconnecting`:
 * heard from moments ago), for how long more (ms): the hub's `Retry-After`,
 * the time left before it stops reading the machine so. Relative, as the
 * wire says it: whoever holds the answer makes it a deadline on its own
 * clock ({@link deadlineIn}), so no two clocks are ever compared. Null
 * otherwise. Any other answer names no machine.
 */
export function machineAway(response: Response): {
  away: string | null;
  reconnectingMs: number | null;
} {
  const away =
    response.status === 503 ? response.headers.get("x-cawco-machine") : null;
  const reconnecting =
    away !== null &&
    response.headers.get("x-cawco-machine-state") === "reconnecting";
  const seconds = Number(response.headers.get("retry-after"));
  return {
    away,
    reconnectingMs:
      reconnecting && Number.isFinite(seconds) && seconds > 0
        ? seconds * 1000
        : null,
  };
}

/** `ms` from now on this clock (epoch ms), or null with none: a relative wait made a deadline where it is held. */
export function deadlineIn(ms: number | null): number | null {
  return ms === null ? null : Date.now() + ms;
}

/**
 * A read refused because the machine it reads off is away: the hub's 503
 * naming it ({@link machineAway}; hub machine-reads.ts `nameAwayMachine`). Every reader of
 * a route that reads off a machine throws it, so the surface that asked says
 * so in place and asks again once the machine is back (machine-wait.svelte.ts
 * `MachineWait`), never as a refusal.
 */
export class MachineAwayError extends Error {
  readonly machineId: string;
  /** Until when (epoch ms, this clock) the hub reads the machine as on its way back; null when it is offline. */
  readonly reconnectingUntil: number | null;
  constructor(
    machineId: string,
    reconnectingUntil: number | null,
    words: string
  ) {
    super(words);
    this.name = "MachineAwayError";
    this.machineId = machineId;
    this.reconnectingUntil = reconnectingUntil;
  }
}

/**
 * A request the hub refused: the status and the body Eden read (`error`, as
 * the route types them), and its answer, for its headers. Only an answer
 * makes one ({@link refusedFrom}).
 */
export interface Refused<E extends HubError = HubError> {
  error: E;
  response: Response;
}

/**
 * A refusal as the {@link MachineAwayError} it is when the hub says its
 * machine is away; null otherwise, for the caller's own refusal.
 */
export function awayOf(refused: Refused): MachineAwayError | null {
  const { away, reconnectingMs } = machineAway(refused.response);
  return away
    ? new MachineAwayError(
        away,
        deadlineIn(reconnectingMs),
        failureSentence(hubFailure(refused))
      )
    : null;
}

/**
 * THE ONE READER of a refused response, everywhere the dashboard asks the
 * hub: what it said, its reason as the hub wrote it without its closing
 * stop, and never the body as it came. Every refusal of the hub is an RFC
 * 9457 problem (Elysia's `problem()`): its `detail`, else its `title`, and its
 * `code`. Anything else (a proxy's page in front of the hub, an empty body)
 * is the hub not answering: that, with its status ({@link noAnswer}).
 */
export function hubFailure(refused: Refused): HubFailure {
  const { status } = refused.response;
  const problem = problemOf(refused.error.value);
  const [said, quoted] = (problem?.detail ?? problem?.title ?? "").split(
    `${toolWords.signinScreen}\n`,
    2
  );
  return {
    status,
    detail:
      problem?.code === PARSE_PROBLEM
        ? hubFailureWords.unreadRequest
        : (sentenceOf(said) ?? noAnswer(status)),
    ...(quoted?.trim() ? { quoted: quoted.trim() } : {}),
    ...(problem?.code ? { code: problem.code } : {}),
    ...(problem?.machineId ? { machine: problem.machineId } : {}),
    ...(problem?.harness ? { harness: problem.harness } : {}),
  };
}

/**
 * {@link hubFailure} as the error its caller throws, its sentence closed:
 * what every refused write and read rejects with. `then` is what the
 * caller says came of it ("so the project was not saved. Try again."),
 * said after the hub not answering; the hub's own words already say it.
 */
export function hubRefusal(refused: Refused, then?: string): Error {
  const failure = hubFailure(refused);
  const { detail, status } = failure;
  return new Error(
    then && detail === noAnswer(status)
      ? `${detail}, ${then}`
      : failureSentence(failure)
  );
}

/** What the hub said went wrong, in one clause without its stop, its status after it ({@link refusalClause}). */
export function hubSaid(refused: Refused): string {
  return refusalClause(hubFailure(refused));
}

/**
 * An answer as Eden's client hands one back (hub.ts): answered, its `data`;
 * refused, its `error` and the answer itself ({@link Refused}).
 */
export type HubAnswer<T, E extends HubError = HubError> =
  | Answered<T>
  | {
      data: null;
      error: E;
      /** None when the request got no answer (treaty2: `response: void 0`, `error` its 503 with what `fetch` rejected with). */
      response: Response | undefined;
      status: number;
    };

/** Eden's answer when the route answered, its body as Eden read it. */
interface Answered<T> {
  data: T;
  error: null;
  response: Response;
  status: number;
}

/** A refusal's status and the body Eden read, as Eden types them for its route. */
interface HubError {
  status: unknown;
  value: unknown;
}

/** What a refused request throws: the hub's refusal in its own words, or the caller's. */
type Refusal<E extends HubError = HubError> = (refused: Refused<E>) => Error;

/**
 * How a request to the hub ended, for a caller that reads a refusal of its
 * own (a conflict's latest version, a gone project, a message in place):
 * answered, its body ({@link bodyOf}); refused, the {@link Refused} its
 * status narrows. A request that got no answer rejects with what `fetch`
 * threw. Every other caller reads through {@link hubData} or
 * {@link hubDone}; no caller holds Eden's answer itself (lint
 * house/eden-answers-read).
 */
export type HubAsked<T, E extends HubError = HubError> =
  { ok: true; value: T } | { ok: false; refused: Refused<E> };

/** Whether Eden's answer is the route's (no refusal beside it). */
const answered = <T, E extends HubError>(
  answer: HubAnswer<T, E>
): answer is Answered<T> => answer.error === null;

/** Holds a call whose route answers a file out of the data readers: {@link hubFileRead} reads it. */
type NotAFile<T> = T extends Blob ? never : unknown;

/** An answer that came with 2xx and holds nothing this page can take: why, and the status a load says it at. */
class Unreadable extends Error {
  readonly status: number;
  constructor(status: number, words: string) {
    super(words);
    this.name = "Unreadable";
    this.status = status;
  }
}

/** An answer whose body is not what the hub sends, as the hub not answering ({@link noAnswer}). */
const notTheHubs = (answer: { status: number }): Unreadable =>
  new Unreadable(answer.status, `${noAnswer(answer.status)}.`);

/** The status of data this page is too old to read (RFC 9110, "426 Upgrade Required"). */
const UPGRADE_REQUIRED = 426;

/** `call` as it ended ({@link HubAsked}), an answer's body read by `body`. */
async function endOf<T, E extends HubError>(
  call: Promise<HubAnswer<T, E>>,
  body: (answer: Answered<T>) => T
): Promise<HubAsked<T, E>> {
  const answer = await call;
  return answered(answer)
    ? { ok: true, value: body(answer) }
    : { ok: false, refused: refusedFrom(answer) };
}

/** A call for data as it ended ({@link HubAsked}). */
export const hubAsk = <T, E extends HubError>(
  call: Promise<HubAnswer<T, E>> & NotAFile<T>
): Promise<HubAsked<T, E>> => {
  const asked: Promise<HubAnswer<T, E>> = call;
  return endOf(asked, bodyOf);
};

/** A call for a file as it ended ({@link HubAsked}): its bytes ({@link fileIn}). */
export const hubFileAsk = <E extends HubError>(
  call: Promise<HubAnswer<Blob, E>>
): Promise<HubAsked<Blob, E>> => endOf(call, fileIn);

/**
 * A setting's save, as its control says it: the hub's answer, or why it
 * didn't hold in the setting's own words, `refused` around the hub's
 * refusal and `unsent` around why the request never reached it. Takes the
 * save as {@link hubAsk} reads it.
 */
export async function savedSetting<T, E extends HubError>(
  asked: Promise<HubAsked<T, E>>,
  words: {
    refused: (said: string) => string;
    unsent: (why: string) => string;
  }
): Promise<{ ok: true; value: T } | { fault: string; ok: false }> {
  try {
    const answer = await asked;
    return answer.ok
      ? answer
      : { ok: false, fault: words.refused(hubSaid(answer.refused)) };
  } catch (error) {
    return { ok: false, fault: words.unsent(failureWords(error)) };
  }
}

/**
 * Eden's refusal as a {@link Refused}. With no answer beside it the request
 * got none: what `fetch` rejected with (a `TypeError` with the browser's
 * words, an abort's `AbortError`) is thrown, as it rejected before Eden.
 */
function refusedFrom<E extends HubError>(answer: {
  error: E;
  response: Response | undefined;
}): Refused<E> {
  if (!answer.response) {
    throw answer.error.value;
  }
  return { error: answer.error, response: answer.response };
}

/**
 * `response` if the hub gave it, else the word that the hub did not answer
 * ({@link unreachedAnswer}): an answer without the hub's wire on it, once the
 * page knows its hub says it ({@link hubWire}), is another server's (an access
 * proxy's sign-in page, a captive network's), whatever its status says.
 */
export const fromHub = (response: Response): Response =>
  hubWire.gave(response)
    ? response
    : new Response(null, {
        status: 502,
        headers: { [HUB_UNREACHABLE_HEADER]: "1" },
      });

/** The content types Eden reads a body as JSON by (treaty2's parse by `Content-Type`). */
const JSON_TYPE = /^application\/(?:problem\+)?json(?:;|$)/u;

/**
 * `response` as Eden may read it. Eden parses a body that says it is JSON
 * before it looks at the status, and one that doesn't parse rejects the
 * whole call with the parser's `SyntaxError`: the status is lost, and a
 * refused write would read as no refusal. Such a body comes on as the text
 * it is, its status kept, so it is read as every body that is no JSON is:
 * the hub not answering, at its own status ({@link bodyOf},
 * {@link hubFailure}). A null-body status (a 204) carries no body, so a JSON
 * type on it comes off: the response is rebuilt with none, as the Response
 * constructor refuses a body there, even an empty one.
 */
export async function readable(response: Response): Promise<Response> {
  if (!JSON_TYPE.test(response.headers.get("content-type") ?? "")) {
    return response;
  }
  if (nullBodyStatus(response.status)) {
    const headers = new Headers(response.headers);
    headers.delete("content-type");
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  const text = await response.clone().text();
  try {
    JSON.parse(text);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set("content-type", "text/plain;charset=utf-8");
    // Eden reads chunked text with no length as a stream.
    headers.delete("transfer-encoding");
    return new Response(text, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

/**
 * A response the dashboard fetched itself (a send Eden can't make,
 * `@cawco/hub/client` `hubPath`) as Eden's client would hand it back ({@link HubAnswer}),
 * so the readers read it by the same rule: made readable ({@link
 * readable}), its body read as treaty2 reads one ({@link bodyIn}), and a
 * status outside 2xx a refusal (treaty2: `status >= 300 || status < 200`).
 */
export async function answerOf(fetched: Response): Promise<HubAnswer<unknown>> {
  const response = await readable(fetched);
  const body = await bodyIn(response);
  const { status } = response;
  return status >= 300 || status < 200
    ? { data: null, error: { status, value: body }, response, status }
    : { data: body, error: null, response, status };
}

/**
 * A refused response the dashboard fetched itself (a file, a page's own
 * route, a read timed apart from its body) as the {@link Refused} Eden's
 * client would make of it: made readable ({@link readable}), its body read
 * as treaty2 reads one ({@link bodyIn}), for a refusal reader.
 */
export async function refusedOf(fetched: Response): Promise<Refused> {
  const response = await readable(fetched);
  return {
    error: { status: response.status, value: await bodyIn(response) },
    response,
  };
}

/**
 * {@link answerOf} for a file at an address known to serve one: answered, its
 * bytes, whatever type the server names them by.
 */
export async function fileAnswerOf(
  fetched: Response
): Promise<HubAnswer<Blob>> {
  const { status } = fetched;
  if (fetched.ok) {
    return {
      data: await fetched.blob(),
      error: null,
      response: fetched,
      status,
    };
  }
  const { error, response } = await refusedOf(fetched);
  return { data: null, error, response, status };
}

/** The content types a hub answer is read by as data, never as a file: JSON, a stream, a bare string, a form. */
const DATA_TYPES = new Set([
  "application/json",
  "application/problem+json",
  "text/event-stream",
  "text/plain",
  "multipart/form-data",
]);

/**
 * Whether a 2xx answer is a file: the hub's framework says it sent one
 * (`Accept-Ranges: bytes`, which Elysia's `handleFile` sets on every Blob or
 * file a route answers, a task's text output and a folder's JSON among
 * them), or it names a content type that is none of the data types
 * ({@link DATA_TYPES}). Eden reads such a body by its type (images and
 * video through `text()`, which corrupts them, an
 * `application/octet-stream` as an ArrayBuffer, text that looks like JSON as
 * a value, text as a string no reader takes), where the route's type says
 * Blob: so it is read as the Blob it is, bytes and type unchanged
 * ({@link fileOf}). A refusal is never a file: it is read as before,
 * whatever its type (a proxy's HTML page).
 */
function isFile(response: Response): boolean {
  if (response.status < 200 || response.status >= 300) {
    return false;
  }
  const type = response.headers.get("content-type")?.split(";")[0].trim();
  return (
    response.headers.get("accept-ranges") === "bytes" ||
    (type !== undefined && type !== "" && !DATA_TYPES.has(type))
  );
}

/**
 * Eden's `onResponse` (hub.ts): a file answer's Blob, which Eden then hands
 * back as `data`; undefined for any other answer, which Eden reads itself
 * (a value other than undefined supplies `data` and skips its own read).
 */
export async function fileOf(response: Response): Promise<Blob | undefined> {
  return isFile(response) ? await response.blob() : undefined;
}

/**
 * `response`'s body as Eden's client reads one, by its `Content-Type`
 * (@elysia/eden 2.0.0-rc.1, src/treaty2: `onResponse` first, here
 * {@link fileOf}, then the `switch` on `Content-Type`; dates left as
 * strings, `parseDate: false`).
 */
async function bodyIn(response: Response): Promise<unknown> {
  if (isFile(response)) {
    return await response.blob();
  }
  const type = response.headers.get("content-type")?.split(";")[0];
  if (type === "text/event-stream") {
    return streamResponse(response, { parseDate: false });
  }
  if (type === "application/json" || type === "application/problem+json") {
    return JSON.parse(await response.text());
  }
  if (type === "multipart/form-data") {
    return Object.fromEntries(await response.formData());
  }
  if (
    type?.startsWith("text/") &&
    response.headers.get("transfer-encoding") === "chunked" &&
    !response.headers.has("content-length")
  ) {
    return streamResponse(response, { parseDate: false });
  }
  return textValue(await response.text());
}

/**
 * A text body as Eden reads one (src/utils/parse.ts
 * `parseStringifiedValue`, `parseDate: false`): empty as it is, a number,
 * `true` or `false`, an object or a list that parses (`isStringifiedObject`:
 * first and last character a pair of braces or brackets), else the text.
 */
function textValue(text: string): unknown {
  if (!text) {
    return text;
  }
  if (text.trim().length !== 0 && !Number.isNaN(Number(text))) {
    return Number(text);
  }
  if (text === "true" || text === "false") {
    return text === "true";
  }
  const first = text.at(0);
  const last = text.at(-1);
  if ((first === "{" && last === "}") || (first === "[" && last === "]")) {
    try {
      return JSON.parse(text);
    } catch (error) {
      // Not JSON after all: the text, as Eden keeps it.
      if (!(error instanceof SyntaxError)) {
        throw error;
      }
    }
  }
  return text;
}

/** The status of an answer with no body. */
const NO_CONTENT = 204;

/** Whether `error` is data this page is too old to read ({@link bodyOf}): only its update reads it. */
export const pageOutOfDate = (error: unknown): boolean =>
  error instanceof Unreadable && error.status === UPGRADE_REQUIRED;

/**
 * An answered body as Eden read it, for a caller that asked for data: a file
 * ({@link fileOf}) is no answer to it, whatever answered 200 (an access
 * proxy's sign-in page, a captive network's, a server standing in for the
 * dashboard's: any HTML page comes as a Blob), and neither is a body that is
 * no JSON at all (an empty answer, one that says it is JSON and doesn't
 * parse: hub.ts `readable`), which Eden hands back as its text. Each is the
 * hub not answering, at its own status ({@link noAnswer}). Elysia sends a
 * route's bare `true` or number as text, and Eden reads those. A 204 says it
 * has no body, and is answered as Eden reads it. Data of a hub on a newer wire
 * than this page's, once its update is there to press ({@link hubWire}
 * `outOfDate`), is not read at all: the page is out of date. A file is the same in
 * every version, and an act's status is its whole answer: neither comes here.
 */
function bodyOf<T>(answer: Answered<T>): T {
  if (hubWire.outOfDate(answer.response)) {
    throw new Unreadable(UPGRADE_REQUIRED, shellWords.staleRefused);
  }
  const kind = answer.response.headers.get("content-type") ?? "";
  if (
    answer.data instanceof Blob ||
    (typeof answer.data === "string" &&
      answer.status !== NO_CONTENT &&
      !JSON_TYPE.test(kind))
  ) {
    throw notTheHubs(answer);
  }
  return answer.data;
}

/** An answered file's bytes ({@link fileOf}), for a caller that asked for a file: a body that is none is the hub not answering ({@link noAnswer}). */
function fileIn(answer: Answered<Blob>): Blob {
  const body: unknown = answer.data;
  if (!(body instanceof Blob)) {
    throw notTheHubs(answer);
  }
  return body;
}

/**
 * THE ONE READER of what the hub answers, everywhere the dashboard asks it
 * through Eden (hub.ts): refused, `refusal`'s error is thrown, the hub's
 * refusal in its own words ({@link hubRefusal}) unless the caller words it
 * ({@link couldNotOrAway}, {@link refusedOrUnreached}, its own `then`);
 * answered, its body ({@link bodyOf}).
 */
export async function hubData<T, E extends HubError>(
  call: Promise<HubAnswer<T, E>> & NotAFile<T>,
  refusal: Refusal<E> = hubRefusal
): Promise<T> {
  const asked = await hubAsk<T, E>(call);
  if (!asked.ok) {
    throw refusal(asked.refused);
  }
  return asked.value;
}

/**
 * A file the hub serves (hub-file.ts `ServedFile`'s `ask`), read whole: its
 * bytes and the hub's own word on them, a header of its answer by `name`
 * (a workbook's `x-cawco-workbook-values`); refused, worded as
 * {@link hubData}'s.
 */
export async function hubFileRead<E extends HubError>(
  call: Promise<HubAnswer<Blob, E>>,
  refusal: Refusal<E> = hubRefusal
): Promise<{ blob: Blob; header: (name: string) => string | null }> {
  const answer = await call;
  if (!answered(answer)) {
    throw refusal(refusedFrom(answer));
  }
  const { headers } = answer.response;
  return { blob: fileIn(answer), header: (name) => headers.get(name) };
}

/**
 * An act on the hub as it ended ({@link HubAsked}), its value the status it
 * was done at (204 done, 202 taken and not done yet): a status is all an act
 * answers, so it holds on a page too old to read the hub's data
 * ({@link bodyOf}), and its body is never asked to be JSON.
 */
export async function hubAct(
  call: Promise<HubAnswer<unknown>>
): Promise<HubAsked<number>> {
  const answer = await call;
  return answered(answer)
    ? { ok: true, value: answer.status }
    : { ok: false, refused: refusedFrom(answer) };
}

/** {@link hubAct}'s status; refused, `refusal`'s error is thrown, worded as {@link hubData}'s. */
export async function hubStatus(
  call: Promise<HubAnswer<unknown>>,
  refusal: Refusal = hubRefusal
): Promise<number> {
  const act = await hubAct(call);
  if (!act.ok) {
    throw refusal(act.refused);
  }
  return act.value;
}

/** A hub write whose answer is not read: done, or thrown as {@link hubStatus} throws it. */
export async function hubDone(
  call: Promise<HubAnswer<unknown>>,
  refusal: Refusal = hubRefusal
): Promise<void> {
  await hubStatus(call, refusal);
}

/**
 * A request whose answer is neither read nor said (a beat, an ack): it
 * rejects only when it got no answer at all, with what `fetch` threw.
 */
export async function hubReached(
  call: Promise<HubAnswer<unknown>>
): Promise<void> {
  const answer = await call;
  if (!answered(answer)) {
    // A refusal is as good as an answer here: only none at all throws.
    refusedFrom(answer);
  }
}

/**
 * A load's read of the hub, as it shows one: refused, why ({@link
 * hubFailure}); answered, its body ({@link bodyOf}), or why it can't be read
 * ({@link Unreadable}).
 */
export async function hubRead<T>(
  call: Promise<HubAnswer<T>> & NotAFile<T>
): Promise<HubRead<T>> {
  try {
    const asked = await hubAsk<T, HubError>(call);
    return asked.ok ? asked : { ok: false, ...hubFailure(asked.refused) };
  } catch (error) {
    if (!(error instanceof Unreadable)) {
      throw error;
    }
    const { message, status } = error;
    return { ok: false, detail: message.replace(FINAL_STOP, ""), status };
  }
}

/**
 * A Configure read's or write's refusal: "Couldn't `attempt`. The hub's
 * words." ({@link couldNot}), or the {@link MachineAwayError} when the hub
 * says the machine it asked is away ({@link awayOf}).
 */
export const couldNotOrAway =
  (attempt: string) =>
  (refused: Refused): Error =>
    awayOf(refused) ?? couldNot(attempt, refused);

/**
 * A refusal where a hub away or restarting throws its one wording: a
 * request the dashboard's proxy never got to the hub is the
 * {@link HubUnreachable} it is; any other, the hub's sentence, thrown as it
 * is (it already says what to do).
 */
export function refusedOrUnreached(refused: Refused): Error {
  return unreachedAnswer(refused.response)
    ? new HubUnreachable(HUB_UNREACHABLE)
    : hubRefusal(refused);
}

/**
 * A refused Configure write as the error it throws: "Couldn't `attempt`."
 * and then the hub's words in the error formula, its status after them
 * ({@link failureSentence}): "Couldn't start sign-in to ElevenLabs. This
 * server refused client registration (400)."
 */
export function couldNot(attempt: string, refused: Refused): Error {
  return new Error(
    `Couldn't ${attempt}. ${failureSentence(hubFailure(refused))}`
  );
}

/**
 * A refused read as a clause without its stop: the hub's words with their
 * status after them for support (DESIGN.md, Voice, Error formula), or that it
 * didn't answer, which already names it. Every refusal the dashboard shows
 * says the hub's words so, through this or {@link failureSentence}.
 */
export const refusalClause = ({ detail, status }: HubFailure): string =>
  detail === noAnswer(status) ? detail : `${detail} (${status})`;

/** {@link refusalClause} as a sentence with its stop, then the screen it quotes, as lines (signin-screen.ts `quotedScreen` reads them apart). */
export const failureSentence = (failure: HubFailure): string =>
  `${refusalClause(failure)}.${failure.quoted ? ` ${toolWords.signinScreen}\n${failure.quoted}` : ""}`;

/**
 * The problem code the hub's framework writes when a request's body does not
 * parse as the type it came with (Elysia's `ParseError`, code `parse`, thrown
 * before any route of the hub runs). Its detail is the parser's exception
 * ("Unexpected end of JSON input"), and in production there is none, so it is
 * never a reason a person reads; core `hubFailureWords.unreadRequest` stands
 * for it. No route of the hub writes this code.
 */
const PARSE_PROBLEM = "parse";

/** That the hub didn't answer, naming the failed status that came instead, without a closing stop. */
const { noAnswer } = hubFailureWords;

/** A problem's fields that are strings, from a body Eden read as an object; null for any other body. */
function problemOf(value: unknown): {
  code?: string;
  detail?: string;
  harness?: string;
  machineId?: string;
  title?: string;
} | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const body = z.record(z.string(), z.unknown()).catch({}).parse(value);
  const field = (key: string) => {
    const one = body[key];
    return typeof one === "string" && one !== "" ? one : undefined;
  };
  return {
    code: field("code"),
    detail: field("detail"),
    harness: field("harness"),
    machineId: field("machineId"),
    title: field("title"),
  };
}

/** A sentence's closing stop, dropped so the hub's words sit inside ours. */
const FINAL_STOP = /\.$/u;

/** Markup or a JSON dump, not prose: a reason never starts so. */
const NOT_PROSE = /^[<{[]/u;

/**
 * A thrown error's label ("Error:", "TypeError:"): the runtime's name for the
 * throw, not a word of the reason (DESIGN.md, Voice, "Error formula": a technical code
 * is never the what-happened).
 */
const ERROR_LABEL = /^[A-Za-z]*(?:[Ee]rror|[Ee]xception):\s*/u;

/**
 * The hub's words as a reason a person reads, without its closing stop:
 * their first line whole, a thrown error's label taken off, when it is
 * prose; null for anything else (markup, a dump, a page, nothing). A stack
 * keeps only its first line, and a page or a dump starts with markup
 * (`NOT_PROSE`) or comes as HTML, which is never read: so no length makes
 * prose "not an answer", and a long refusal (placement's, naming every
 * account it weighed) is shown whole. Whole, not cut to its first sentence
 * either: core's refusals say what happened and then what to do ("That's
 * only part of the code. Copy all of it from the sign-in page, then paste it
 * again."), and the second sentence is the person's way on.
 */
function sentenceOf(said: string | undefined): string | null {
  const line = (said ?? "").split("\n", 1)[0].trim().replace(ERROR_LABEL, "");
  const sentence = line.replace(FINAL_STOP, "");
  return sentence.length > 0 && !NOT_PROSE.test(sentence)
    ? `${sentence[0].toUpperCase()}${sentence.slice(1)}`
    : null;
}

/**
 * The browsers' words for a request that got no answer at all: `fetch`
 * rejects with a TypeError saying one of them (Chromium "Failed to fetch",
 * Firefox "NetworkError when attempting to fetch resource.", Safari "Load
 * failed" or "The network connection was lost.").
 */
const NO_ANSWER =
  /^(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|The network connection was lost\.?)$/u;

/**
 * The header the dashboard's `/api` proxy sets on its own 502 when the hub
 * did not answer it (`routes/api/[...path]`): the request reached the
 * dashboard and stopped there, never the hub's refusal.
 */
export const HUB_UNREACHABLE_HEADER = "x-cawco-hub-unreachable";

/** A request the dashboard could not get to the hub, or got no answer for. */
export class HubUnreachable extends Error {}

/** Whether `response` is the dashboard's own word that the hub did not answer it. */
export function unreachedAnswer(response: Response): boolean {
  return (
    response.status === 502 &&
    response.headers.get(HUB_UNREACHABLE_HEADER) === "1"
  );
}

/**
 * A new project's prompt that got no answer, in the error formula: what,
 * why, what is kept, the way back. It may have reached the hub: it goes
 * again under the id it went as (id.ts `idForWords`), which the hub takes
 * as the same ask.
 */
export const PROMPT_UNREACHED = hubFailureWords.promptUnreached;

/** Whether `error` is a request that never reached the hub, or never heard back from it. */
export function unreachable(error: unknown): boolean {
  return (
    error instanceof HubUnreachable ||
    (error instanceof TypeError && NO_ANSWER.test(error.message))
  );
}

/**
 * A request that got no answer, as a person reads it (DESIGN.md, Voice, "Error
 * formula"): what happened, why, and the way back. The browser's own words
 * ("Failed to fetch") are never the what-happened.
 */
export const HUB_UNREACHABLE = hubFailureWords.unreachable;

/**
 * Whether `error` is what using an answer in another version's shape throws
 * (a field that isn't there, a schema that refuses it), while the hub runs
 * another version than this page ({@link hubWire} `differs`).
 */
export const misread = (error: unknown): boolean =>
  hubWire.differs() &&
  (error instanceof TypeError || error instanceof z.ZodError) &&
  !unreachable(error);

/**
 * What a browser says of a part of the page that didn't load as it was first
 * wanted: a chunk an `import()` asked for (Chromium, Firefox, Safari), or its
 * stylesheet (Vite's preload).
 */
const NOT_LOADED =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/u;

/**
 * Why something failed, in the one wording every surface shows: a request
 * that never reached the hub says so ({@link HUB_UNREACHABLE}); a part of the
 * page that didn't load, once the dashboard serves another build, that the
 * page is out of date: its build's files are kept for the one update after
 * it (serve.ts `earlier`); an answer
 * this page can't use because the hub runs another version says that
 * ({@link misread}), wherever its shape was met; anything else
 * is the thrower's own words, the hub's refusals already in the formula.
 */
export function failureWords(error: unknown): string {
  if (unreachable(error)) {
    return HUB_UNREACHABLE;
  }
  if (newerBuild() !== null && NOT_LOADED.test(String(error))) {
    return shellWords.staleRefused;
  }
  if (misread(error)) {
    return hubFailureWords.otherVersion;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether `said`, why something failed as a surface words it, is that this
 * page is too old for the hub, whose answer or act it was ({@link bodyOf},
 * {@link misread}; hub/socket.svelte.ts `sendToHub`), or for the files it
 * loads late ({@link NOT_LOADED}, in the browser's words where the newer
 * build was heard of after them), and its update is there to press: the same
 * again fails the same.
 */
export const updateMends = (said: string): boolean =>
  newerBuild() !== null &&
  (NOT_LOADED.test(said) ||
    [shellWords.staleRefused, hubFailureWords.otherVersion].some((words) =>
      said.includes(words.replace(FINAL_STOP, ""))
    ));

/** {@link failureWords} without its closing stop, for a sentence of the caller's that carries it. */
export function failureClause(error: unknown): string {
  return failureWords(error).replace(FINAL_STOP, "");
}
