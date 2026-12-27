/**
 * A take-over's passkey bridge: the daemon's end of the agent browser's
 * WebAuthn proxy extension (browser/passkey-extension/background.js).
 *
 * The extension takes every WebAuthn ceremony from Chromium's dialog and
 * stands it in its `chrome.storage.session` as `passkey-request:<id>`. The
 * bridge reads that storage over the daemon's own DevTools connection, by
 * evaluating in the extension's service worker every {@link POLL_MS}. For a
 * `get`, it makes a hybrid QR of its own (cable-initiator.ts) and hands its
 * `FIDO:/` URI on for the hub to show; the person's phone scans it and
 * advertises, the advert is relayed back here ({@link PasskeyBridge.advert}),
 * and the bridge meets the phone on the caBLE tunnel, gets the assertion, and
 * writes `passkey-response:<id>` with the credential as
 * `PublicKeyCredential.toJSON()` gives it. The extension answers the page.
 * A request a passkey on the person's own computer can answer as well goes
 * on with the QR, and the answer comes back at {@link PasskeyBridge.answer},
 * held to the request (passkey-answer.ts): the first answer of the two ends it.
 *
 * Only the page in front of the person may ask (passkey-asker.ts): any
 * other's request is refused as the browser refuses one. A ceremony stands
 * while the document that asked stands in front, and every way it is over
 * ends it at one place ({@link PasskeyBridge.#end}): an answer, the phone's
 * failure, the page's abort, its time run out, its document gone, another page in
 * front, a newer request of the page's, the person closing the card, the
 * take-over over.
 *
 * The bridge opens with its take-over, before any ceremony: no ceremony is
 * seen until the extension runs. It loads the extension over DevTools
 * (`Extensions.loadUnpacked`) unless its worker already runs, and finds the
 * worker by the browser's own target events for service workers
 * (`Target.setDiscoverTargets`), attaching to it as it starts.
 */
import { createHash, randomUUID } from "node:crypto";
import type { PasskeyAnswer, PasskeyRequest } from "@cawco/core/browser";
import { boundedRead } from "@cawco/core/effect/bounded";
import { passkeyHereWords } from "@cawco/core/words/browser";
import { Deferred, Effect } from "effect";
import { z } from "zod";
import { every, runPromise } from "../daemon-runtime";
import {
  type CableAssertionResponse,
  type CableInitiatorOptions,
  type CableInitiatorResult,
  completeCeremony,
  generateQr,
  isOwnAdvert,
} from "./cable-initiator";
import { CdpLink } from "./cdp-takeover";
import { answerFault } from "./passkey-answer";
import { type Asker, askerIn } from "./passkey-asker";

/** The extension's id, which its manifest's key gives it (chromium.conf). */
const EXTENSION_ID = "ggmghgopcefkanlpdhbbjogokighkbgc";

/** Where the image puts the extension (Dockerfile). */
const EXTENSION_PATH = "/opt/cawco/passkey-extension";

/** The extension's service worker. */
const WORKER_URL = `chrome-extension://${EXTENSION_ID}/background.js`;

/** How long the bridge waits for the worker to run once the extension is loaded. */
const WORKER_MS = 10_000;

/** How long `Extensions.loadUnpacked` has to read the extension and install it. */
const LOAD_MS = 10_000;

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

/**
 * A `get`'s options as Chromium hands them to the proxy (components/webauthn/
 * json/value_conversions.cc `ToValue`): binary fields base64url, and the
 * calling page's origin in `remoteDesktopClientOverride`, which Chromium adds
 * to every proxied request (content authenticator_common_impl.cc).
 */
const RequestDetails = z.object({
  challenge: z.string(),
  rpId: z.string().optional(),
  allowCredentials: z
    .array(z.object({ type: z.string(), id: z.string() }))
    .optional(),
  timeout: z.number().optional(),
  userVerification: z.enum(["required", "preferred", "discouraged"]).optional(),
  extensions: z.object({
    remoteDesktopClientOverride: z.object({
      origin: z.string(),
      sameOriginWithAncestors: z.boolean(),
    }),
  }),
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

/** `Extensions.loadUnpacked`'s answer. */
const Loaded = z.object({ id: z.string() });

/** A DOMException the extension hands the page in place of a credential. */
interface CeremonyError {
  message: string;
  name: "NotAllowedError" | "NotSupportedError";
}

/** A request turned away, in the browser's own words for one the person refused, which say nothing of why (WebAuthn §14.5.1). */
const REFUSED: CeremonyError = {
  name: "NotAllowedError",
  message: "The operation either timed out or was not allowed.",
};

/** Why a ceremony is refused that its page no longer stands behind. */
const GONE = "the page that asked is gone or no longer in front";

/**
 * Why a request made `at` (this process's clock) is over with nothing said
 * of it: its page went, or the `timeout` its site gave it ran out, which
 * nobody else says. Chromium's own timer leaves a request whose time is up
 * to its passkey dialog, to end as the person puts that away
 * (content authenticator_common_impl.cc `OnTimeout`), and a request it hands
 * its proxy has no dialog: a page with 3 minutes still waited after 13
 * (Chromium 160).
 */
const overBy = (
  asker: Asker,
  timeout: number | undefined,
  at: number
): Effect.Effect<string> => {
  const gone = Deferred.await(asker.gone).pipe(Effect.as(GONE));
  return timeout === undefined
    ? gone
    : Effect.raceFirst(
        gone,
        Effect.sleep(Math.max(0, at + timeout - performance.now())).pipe(
          Effect.as("the time its site gave it ran out")
        )
      );
};

/** A `get` the bridge made a QR for, waiting for its phone's advert or meeting it. */
interface Ceremony {
  /** Aborts the tunnel as the ceremony ends. */
  abort: AbortController;
  /** The document that asked. */
  asker: Asker;
  clientDataJson: Buffer;
  /** The page it asked from. */
  front: string;
  /** Whether its phone's advert came and the tunnel is being met. */
  meeting: boolean;
  options: CableInitiatorOptions;
  qr: CableInitiatorResult;
  /** ms epoch when the QR was made. */
  raisedAt: number;
  /** The page's request, where a passkey on the person's own computer can answer it too ({@link requestOf}). */
  request: ReturnType<typeof requestOf>;
  requestId: number;
  rpOrigin: string;
}

/** A QR the bridge made, for the hub to show. */
interface BridgeQr {
  fidoUri: string;
  /** ms epoch when it was made. */
  raisedAt: number;
  /** The page's request, where a passkey on the person's own computer can answer it too. */
  request?: PasskeyRequest;
  /** The page's origin (`https://github.com`). */
  rpOrigin: string;
}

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

const base64url = (data: Buffer): string => data.toString("base64url");

/** The credential as `PublicKeyCredential.toJSON()` gives it, the shape the proxy reads back (value_conversions.cc `GetAssertionResponseFromValue`). */
const credentialJson = (
  assertion: CableAssertionResponse,
  clientDataJson: Buffer
): string =>
  JSON.stringify({
    type: "public-key",
    id: base64url(assertion.credentialId),
    rawId: base64url(assertion.credentialId),
    authenticatorAttachment: "cross-platform",
    response: {
      clientDataJSON: base64url(clientDataJson),
      authenticatorData: base64url(assertion.authenticatorData),
      signature: base64url(assertion.signature),
      ...(assertion.userHandle
        ? { userHandle: base64url(assertion.userHandle) }
        : {}),
    },
    clientExtensionResults: {},
  });

/**
 * A page's request as the person's own browser makes it again (core
 * `PasskeyRequest`, which says what it leaves out and why); undefined for one
 * from a frame of another site, or from a page not on https.
 */
const requestOf = (
  details: z.infer<typeof RequestDetails>
): (PasskeyRequest & { rpId: string }) | undefined => {
  const { origin, sameOriginWithAncestors } =
    details.extensions.remoteDesktopClientOverride;
  if (!(sameOriginWithAncestors && origin.startsWith("https://"))) {
    return;
  }
  const { allowCredentials, challenge, rpId, timeout, userVerification } =
    details;
  return {
    ceremony: randomUUID(),
    challenge,
    rpId: rpId ?? new URL(origin).hostname,
    ...(allowCredentials ? { allowCredentials } : {}),
    ...(timeout === undefined ? {} : { timeout }),
    ...(userVerification ? { userVerification } : {}),
  };
};

/** The browser's end of a `get` (`webauthn.get` clientDataJSON in Chromium's key order, content client_data_json.cc) and the phone's options. */
const ceremonyOf = (
  requestId: number,
  details: z.infer<typeof RequestDetails>,
  front: string,
  asker: Asker
): Ceremony => {
  const { origin, sameOriginWithAncestors } =
    details.extensions.remoteDesktopClientOverride;
  const clientDataJson = Buffer.from(
    JSON.stringify({
      type: "webauthn.get",
      challenge: details.challenge,
      origin,
      crossOrigin: !sameOriginWithAncestors,
    })
  );
  const abort = new AbortController();
  return {
    requestId,
    front,
    asker,
    rpOrigin: origin,
    raisedAt: Date.now(),
    request: requestOf(details),
    qr: generateQr(),
    clientDataJson,
    abort,
    meeting: false,
    options: {
      rpId: details.rpId ?? new URL(origin).hostname,
      clientDataHash: createHash("sha256").update(clientDataJson).digest(),
      ...(details.allowCredentials
        ? {
            allowCredentials: details.allowCredentials.map(({ type, id }) => ({
              type,
              id: Buffer.from(id, "base64url"),
            })),
          }
        : {}),
      ...(details.userVerification
        ? { userVerification: details.userVerification }
        : {}),
      signal: abort.signal,
    },
  };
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
        if (event.success && event.data.targetInfo.url === WORKER_URL) {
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
   * A bridge to the Chromium whose DevTools answer at `devtools`, with the
   * extension loaded and its worker attached. A worker that does not run
   * within {@link WORKER_MS} is said through `onFail`, and the bridge stays
   * open: a loaded extension's worker stops when idle and starts again at
   * its next WebAuthn ceremony, and is attached then.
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
      `[passkey] the phone for ${ceremony.options.rpId} advertised: meeting it on the caBLE tunnel`
    );
    completeCeremony(ceremony.qr, serviceData, ceremony.options).then(
      (assertion) =>
        this.#answer(
          ceremony,
          { responseJson: credentialJson(assertion, ceremony.clientDataJson) },
          "the phone"
        ),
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
   * A passkey on the person's own computer answered request `id`: its page is
   * signed in. Refused in the person's words when that request is over, or
   * the answer is none to it, which ends nothing: the page goes on waiting.
   */
  async answer(id: string, answer: PasskeyAnswer): Promise<void> {
    const ceremony = this.#ceremony;
    const request = ceremony?.request;
    const fault =
      ceremony && request?.ceremony === id
        ? answerFault(request, ceremony.rpOrigin, answer)
        : "its request is over";
    if (!ceremony || fault) {
      console.info(
        `[passkey] an answer from the person's computer was not taken: ${fault}`
      );
      throw new Error(passkeyHereWords.failed.over);
    }
    const { authenticatorAttachment, response } = answer;
    await this.#answer(
      ceremony,
      {
        responseJson: JSON.stringify({
          type: "public-key",
          id: answer.id,
          rawId: answer.id,
          ...(authenticatorAttachment ? { authenticatorAttachment } : {}),
          response,
          clientExtensionResults: {},
        }),
      },
      "a passkey on the person's computer"
    );
  }

  /** Tells how it stands now: the QR its ceremony waits on, or that none does. */
  say(): void {
    const ceremony = this.#ceremony;
    if (!ceremony) {
      this.#ends.onStatus("ended");
      return;
    }
    const { qr, raisedAt, request, rpOrigin } = ceremony;
    this.#ends.onQr({
      fidoUri: qr.fidoUri,
      raisedAt,
      rpOrigin,
      ...(request ? { request } : {}),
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

  /** Ends a ceremony because `why`, its page told the person refused it; a page that is gone hears nothing, and Chromium lets its request go. */
  #refuse(ceremony: Ceremony, why = GONE): void {
    if (this.#end(ceremony)) {
      console.info(
        `[passkey] the sign-in to ${ceremony.options.rpId} was refused: ${why}`
      );
      this.#write(ceremony.requestId, { error: REFUSED }).catch(
        this.#ends.onFail
      );
    }
  }

  /**
   * The browser's service workers watched (`Target.setDiscoverTargets`
   * names each that runs now, and each that starts or stops after), the
   * extension loaded unless its worker runs already, the worker waited for
   * and attached, and the storage read from then on.
   */
  async #start(): Promise<void> {
    await this.#link.call("Target.setDiscoverTargets", {
      discover: true,
      filter: [{ type: "service_worker" }],
    });
    const load = this.#target ? undefined : await this.#load();
    const found = await runPromise(
      boundedRead(WORKER_MS, Deferred.await(this.#found)).pipe(
        Effect.as(true),
        Effect.catchTag("Unanswered", () => Effect.succeed(false))
      )
    );
    if (found) {
      await this.#worker();
    } else {
      this.#ends.onFail(
        new Error(
          `the extension's worker (${WORKER_URL}) did not run within ${WORKER_MS / 1000} s${load ? `, and ${load}` : ""}; it is attached when it starts`
        )
      );
    }
    // The browser's DevTools connection closed meanwhile: nothing to read.
    if (!this.closed) {
      // Each read a poll's wait after the one before ended.
      this.#reads = every(
        "passkey extension reads",
        POLL_MS,
        Effect.promise(() =>
          this.#read().catch((error: unknown) => {
            // The worker stopped or went: attached again once it runs.
            this.#session = undefined;
            this.#ends.onFail(error);
          })
        )
      );
    }
  }

  /**
   * The extension loaded from the image (`Extensions.loadUnpacked`), which
   * starts its worker. Undefined once loaded; else why not, for a build
   * whose DevTools refuse the call (before Chromium 149 a client on
   * --remote-debugging-port gets "Method not available.": the call wanted
   * --remote-debugging-pipe and --enable-unsafe-extension-debugging,
   * chrome/browser/devtools/chrome_devtools_session.cc), where
   * chromium.conf's --load-extension is what loads it.
   */
  async #load(): Promise<string | undefined> {
    let id: string;
    try {
      ({ id } = Loaded.parse(
        await this.#link.call(
          "Extensions.loadUnpacked",
          { path: EXTENSION_PATH },
          undefined,
          LOAD_MS
        )
      ));
    } catch (error) {
      return `Extensions.loadUnpacked did not load it (${error instanceof Error ? error.message : String(error)})`;
    }
    if (id !== EXTENSION_ID) {
      return `Extensions.loadUnpacked loaded ${EXTENSION_PATH} as ${id}, not ${EXTENSION_ID}: its manifest's key changed`;
    }
    return undefined;
  }

  /** The worker's session, attached when it runs and is not yet; undefined while it does not run. */
  async #worker(): Promise<string | undefined> {
    if (this.#session || !this.#target) {
      return this.#session;
    }
    this.#session = await this.#link.attach(this.#target);
    return this.#session;
  }

  async #read(): Promise<void> {
    const session = await this.#worker();
    if (!session) {
      return;
    }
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
    if (request.type === "create") {
      await this.#write(request.requestId, {
        error: {
          name: "NotSupportedError",
          message:
            "CawCo's passkey relay signs in with a passkey the phone holds; it makes none.",
        },
      });
      return;
    }
    const details = RequestDetails.safeParse(
      JSON.parse(request.requestDetailsJson)
    );
    if (!details.success) {
      await this.#write(request.requestId, {
        error: {
          name: "NotSupportedError",
          message: `CawCo's passkey relay could not read the request: ${details.error.message}`,
        },
      });
      return;
    }
    const { requestId } = request;
    const front = this.#ends.front();
    const asker =
      front &&
      (await runPromise(
        askerIn(this.#devtools, front, {
          ...details.data.extensions.remoteDesktopClientOverride,
          at,
        }).pipe(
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
          `[passkey] a request of ${details.data.extensions.remoteDesktopClientOverride.origin} refused: the page in front did not make it`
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
    const ceremony = ceremonyOf(requestId, details.data, front, asker);
    this.#ceremony = ceremony;
    this.say();
    runPromise(overBy(asker, details.data.timeout, at)).then(
      (why) => this.#refuse(ceremony, why),
      this.#ends.onFail
    );
    // The front may have moved while the page was read.
    this.frontMoved();
  }

  async #answer(
    ceremony: Ceremony,
    answer: { responseJson: string } | { error: CeremonyError },
    by: string
  ): Promise<void> {
    if (!this.#end(ceremony)) {
      return;
    }
    console.info(
      `[passkey] the sign-in to ${ceremony.options.rpId} ${"error" in answer ? `failed: ${answer.error.message}` : `was signed by ${by}`}`
    );
    await this.#write(ceremony.requestId, answer).catch(this.#ends.onFail);
  }

  /** `passkey-response:<id>`, which the extension completes the ceremony with. */
  async #write(
    requestId: number,
    answer: { responseJson: string } | { error: CeremonyError }
  ): Promise<void> {
    const session = await this.#worker();
    if (!session) {
      throw new Error("The passkey bridge extension's worker is not running.");
    }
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
