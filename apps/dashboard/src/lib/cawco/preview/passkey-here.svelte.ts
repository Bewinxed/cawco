/**
 * A passkey on the computer in front of the person (Bitwarden, 1Password,
 * Touch ID, a security key) as an answer to an agent's browser, through
 * CawCo's extension (core passkey-extension.ts): whether this browser can
 * have it, whether it does, and one request's way through it.
 *
 * Nothing here opens the extension's windows or depends on the pop-up
 * blocker but the store's page, which opens on the person's press; the
 * extension opens its own.
 */
import {
  type PasskeyAnswer,
  type PasskeyQrFrame,
  type PasskeyRequest,
  passkeyRequestIn,
} from "@cawco/core/browser";
import { detach } from "@cawco/core/detach";
import { isRecord } from "@cawco/core/is-record";
import {
  PASSKEY_EXTENSION_ORIGIN,
  PASSKEY_EXTENSION_STORE,
  PASSKEY_LINK_PAGE,
  type PasskeyAsk,
  type PasskeyConnected,
  type PasskeyTold,
} from "@cawco/core/passkey-extension";
import { passkeyHereWords } from "@cawco/core/words/browser";
import { sessionLabel } from "../session-name";
import { answerPasskeyFromPanel } from "./browser-acts";

/** How often the extension is looked for while the store's page stands open. */
const LOOK_MS = 500;

/** The store's page in a window of its own: the size its Add button fits in. */
const STORE_WINDOW = "popup,width=700,height=700";

/** What the card draws of it. */
export interface HereOffer {
  /** Why the last try got no answer, when there is something to say of it. */
  failure?: string | undefined;
  press: () => void;
  /** At rest, waiting for the extension to be added, or asking in its window. */
  step: "ready" | "adding" | "asking";
}

/**
 * Whether this browser can have the extension: a Chromium on a computer, on
 * a page whose address nobody on the network can pose as, and which is the
 * whole of its window, as the extension answers no page inside another.
 * Chromium alone has `userAgentData`, and gives it to a secure page alone
 * (https, localhost).
 */
export const canAskHere = (): boolean => {
  const agent: unknown = Reflect.get(navigator, "userAgentData");
  return isRecord(agent) && agent.mobile === false && window.parent === window;
};

/** Whether the extension is in this browser: its page answers a fetch only then. */
const isAdded = (): Promise<boolean> =>
  fetch(PASSKEY_LINK_PAGE).then(
    () => true,
    () => false
  );

/** Whether the store has the extension to add. */
const canAdd = PASSKEY_EXTENSION_STORE !== null;

/** Opens the extension's page in the store, on a press, and tells once it is added; the stop of the wait. */
export const addExtension = (added: () => void): (() => void) => {
  if (PASSKEY_EXTENSION_STORE) {
    window.open(PASSKEY_EXTENSION_STORE, "_blank", STORE_WINDOW);
  }
  const looks = setInterval(async () => {
    if (await isAdded()) {
      stop();
      added();
    }
  }, LOOK_MS);
  const stop = () => clearInterval(looks);
  return stop;
};

/** The extension's frame in this page: what it says goes to `heard`. */
class Link {
  readonly #frame: HTMLIFrameElement;
  readonly #listener: (event: MessageEvent) => void;

  constructor(heard: (told: PasskeyTold) => void) {
    this.#listener = ({ origin, source, data }) => {
      if (
        origin === PASSKEY_EXTENSION_ORIGIN &&
        source === this.#frame.contentWindow
      ) {
        // The extension's own page wrote it (core passkey-extension.ts).
        heard(data as PasskeyTold);
      }
    };
    window.addEventListener("message", this.#listener);
    this.#frame = document.createElement("iframe");
    this.#frame.hidden = true;
    this.#frame.src = PASSKEY_LINK_PAGE;
    document.body.append(this.#frame);
  }

  say(ask: PasskeyAsk): void {
    this.#frame.contentWindow?.postMessage(ask, PASSKEY_EXTENSION_ORIGIN);
  }

  close(): void {
    window.removeEventListener("message", this.#listener);
    this.#frame.remove();
  }
}

/** Which CawCo this browser's extension is connected to; null where it can be added, undefined where it can't be yet. */
export const extensionHere = async (): Promise<
  PasskeyConnected | null | undefined
> => {
  if (!(await isAdded())) {
    return canAdd ? null : undefined;
  }
  const { promise, resolve } = Promise.withResolvers<PasskeyConnected>();
  const link = new Link((told) => {
    if (told.type === "cawco:passkey_ready") {
      resolve(told.connected);
    }
  });
  const connected = await promise;
  link.close();
  return connected;
};

/** One request asked of the extension, from the press to its end. */
class Asking {
  readonly #asked: PasskeyQrFrame;
  readonly #link: Link;
  readonly #request: PasskeyRequest;

  constructor(
    asked: PasskeyQrFrame,
    request: PasskeyRequest,
    ended: (how: { answer: PasskeyAnswer } | { failure?: string }) => void
  ) {
    this.#asked = asked;
    this.#request = request;
    this.#link = new Link((told) => {
      if (told.type === "cawco:passkey_ready") {
        if (told.connected === "elsewhere") {
          ended({ failure: passkeyHereWords.failed.elsewhere });
        } else {
          this.ask();
        }
      } else if (told.ceremony === request.ceremony) {
        if ("answer" in told) {
          ended({ answer: told.answer });
        } else {
          ended(
            told.failed === "site"
              ? { failure: passkeyHereWords.failed.site(this.#site.host) }
              : {}
          );
        }
      }
    });
  }

  get #site(): URL {
    return new URL(this.#asked.rpOrigin ?? "");
  }

  /** Asks, or, asked again, brings the extension's window forward. */
  ask(): void {
    const { addresses = [], asked } = this.#asked;
    this.#link.say({
      type: "cawco:passkey_request",
      addresses,
      asker: asked && sessionLabel(asked.instanceId),
      origin: this.#site.origin,
      request: this.#request,
    });
  }

  /** The request ended elsewhere: the extension closes its window and says it is over, which closes this. */
  over(): void {
    this.#link.say({
      type: "cawco:passkey_over",
      ceremony: this.#request.ceremony,
    });
  }

  close(): void {
    this.#link.close();
  }
}

/** The card's offer of this computer's passkeys, for the request `asked` stands for: made as the view that draws it is. */
export class PasskeyHere {
  readonly #asked: () => PasskeyQrFrame | null;
  #step = $state<HereOffer["step"]>("ready");
  #failure = $state<string>();
  /** The extension is in this browser, as the request came. */
  #added = $state(false);
  #asking: Asking | undefined;
  #stopLooking: (() => void) | undefined;

  constructor(asked: () => PasskeyQrFrame | null) {
    this.#asked = asked;
    // The same request told again (its machine back on the line) is the same ceremony.
    const ceremony = $derived(this.#request?.ceremony);
    $effect(() => {
      if (!ceremony) {
        return;
      }
      detach(this.#look(), "the extension in this browser");
      return () => this.#over();
    });
  }

  /** The page's request, where a passkey here can answer it. */
  get #request(): PasskeyRequest | undefined {
    const asked = this.#asked();
    return asked ? passkeyRequestIn(asked) : undefined;
  }

  /** Absent where a passkey here can't answer: this browser, or this request. */
  get offer(): HereOffer | undefined {
    return this.#request && canAskHere() && (this.#added || canAdd)
      ? {
          failure: this.#failure,
          press: () => detach(this.#press(), "a passkey on this computer"),
          step: this.#step,
        }
      : undefined;
  }

  async #look(): Promise<void> {
    this.#added = await isAdded();
  }

  async #press(): Promise<void> {
    if (this.#step === "asking") {
      this.#asking?.ask();
      return;
    }
    this.#failure = undefined;
    this.#stopLooking?.();
    if (await isAdded()) {
      this.#ask();
    } else {
      this.#step = "adding";
      this.#stopLooking = addExtension(() => this.#ask());
    }
  }

  #ask(): void {
    const asked = this.#asked();
    const request = this.#request;
    if (!(asked && request)) {
      return;
    }
    this.#step = "asking";
    const asking = new Asking(asked, request, async (how) => {
      asking.close();
      const failure =
        "answer" in how
          ? await answerPasskeyFromPanel(asked.key, {
              answer: how.answer,
              ceremony: request.ceremony,
            })
          : how.failure;
      if (this.#asking === asking) {
        this.#failure = failure ?? undefined;
        this.#step = "ready";
      }
    });
    this.#asking = asking;
  }

  /** The request is over, however it ended. */
  #over(): void {
    this.#stopLooking?.();
    this.#stopLooking = undefined;
    this.#asking?.over();
    this.#step = "ready";
    this.#failure = undefined;
  }
}
