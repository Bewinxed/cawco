/**
 * What the page's own script asks of CawCo: `window.cawco`, stood before
 * any script of the page's runs. What each call does is its document's
 * (`BridgeDeps`): a page that keeps its artifact's doc writes and hears it
 * (page-state.ts); a framed preview of anything else keeps none (framed.ts).
 */

import type { CardField } from "@cawco/core/card-writing";
import type { ChoiceChange, ChoiceEntry } from "@cawco/core/choices";
import {
  isReferenceHref,
  OPEN_REFERENCE_ASK,
} from "@cawco/core/reference-href";

import type { CardWritingListener } from "./card-writing";
import { witness } from "./witness";
import { watchWriting } from "./writing";

/** A page's stored picks, by the choice each answers. */
export type State = Record<string, ChoiceEntry>;

/** Hears the person's last Send: when, ISO, as the hub keeps it (null before), and what it waits for while no session has it, in words (null once one has: only then is it sent). */
export type SentListener = (
  sentAt: string | null,
  waits: string | null
) => void;

/** Hears why a write of the person's was refused, and the choice it was of (none where the hub refused all the page wrote). */
export type RefusedListener = (reason: string, choice?: string) => void;

/** What is being typed: a note, or a value. */
type Typing = { note: string } | { value: unknown };

/** What a write is refused with where the page is no artifact, or keeps no doc. */
export const NO_ARTIFACT = "This page has no artifact to keep its state in.";

declare global {
  interface Window {
    cawco: {
      choose: (
        choice: string,
        option: string | string[] | null
      ) => Promise<void>;
      note: (choice: string, text: string) => Promise<void>;
      /** His answer to card `choice` in his own words, with no pick (its Other line). */
      words: (choice: string, text: string) => Promise<void>;
      /** Asks for card `choice`'s `field` to be written in CawCo's own composer, over the place the card keeps it (core card-writing.ts), on a press of the person's; whether it was asked. */
      write: (choice: string, field: CardField) => boolean;
      set: (key: string, value: unknown) => Promise<void>;
      /** What the person is typing under `key`, a note of its choice's or a value, not kept by `note` or `set` until they rest: on their device meanwhile, so none of it is lost if the page goes. */
      typing: (key: string, typed: Typing) => void;
      /** The person's Send: the session hears it has new responses to read; `text` is kept with them; `control` names what was pressed (core `SEND_CONTROLS`). */
      send: (text?: string, control?: string) => Promise<void>;
      on: {
        (event: "picks", listener: (picks: State) => void): () => void;
        /** The person's last Send, told now and as it changes ({@link SentListener}). */
        (event: "sent", listener: SentListener): () => void;
        /** Why a write of the person's was refused, in the bounds' or the hub's words, as each is refused; the picks heard next are the ones kept. */
        (event: "refused", listener: RefusedListener): () => void;
        /** Whether CawCo's own composer writes the page's cards, and the field it is writing: told now and as it changes. */
        (event: "writing", listener: CardWritingListener): () => void;
      };
      /**
       * Asks the person for a machine and a folder on it, with CawCo's own
       * machine list and folder browser; the pick is stored under `place`
       * like a `set`, and answered, or null when they cancel.
       */
      pickPlace: () => Promise<PlacePick | null>;
      /**
       * Opens an artifact for the person where a chip of it opens: the
       * panel the page stands in, or the session holding it as a tab beside
       * it. Answers the refusal's words, or null once it opened.
       */
      open: (artifact: string) => Promise<string | null>;
      /** The shadow root the house draws its own controls in, made on `host` where none of the page's scripts hears first what is typed there (witness.ts). */
      root: (host: Element) => ShadowRoot;
      /** Says the person is on something here that opens artifact `artifact`: its stage starts waking, before they press. */
      near: (artifact: string) => void;
      /**
       * Opens what a `cawco:` reference in the page's words names, where a
       * chip of it opens in the dashboard (core reference-faces.ts): only a
       * reference the page's program names; the host refuses any other.
       * Answers the refusal's words, or null once it opened.
       */
      follow: (href: string) => Promise<string | null>;
    };
  }
}

/**
 * A machine and a folder on it, as `cawco.pickPlace` answers: the machine's
 * id, its label (the name the dashboard shows it by, core `machineLabel`)
 * and the folder's full path.
 */
interface PlacePick {
  label: string;
  machineId: string;
  path: string;
}

const placeOf = (value: unknown): PlacePick | null => {
  const raw = value as Partial<Record<keyof PlacePick, unknown>> | null;
  return typeof raw?.machineId === "string" &&
    typeof raw.label === "string" &&
    typeof raw.path === "string"
    ? { label: raw.label, machineId: raw.machineId, path: raw.path }
    : null;
};

/** What `window.cawco` does in this document. */
export interface BridgeDeps {
  /** Asks the page's host; its answer, null for none. */
  ask: (method: string, params: object) => Promise<unknown>;
  /** One change of the page's state kept, or refused with why. */
  change: (entry: ChoiceChange) => Promise<void>;
  /** Told the page's host, which answers nothing. */
  near: (artifact: string) => void;
  on: Window["cawco"]["on"];
  pageHash: () => string;
  /** The person's Send. */
  send: (text: string, control?: string) => Promise<void>;
  /** What the person is typing, not written yet. */
  typing: (change: ChoiceChange) => void;
  /** A card's field written in the host's composer; whether it was asked. */
  write: (choice: string, field: CardField) => boolean;
}

/** Stands `window.cawco`: once, before any script of the page's. Answers its `choose`, for a press the overlay hears itself (pick.ts). */
export function standBridge(deps: BridgeDeps): Window["cawco"]["choose"] {
  const { ask, change, pageHash } = deps;
  function choose(
    choice: string,
    option: string | string[] | null
  ): Promise<void> {
    let options: string[] = [];
    if (Array.isArray(option)) {
      options = option;
    } else if (option !== null) {
      options = [option];
    }
    return change({ choice, pageHash: pageHash(), options });
  }

  Object.defineProperty(window, "cawco", {
    value: Object.freeze({
      choose,
      note: (choice: string, text: string) =>
        change({ choice, pageHash: pageHash(), note: text }),
      words: (choice: string, text: string) =>
        change({ choice, pageHash: pageHash(), words: text }),
      write: (choice: string, field: CardField) => deps.write(choice, field),
      set: (key: string, value: unknown) =>
        change({ choice: key, pageHash: pageHash(), value }),
      typing: (key: string, typed: Typing) =>
        deps.typing({ choice: key, pageHash: pageHash(), ...typed }),
      send: (text = "", control?: string) => deps.send(text.trim(), control),
      on: deps.on,
      pickPlace: async () => {
        const picked = placeOf(
          await ask("cawco/pick-place", { pageHash: pageHash() })
        );
        if (!picked) {
          return null;
        }
        // Picked by the person in the host's own picker, whose answer the witness heard from the host alone.
        await change({ choice: "place", pageHash: pageHash(), value: picked });
        return picked;
      },
      root: (host: Element) => {
        const root = witness.root(host);
        watchWriting(root);
        return root;
      },
      near: (id: string) => deps.near(String(id)),
      open: async (id: string) => {
        const refused = await ask("cawco/open-artifact", { artifact: id });
        return typeof refused === "string" ? refused : null;
      },
      follow: async (href: string) => {
        if (!isReferenceHref(href)) {
          return null;
        }
        const refused = await ask(OPEN_REFERENCE_ASK, { href });
        return typeof refused === "string" ? refused : null;
      },
    }),
  });
  return choose;
}
