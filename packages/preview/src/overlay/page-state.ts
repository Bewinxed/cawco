/**
 * The page's state (Projects spec §5.10), kept in its artifact's document,
 * which the overlay holds itself (artifact.ts). A page marks a choice in
 * markup — `data-cawco-choice="hero"` on the element (or a container),
 * `data-option="b"` on each option, `data-cawco-multiple` on the choice to
 * allow several — or calls `cawco.choose`, `cawco.note`, `cawco.set` and
 * `cawco.on("picks", …)`, hears the person's last Send as the hub
 * keeps it with `cawco.on("sent", …)`, and hears why a write of the
 * person's was refused, by the bridge's bounds or the hub, with
 * `cawco.on("refused", …)`; every named field of a page is kept too
 * (fields.ts). All of them read and write the doc's `state` directly; the
 * host relays nothing. The one thing the page asks its host is
 * `cawco.pickPlace`, which needs the host's own pickers. Each write and Send
 * is the person's alone (core page-writes.ts): one no press of theirs on
 * its control made just now is refused to the page's script (witness.ts),
 * here and again in the doc's worker, which holds the key the hub keeps
 * them by; and a press a script dispatched picks and types nothing
 * (pick.ts, fields.ts).
 */

import type { ChoiceChange } from "@cawco/core/choices";
import { KEEPS_ATTRIBUTE } from "@cawco/core/page-writes";
import { goesOnce } from "@cawco/core/words/held-sends";
import { cutShort } from "@cawco/core/words/helpers";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import { artifact } from "./artifact";
import {
  type RefusedListener,
  type SentListener,
  type State,
  standBridge,
} from "./bridge";
import type { CardWritingListener, CardWritings } from "./card-writing";
import { fillFields, namedFields, trackFields } from "./fields";
import { choiceOf, listenForPicks } from "./pick";
import { asksIn } from "./trees";
import { NOT_PRESSED, witness } from "./witness";

/** What the document gives its state. */
export interface PageStateDeps {
  /** Asks the page's host; its answer, null for none. */
  ask: (method: string, params: object) => Promise<unknown>;
  /** The host hears something went wrong, `of` naming what. */
  failed: (of: "field" | "send" | "state", message: string) => void;
  /** Whether a press on an option picks: not while the overlay takes the page's presses. */
  interacting: () => boolean;
  /** The host hears the person came to something that opens artifact `artifact`. */
  near: (artifact: string) => void;
  /** Another page only shows this one (framed.ts): its options take no pick and show none, and its script hears none; the page showing it asks for the pick itself. */
  onlyShown?: true;
  /** The page as it was served, or morphed to since. */
  pageHash: () => string;
  /** What `failed` said of `of` is over. */
  resolved: (of: "field" | "send") => void;
  /** The person's Send; throws why it didn't go. */
  send: (text: string, control?: string) => Promise<void>;
  /** The page's cards written in the host's composer (card-writing.ts); none where the page is only shown. */
  writings?: CardWritings;
}

/** The page's state shown and heard from now on. */
export interface PageState {
  /** The page's fields said as they stand: each its key, and what it is called, for what an earlier load left of them (core typed-words.ts). */
  fields: () => void;
  /** Its options marked and its fields filled from the doc: `keys` alone, or all of it. */
  fill: (keys?: Set<string> | null) => void;
  /** Whether this page's fields are kept: a page's are; a dev server's app is its own. */
  keepsFields: () => boolean;
  /** Writes the pick a press on an option's mark makes: Comment mode's, which the page never hears. */
  pick: (option: Element) => void;
  /** Marks each option in the page as picked or not. */
  reflect: () => void;
  /** A write of the person's the page's bounds or the hub refused. */
  refused: (reason: string, key?: string) => void;
  /** The page's own listeners hear the state as it stands. */
  told: () => void;
  /** Tells the page when the person last pressed Send, once it changes. */
  toldSent: () => void;
}

/** The most of a card's question its field is called by. Our call: a line of a comment's title. */
const CALLED_MAX = 120;

/** The page's choices and the values its controls keep, each by its key: a choice's question, else its own name. */
const askedHere = (): Record<string, string> => {
  const asks = asksIn(document);
  const kept = [...asks.querySelectorAll(`[${KEEPS_ATTRIBUTE}]`)].flatMap(
    (el) =>
      (el.getAttribute(KEEPS_ATTRIBUTE) ?? "")
        .split(" ")
        .filter((key) => key !== "")
        .map((key) => [key, el.getAttribute("aria-label") ?? key] as const)
  );
  const choices = [...asks.querySelectorAll("[data-cawco-choice]")].map(
    (el) => {
      const key = el.getAttribute("data-cawco-choice") ?? "";
      const asked =
        el.getAttribute("data-cawco-label") ??
        el.querySelector("h1, h2, h3, legend")?.textContent;
      return [key, cutShort(asked?.trim() || key, CALLED_MAX)] as const;
    }
  );
  return Object.fromEntries([...kept, ...choices]);
};

/** Starts the page's state over the doc the overlay holds: once, before any script of the page's. */
export function startPageState(deps: PageStateDeps): PageState {
  const { failed, onlyShown, pageHash, resolved } = deps;
  const listeners = new Set<(current: State) => void>();
  /** Who hears the hub's record of the person's last Send (`cawco.on("sent")`). */
  const sentListeners = new Set<SentListener>();
  /** Who hears why a write of the person's was refused (`cawco.on("refused")`). */
  const refusedListeners = new Set<RefusedListener>();
  /** The last Send each of them heard, so a meta change that is no send tells none. */
  let sentHeard: string | undefined;

  /** The person's last Send, as the hub keeps it: when, and why no session has it yet. */
  const lastSent = (): Parameters<SentListener> => {
    const { sentAt, waits } = artifact.meta();
    return [sentAt, waits && goesOnce(waits)];
  };

  /** Tells the page of the person's last Send ({@link lastSent}), once it changes. */
  function toldSent() {
    const last = lastSent();
    const now = JSON.stringify(last);
    if (now === sentHeard) {
      return;
    }
    sentHeard = now;
    for (const listener of sentListeners) {
      listener(...last);
    }
  }

  /**
   * A write of the person's the page's bounds or the hub refused: the host
   * hears it, and so does the page (`cawco.on("refused")`), which shows the
   * picks the hub kept and says why where the person pressed.
   */
  function refusedWrite(reason: string, key?: string) {
    failed("state", reason);
    for (const listener of refusedListeners) {
      listener(reason, key);
    }
  }

  /** Writes one change into the doc; refused with the bound's sentence, which the host and the page also hear. */
  function change(entry: ChoiceChange): Promise<void> {
    const problem = artifact.write(entry);
    if (problem) {
      // A write no press of the person's made is refused to the page's script alone: the person did nothing to hear about.
      if (problem !== NOT_PRESSED && !onlyShown) {
        refusedWrite(problem, entry.choice);
      }
      return Promise.reject(new Error(problem));
    }
    return Promise.resolve();
  }

  /**
   * Marks each option in the page as picked or not, from the stored picks. A
   * plain button option (an HTML page's toggle) says it with `aria-pressed`;
   * one with a role of its own (a decision program's radio or checkbox, whose
   * option group says `aria-checked`) keeps its role's state alone.
   */
  function reflect() {
    if (onlyShown) {
      return;
    }
    const picks = artifact.state();
    for (const option of asksIn(document).querySelectorAll("[data-option]")) {
      const choice = choiceOf(option)?.getAttribute("data-cawco-choice");
      const on =
        !!choice &&
        (picks[choice]?.options ?? []).includes(
          option.getAttribute("data-option") ?? ""
        );
      option.toggleAttribute("data-cawco-picked", on);
      if (option.localName === "button" && !option.hasAttribute("role")) {
        option.setAttribute("aria-pressed", String(on));
      }
    }
  }

  /** The state as the page's script hears it: a page only shown hears nothing that was picked. */
  const heardState = (): State =>
    onlyShown
      ? Object.fromEntries(
          Object.entries(artifact.state()).filter(
            ([, entry]) => entry.options.length === 0
          )
        )
      : artifact.state();

  /** The page's own listeners hear the state as it stands. */
  function told() {
    const current = heardState();
    for (const listener of listeners) {
      listener(current);
    }
  }

  /** Whether this page's fields are kept: a page's are; a dev server's app is its own. */
  const keepsFields = () => artifact.kind() === "page";

  /** Fields whose last write the hub's bounds refused, so a later good one clears the host's word. */
  const refusedFields = new Set<string>();

  const keptBefore = (key: string) => artifact.state()[key];
  const typing = (key: string, value: string) => {
    if (!onlyShown && keepsFields()) {
      artifact.typing({ choice: key, pageHash: pageHash(), value });
    }
  };
  trackFields(keptBefore, typing, (key, holds, el) => {
    if (onlyShown || !keepsFields()) {
      return false;
    }
    let problem = artifact.write({
      choice: key,
      pageHash: pageHash(),
      ...holds,
    });
    if (problem === NOT_PRESSED) {
      if (!witness.acted()) {
        // A script of the page's changed it with nobody here: nothing to say.
        return false;
      }
      problem = pageWritesWords.notKept;
    }
    // Said under the field itself, as the browser says any field's problem.
    if ("setCustomValidity" in el) {
      (el as HTMLInputElement).setCustomValidity(problem ?? "");
    }
    if (problem) {
      refusedFields.add(key);
      (el as HTMLInputElement).reportValidity?.();
      failed(
        "field",
        problem === pageWritesWords.notKept ? problem : `${key}: ${problem}`
      );
    } else if (refusedFields.delete(key)) {
      resolved("field");
    }
    return !problem;
  });

  const on = ((
    event: "picks" | "sent" | "refused" | "writing",
    listener:
      | ((current: State) => void)
      | SentListener
      | RefusedListener
      | CardWritingListener
  ) => {
    if (event === "writing") {
      return (
        deps.writings?.on(listener as CardWritingListener) ?? (() => undefined)
      );
    }
    if (event === "refused") {
      const heard = listener as RefusedListener;
      refusedListeners.add(heard);
      return () => refusedListeners.delete(heard);
    }
    if (event === "sent") {
      const heard = listener as SentListener;
      sentListeners.add(heard);
      if (artifact.known()) {
        heard(...lastSent());
      }
      return () => sentListeners.delete(heard);
    }
    if (event !== "picks") {
      throw new Error(`cawco.on: unknown event ${event}`);
    }
    const heard = listener as (current: State) => void;
    listeners.add(heard);
    if (artifact.known()) {
      heard(heardState());
    }
    return () => listeners.delete(heard);
  }) as Window["cawco"]["on"];

  const send = async (text: string, control?: string) => {
    try {
      await deps.send(text, control);
      // A Send that went takes down the host's line for one that didn't.
      resolved("send");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== NOT_PRESSED) {
        failed("send", message);
      }
      throw error;
    }
  };

  /** A pick of the person's the page didn't keep: said, but where the host and the page were already told ({@link refusedWrite}). The page stays as stored. */
  const pickRefused = (choice: string, error: unknown) => {
    if (error instanceof Error && error.message === NOT_PRESSED) {
      refusedWrite(pageWritesWords.notKept, choice);
    }
  };

  /** Writes the pick a press on an option makes: Comment mode's, which the page never hears. */
  const pick = listenForPicks(window, {
    choose: standBridge({
      ask: deps.ask,
      change,
      near: deps.near,
      on,
      pageHash,
      send,
      typing: (now) => {
        if (!onlyShown) {
          artifact.typing(now);
        }
      },
      write: (choice, field) => deps.writings?.ask(choice, field) ?? false,
    }),
    interacting: deps.interacting,
    picks: witness.picks,
    picked: (choice) => artifact.state()[choice]?.options ?? [],
    refused: pickRefused,
  });

  return {
    fill: (keys) => {
      reflect();
      if (keepsFields()) {
        fillFields(artifact.state(), keys);
      }
    },
    fields: () => {
      if (!onlyShown && keepsFields()) {
        artifact.fields({ ...namedFields(), ...askedHere() });
      }
    },
    keepsFields,
    pick,
    reflect,
    refused: refusedWrite,
    told,
    toldSent,
  };
}
