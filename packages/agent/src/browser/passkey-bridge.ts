/**
 * A take-over's passkey bridge: the daemon's end of the agent browser's
 * WebAuthn proxy extension (browser/passkey-extension/background.js).
 *
 * The extension takes every WebAuthn ceremony from Chromium's dialog and
 * stands it in its `chrome.storage.session` as `passkey-request:<id>`. The
 * bridge reads that storage over the daemon's own DevTools connection, by
 * evaluating in the extension's service worker every {@link POLL_MS}. For
 * each it makes a hybrid QR of its own (cable-initiator.ts) and hands its
 * `FIDO:/` URI on for the hub to show; the person's phone scans it and
 * advertises, the advert is relayed back here ({@link PasskeyBridge.advert}),
 * and the bridge meets the phone on the caBLE tunnel, asks it what the page
 * asked (passkey-act.ts), and writes `passkey-response:<id>` with the
 * credential as `PublicKeyCredential.toJSON()` gives it. The extension answers
 * the page. A request a passkey on the person's own computer can answer as well
 * goes on with the QR, and the answer comes back at
 * {@link PasskeyBridge.answer}, held to the request: the first answer of the
 * two ends it.
 *
 * Only the page in front of the person may ask (passkey-asker.ts): any
 * other's request is refused as the browser refuses one. A ceremony stands
 * while the document that asked stands in front, and every way it is over
 * ends it at one place ({@link PasskeyBridge.#end}): an answer, the phone's
 * failure, the page's abort, its time run out, its document gone, another page in
 * front, a newer request of the page's, the person closing the card, the
 * take-over over.
 *
 * The bridge opens with its take-over, on a browser that has the extension
 * already (browsers.ts `readyPasskeys`). A ceremony asked before then stands
 * in the extension's storage: the worker, which Chromium stopped by then, is
 * started again and the ceremony taken up as any is. The bridge finds the
 * worker by the browser's own target events for service workers
 * (`Target.setDiscoverTargets`).
 */
import {
  PASSKEY_QR_TTL_MS,
  type PasskeyAnswer,
  type PasskeyQrFrame,
} from "@cawco/core/browser";
import { boundedRead } from "@cawco/core/effect/bounded";
import { passkeyHereWords } from "@cawco/core/words/browser";
import { Deferred, Effect } from "effect";
import { z } from "zod";
import { every, runPromise } from "../daemon-runtime";
import {
  type CableInitiatorResult,
  generateQr,
  isOwnAdvert,
  meetPhone,
} from "./cable-initiator";
import { CdpLink } from "./cdp-takeover";
import {
  type CeremonyEnd,
  type CeremonyError,
  type PasskeyAct,
  REFUSED,
} from "./passkey-act";
import { type Asker, askerIn } from "./passkey-asker";
import { creationOf } from "./passkey-creation";
import {
  NoPasskeys,
  PASSKEY_WORKER_URL,
  startPasskeyWorker,
} from "./passkey-extension";
import { signInOf } from "./passkey-sign-in";

/** How long the extension's worker has to run once started. */
const WORKER_MS = 10_000;

const REQUEST = "passkey-request:";
const RESPONSE = "passkey-response:";

/** How often the extension's storage is read for a ceremony. */
const POLL_MS = 1000;

/** What the extension stands for one ceremony (background.js `stand`). */
const StoodRequest = z.object({
  type: z.enum(["get", "create"]),
  at: z.number(),
  requestId: z.number(),
  requestDetailsJson: z.string(),
});

/** The storage, and the worker's clock, which its requests are dated by. */
const READ =
  "chrome.storage.session.get(null).then((stood) => ({ now: Date.now(), stood }))";

/** `Runtime.evaluate`'s answer to {@link READ}, or what the worker threw reading it. */
const StorageRead = z.object({
  result: z.object({
    value: z
      .object({ now: z.number(), stood: z.record(z.string(), z.unknown()) })
      .optional(),
  }),
  exceptionDetails: z.object({ text: z.string() }).optional(),
});

/** `Target.targetCreated` and `Target.targetInfoChanged`'s target. */
const TargetEvent = z.object({
  targetInfo: z.object({ targetId: z.string(), url: z.string() }),
});

/** `Target.targetDestroyed`'s target. */
const TargetGone = z.object({ targetId: z.string() });

/** Why a ceremony is refused that its page no longer stands behind. */
const GONE = "the page that asked is gone or no longer in front";

/**
 * Why a request the person's card stands for is over with nothing said of
 * it: its page went, or the `timeout` its site gave it ran out, which
 * nobody else says. That time is for the person to answer in, so it runs from
 * the card: a request an agent made waits for whoever takes over. Chromium's
 * own timer leaves a request whose time is up to its passkey dialog, to end
 * as the person puts that away (content authenticator_common_impl.cc
 * `OnTimeout`), and a request it hands its proxy has no dialog: a page with 3
 * minutes still waited after 13 (Chromium 160).
 */
const overBy = (
  asker: Asker,
  timeout: number | undefined
): Effect.Effect<string> => {
  const gone = Deferred.await(asker.gone).pipe(Effect.as(GONE));
  return timeout === undefined
    ? gone
    : Effect.raceFirst(
        gone,
        Effect.sleep(timeout).pipe(
          Effect.as("the time its site gave it ran out")
        )
      );
};

/** A request the bridge made a QR for, waiting for its phone's advert or meeting it. */
interface Ceremony {
  /** Aborts the tunnel as the ceremony ends. */
  abort: AbortController;
  /** The document that asked. */
  asker: Asker;
  /** The page it asked from. */
  front: string;
  /** Whether its phone's advert came and the tunnel is being met. */
  meeting: boolean;
  /** What it asks, and how each way answers it. */
  passkey: PasskeyAct;
  qr: CableInitiatorResult;
  /** ms epoch when the QR was made. */
  raisedAt: number;
  requestId: number;
}

/** A QR the bridge made, for the hub to show: with the page's request, where a passkey on the person's own computer can answer it too. */
type BridgeQr = Pick<
  PasskeyQrFrame,
  "creates" | "creation" | "fidoUri" | "raisedAt" | "request"
> & {
  /** The page's origin (`https://github.com`). */
  rpOrigin: string;
};

/** How a ceremony goes on once its QR is shown: its phone heard, then over, signed in or not. */
type BridgeStatus = "captured" | "ended";

/** What a bridge tells of, and what it asks, of its take-over. */
export interface BridgeEnds {
  /** The page in front of the person, by its target id; undefined while that is not known. */
  front: () => string | undefined;
  onFail: (error: unknown) => void;
  onQr: (qr: BridgeQr) => void;
  onStatus: (status: BridgeStatus) => void;
}

/** A code whose phone is told what `passkey` asks of it. */
const qrFor = ({ creates }: PasskeyAct): CableInitiatorResult =>
  generateQr(creates ? "mc" : "ga");

/** What a stood request asks, or what its page hears at once. */
const readAsk = ({
  requestDetailsJson,
  type,
}: z.infer<typeof StoodRequest>): PasskeyAct | { error: CeremonyError } => {
  try {
    const details: unknown = JSON.parse(requestDetailsJson);
    return type === "create" ? creationOf(details) : signInOf(details);
  } catch (error) {
    return {
      error: {
        name: "NotSupportedError",
        message: `CawCo's passkey relay could not read the request: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }
};

/**
 * One take-over's bridge: its own DevTools connection to the browser,
 * reading the extension's storage while it is open, telling its
 * {@link BridgeEnds} of each QR it makes and how its ceremony goes.
 */
export class PasskeyBridge {
  readonly #link: CdpLink;
  /** Where the browser's DevTools answer. */
  readonly #devtools: string;
  readonly #ends: BridgeEnds;
  /** The storage's reads every {@link POLL_MS}: their stop. */
  #reads: (() => void) | undefined;
  /** The worker's target while it runs, as the browser's target events say. */
  #target: string | undefined;
  /** Settled when {@link #target} is found; made new when the worker stops. */
  #found = Deferred.makeUnsafe<void>();
  /** The service worker's session on {@link #link}; it goes when the worker stops. */
  #session: string | undefined;
  /** Requests already taken up, so one standing across reads is taken once. */
  readonly #taken = new Set<number>();
  /** Requests the page in front did not make when first read: refused if it did not at the next read either. */
  readonly #early = new Set<number>();
  #ceremony: Ceremony | undefined;
  #closed = false;

  private constructor(link: CdpLink, devtools: string, ends: BridgeEnds) {
    this.#link = link;
    this.#devtools = devtools;
    this.#ends = ends;
    link.onEvent = ({ method, params }) => {
      if (
        method === "Target.targetCreated" ||
        method === "Target.targetInfoChanged"
      ) {
        const event = TargetEvent.safeParse(params);
        if (event.success && event.data.targetInfo.url === PASSKEY_WORKER_URL) {
          this.#target = event.data.targetInfo.targetId;
          Deferred.doneUnsafe(this.#found, Effect.void);
        }
      } else if (method === "Target.targetDestroyed") {
        const gone = TargetGone.safeParse(params);
        if (gone.success && gone.data.targetId === this.#target) {
          this.#target = undefined;
          this.#session = undefined;
          this.#found = Deferred.makeUnsafe<void>();
        }
      } else if (
        method === "Target.detachedFromTarget" &&
        params?.sessionId === this.#session
      ) {
        this.#session = undefined;
      }
    };
    link.onClose = () => {
      this.close();
    };
  }

  /**
   * A bridge to the Chromium whose DevTools answer at `devtools`, its
   * extension's worker attached; {@link NoPasskeys} when that does not run.
   */
  static async open(
    devtools: string,
    ends: BridgeEnds
  ): Promise<PasskeyBridge> {
    const bridge = new PasskeyBridge(
      await CdpLink.open(devtools),
      devtools,
      ends
    );
    // What a bridge before this one (the last daemon's) showed is over.
    bridge.say();
    try {
      await bridge.#start();
    } catch (error) {
      bridge.close();
      throw error;
    }
    return bridge;
  }

  /** Whether it closed (the browser's DevTools connection did): a new one is opened. */
  get closed(): boolean {
    return this.#closed;
  }

  /**
   * A relayed phone advert: taken, and its tunnel met, when it is the
   * waiting ceremony's phone. True while a ceremony owns the browser, so the
   * advert goes nowhere else.
   */
  advert(serviceData: Buffer): boolean {
    const ceremony = this.#ceremony;
    if (!ceremony) {
      return false;
    }
    if (ceremony.meeting || !isOwnAdvert(ceremony.qr, serviceData)) {
      return true;
    }
    ceremony.meeting = true;
    this.#ends.onStatus("captured");
    console.info(
      `[passkey] the phone for ${ceremony.passkey.what} advertised: meeting it on the caBLE tunnel`
    );
    meetPhone(
      ceremony.qr,
      serviceData,
      ceremony.abort.signal,
      ceremony.passkey.byPhone
    ).then(
      (end) => this.#answer(ceremony, end, "the phone"),
      (error: unknown) =>
        this.#answer(
          ceremony,
          {
            error: {
              name: "NotAllowedError",
              message: error instanceof Error ? error.message : String(error),
            },
          },
          "the phone"
        )
    );
    return true;
  }

  /**
   * The person's own computer answered request `id`: its page hears it.
   * Refused in the person's words when that request is over, or the answer is
   * none to it, which ends nothing: the page goes on waiting.
   */
  async answer(id: string, answer: PasskeyAnswer): Promise<void> {
    const ceremony = this.#ceremony;
    const end =
      ceremony && ceremony.passkey.request?.ceremony === id
        ? ceremony.passkey.fromHere(answer)
        : { fault: "its request is over" };
    if (!ceremony || "fault" in end) {
      console.info(
        `[passkey] an answer from the person's computer was not taken: ${"fault" in end ? end.fault : ""}`
      );
      throw new Error(passkeyHereWords.failed.over);
    }
    await this.#answer(ceremony, end, "the person's computer");
  }

  /** Tells how it stands now: the QR its ceremony waits on, or that none does. */
  say(): void {
    const ceremony = this.#ceremony;
    if (!ceremony) {
      this.#ends.onStatus("ended");
      return;
    }
    const { passkey, qr, raisedAt } = ceremony;
    const { request } = passkey;
    this.#ends.onQr({
      ...(passkey.creates ? { creates: true } : {}),
      fidoUri: qr.fidoUri,
      raisedAt,
      rpOrigin: passkey.caller.origin,
      ...(request?.type === "create" && { creation: request }),
      ...(request?.type === "get" && { request }),
    });
    if (ceremony.meeting) {
      this.#ends.onStatus("captured");
    }
  }

  /** The page in front moved to another: a ceremony the one before asked for is refused. */
  frontMoved(): void {
    const front = this.#ends.front();
    if (this.#ceremony && front && front !== this.#ceremony.front) {
      this.#refuse(this.#ceremony);
    }
  }

  /** The person closed the card: the ceremony is refused, its phone's answer no longer taken. */
  refuse(): void {
    if (this.#ceremony) {
      this.#refuse(this.#ceremony, "the person closed its card");
    }
  }

  close(): void {
    this.#closed = true;
    this.#reads?.();
    if (this.#ceremony) {
      this.#end(this.#ceremony);
    }
    this.#link.close();
  }

  /** The one end of a ceremony: its tunnel aborted, its page let go, and the end told. False when it was over already, so nothing answers it twice. */
  #end(ceremony: Ceremony): boolean {
    if (this.#ceremony !== ceremony) {
      return false;
    }
    this.#ceremony = undefined;
    ceremony.abort.abort();
    ceremony.asker.letGo();
    this.#ends.onStatus("ended");
    return true;
  }

  /** A code goes stale while its request waits: a new one is shown in its place, unless a phone has read it. */
  #renewed(ceremony: Ceremony): Effect.Effect<never> {
    return Effect.sync(() => {
      if (this.#ceremony === ceremony && !ceremony.meeting) {
        ceremony.qr = qrFor(ceremony.passkey);
        ceremony.raisedAt = Date.now();
        this.say();
      }
    }).pipe(Effect.delay(PASSKEY_QR_TTL_MS), Effect.forever);
  }

  /** Ends a ceremony because `why`, its page told the person refused it; a page that is gone hears nothing, and Chromium lets its request go. */
  #refuse(ceremony: Ceremony, why = GONE): void {
    if (this.#end(ceremony)) {
      console.info(`[passkey] ${ceremony.passkey.what} was refused: ${why}`);
      this.#write(ceremony.requestId, { error: REFUSED }).catch(
        this.#ends.onFail
      );
    }
  }

  /**
   * The browser's service workers watched (`Target.setDiscoverTargets`
   * names each that runs now, and each that starts or stops after), the
   * extension's attached, and the storage read from then on.
   */
  async #start(): Promise<void> {
    await this.#link.call("Target.setDiscoverTargets", {
      discover: true,
      filter: [{ type: "service_worker" }],
    });
    await this.#worker();
    // The browser's DevTools connection closed meanwhile: nothing to read.
    if (!this.closed) {
      // Each read a poll's wait after the one before ended.
      this.#reads = every(
        "passkey extension reads",
        POLL_MS,
        Effect.promise(() =>
          this.#read().catch((error: unknown) => {
            // The worker stopped or went: attached again at the next read.
            this.#session = undefined;
            this.#ends.onFail(error);
            if (error instanceof NoPasskeys) {
              // Opened again at the take-over's next count, which says why it can't be.
              this.close();
            }
          })
        )
      );
    }
  }

  /**
   * The worker's session, attached when it is not yet: a worker that stopped
   * is started for it. {@link NoPasskeys} when it does not run within
   * {@link WORKER_MS}.
   */
  async #worker(): Promise<string> {
    if (this.#session) {
      return this.#session;
    }
    if (!this.#target) {
      await runPromise(startPasskeyWorker(this.#link));
      await runPromise(
        boundedRead(WORKER_MS, Deferred.await(this.#found)).pipe(
          Effect.catchTag("Unanswered", () =>
            Effect.fail(
              new NoPasskeys({
                fault: "failed",
                message: `the passkey extension's worker did not run within ${WORKER_MS / 1000} s of its start`,
              })
            )
          )
        )
      );
    }
    this.#session = await this.#link.attach(String(this.#target));
    return this.#session;
  }

  async #read(): Promise<void> {
    const session = await this.#worker();
    const read = StorageRead.parse(
      await this.#link.call(
        "Runtime.evaluate",
        {
          expression: READ,
          awaitPromise: true,
          returnByValue: true,
        },
        session
      )
    );
    if (read.exceptionDetails) {
      throw new Error(
        `The passkey bridge's storage could not be read: ${read.exceptionDetails.text}`
      );
    }
    const { now, stood: kept } = read.result.value ?? { now: 0, stood: {} };
    // The worker's clock as this process's.
    const clock = performance.now() - now;
    // The page's latest last: it is the one the page waits on.
    const stood = Object.entries(kept)
      .flatMap(([key, value]) => {
        const request = StoodRequest.safeParse(value);
        return key.startsWith(REQUEST) && request.success ? [request.data] : [];
      })
      .toSorted((a, b) => a.at - b.at);
    // The page let the waiting ceremony go: the extension removed its request.
    const waiting = this.#ceremony;
    if (
      waiting &&
      !stood.some(({ requestId }) => requestId === waiting.requestId)
    ) {
      this.#end(waiting);
    }
    for (const request of stood) {
      if (!this.#taken.has(request.requestId)) {
        this.#taken.add(request.requestId);
        await this.#take(request, clock + request.at);
      }
    }
  }

  /** Takes up a request made `at`, on this process's clock. */
  async #take(
    request: z.infer<typeof StoodRequest>,
    at: number
  ): Promise<void> {
    const { requestId } = request;
    const passkey = readAsk(request);
    if ("error" in passkey) {
      console.info(
        `[passkey] a request was refused at once: ${passkey.error.message}`
      );
      await this.#write(requestId, passkey);
      return;
    }
    const front = this.#ends.front();
    const asker =
      front &&
      (await runPromise(
        askerIn(this.#devtools, front, { ...passkey.caller, at }).pipe(
          // A page that closed as it was read made none that still stands.
          Effect.tapError((error) =>
            Effect.sync(() => this.#ends.onFail(error))
          ),
          Effect.orElseSucceed(() => undefined)
        )
      ));
    if (!(front && asker)) {
      // A page that asks just as it comes to the front, a sign-in's popup
      // above all, may be heard here before it is known to be there.
      if (this.#early.delete(requestId)) {
        console.info(
          `[passkey] a request of ${passkey.caller.origin} refused: the page in front did not make it`
        );
        await this.#write(requestId, { error: REFUSED });
      } else {
        this.#early.add(requestId);
        this.#taken.delete(requestId);
      }
      return;
    }
    if (this.closed) {
      asker.letGo();
      return;
    }
    if (this.#ceremony) {
      this.#refuse(this.#ceremony);
    }
    const ceremony: Ceremony = {
      abort: new AbortController(),
      asker,
      front,
      meeting: false,
      passkey,
      qr: qrFor(passkey),
      raisedAt: Date.now(),
      requestId,
    };
    this.#ceremony = ceremony;
    this.say();
    runPromise(
      overBy(asker, passkey.timeout).pipe(
        Effect.raceFirst(this.#renewed(ceremony))
      )
    ).then((why) => this.#refuse(ceremony, why), this.#ends.onFail);
    // The front may have moved while the page was read.
    this.frontMoved();
  }

  async #answer(
    ceremony: Ceremony,
    answer: CeremonyEnd,
    by: string
  ): Promise<void> {
    if (!this.#end(ceremony)) {
      return;
    }
    console.info(
      `[passkey] ${ceremony.passkey.what} ${"error" in answer ? `failed on ${by}: ${answer.error.message}` : `was answered by ${by}`}`
    );
    await this.#write(ceremony.requestId, answer).catch(this.#ends.onFail);
  }

  /** `passkey-response:<id>`, which the extension completes the ceremony with. */
  async #write(requestId: number, answer: CeremonyEnd): Promise<void> {
    const session = await this.#worker();
    const entry = JSON.stringify({ [`${RESPONSE}${requestId}`]: answer });
    await this.#link.call(
      "Runtime.evaluate",
      {
        expression: `chrome.storage.session.set(${entry})`,
        awaitPromise: true,
      },
      session
    );
  }
}
