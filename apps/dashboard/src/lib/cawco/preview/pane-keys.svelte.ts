/**
 * The pane's keys: V, C and D, T, ⇧C, J and K, Enter, `/` and Esc, and the
 * composer's, lent to the pane while the mouse works in its page (lent-keys.ts).
 */

import type { PreviewMode } from "@cawco/core/comments/model";
import type { PaneKey } from "@cawco/core/shell-shortcuts";
import { on } from "svelte/events";
import { landKey } from "#lib/platform/motion/keyed.svelte.js";
import { writes } from "#lib/utils/typing.js";
import { holdsLent, lendKeys, takeKeysBack } from "../lent-keys";
import type CommentRail from "./CommentRail.svelte";
import type { PaneDoc } from "./pane-doc.svelte";
import type { PaneLayout } from "./pane-layout.svelte";
import type { PaneMode } from "./pane-mode.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import type { PaneTune } from "./pane-tune.svelte";
import type { PinComposer } from "./pin-composer.svelte";
import type { PinThread } from "./pin-thread.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";
import { previewKey } from "./wire";

/** What holds the focus as a control: a key it takes is its own. */
const PANE_CONTROL =
  'button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"]';
/** A key's mode: V Interact, C Comment, D Draw (Figma's V and C). */
const MODE_KEYS = { v: "interact", c: "comment", d: "draw" } as const;
/** What hears letters of its own while the focus is in it: a card beside the page, a dialog, a menu. */
const OWN_KEYS =
  '[data-side-card], dialog, [role="dialog"], [role="alertdialog"], [role="menu"], [role="menubar"], [role="listbox"], [role="tree"]';
/** A letter this soon after another is the same word's, ms: a slow typist's gap. Our call. */
const WORD_MS = 1000;

const isField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** What the pane's letters change. */
interface Standing {
  mode: PreviewMode;
  openPin: string | null;
  pin: string | null;
  pinsShown: boolean;
  placing: string | null;
  tune: boolean;
}
export interface PaneKeysDeps {
  readonly paneDoc: PaneDoc;
  readonly paneLayout: PaneLayout;
  readonly paneMode: PaneMode;
  readonly paneSubject: PaneSubject;
  readonly pinComposer: PinComposer;
  readonly pinThread: PinThread;
  readonly previewFrame: PreviewFrame;
  readonly rail: () => ReturnType<typeof CommentRail> | undefined;
  /** Tune, where the page can be tuned (a design graph's stage, a served preview). */
  readonly tune: PaneTune;
}
export class PaneKeys {
  readonly #deps: PaneKeysDeps;

  /** The letters just pressed on lent keys, each done as it was pressed: a word's first ones if the next key writes. `before`, how the pane stood. */
  #word: { at: number; before: Standing; letters: string } | null = null;

  /** Ends the watch on a mouse that is over the pane, having moved over its page and nowhere else here since; null with none. `:hover` can't say it: Chromium gives the frame none while the mouse is in its page. */
  #under: (() => void) | null = null;

  constructor(deps: PaneKeysDeps) {
    this.#deps = deps;
  }

  /**
   * The pane's keys: V, C and D its modes, T Tune on or off where the page
   * can be tuned, ⇧C every pin hidden or shown, J
   * and K a step through the pins, Enter opens one, `/` the rail's search;
   * Esc unwinds one at a time: the composer, then the thread, then the
   * comments, then Tune off, then Comment or Draw back to Interact
   * (`parentEscape`; `escape` from the comments' own layer). Answers whether
   * the key does anything here.
   */
  pressKey(name: PaneKey): boolean {
    const { paneMode, paneSubject, pinThread, rail, tune } = this.#deps;
    switch (name) {
      case "v":
      case "c":
      case "d":
        if (paneSubject.isCanvas) {
          return false;
        }
        tune.setOn(false);
        paneMode.setMode(MODE_KEYS[name]);
        return true;
      case "t":
        if (!tune.can()) {
          return false;
        }
        paneMode.setMode("interact");
        tune.toggle();
        return true;
      case "C":
        if (paneSubject.isCanvas) {
          return false;
        }
        paneMode.showPins(!paneMode.pinsShown);
        return true;
      case "j":
        return pinThread.step(1);
      case "k":
        return pinThread.step(-1);
      case "Enter": {
        const pin = pinThread.focusedPin;
        // Only a pin of this page: one J and K stood on elsewhere opens nothing.
        if (!(pin && this.#deps.paneDoc.pins.some((one) => one.id === pin))) {
          return false;
        }
        pinThread.openCard(pin, "key");
        return true;
      }
      case "/":
        if (!paneMode.listOpen) {
          return false;
        }
        rail()?.focusSearch();
        return true;
      case "Escape":
        this.#word = null;
        this.#unwind();
        return true;
    }
  }

  /** Esc: the composer, then the thread, then the comments (their card, or a phone's sheet), then Tune off, then back to Interact. */
  #unwind() {
    const { paneMode, pinComposer, pinThread } = this.#deps;
    if (pinComposer.composing) {
      pinComposer.cancelComposer();
    } else if (pinThread.openPin && pinThread.threadPushed) {
      pinThread.backToList();
    } else if (pinThread.openPin) {
      pinThread.closeCard();
    } else if (pinThread.threadHung || pinThread.railSheetOpen) {
      paneMode.showList(false);
    } else if (this.#deps.tune.on) {
      this.#deps.tune.setOn(false);
    } else {
      paneMode.setMode("interact");
    }
  }

  /** Esc as the comments' card or sheet hears it: its layer has claimed the key. */
  escape = () => this.pressKey("Escape");

  /** One of the page's tools is on: Comment, Draw or Tune. */
  get #working(): boolean {
    const { paneMode, paneSubject, tune } = this.#deps;
    return (
      !(paneSubject.isCanvas || paneSubject.isBrowser) &&
      (paneMode.mode !== "interact" || tune.on)
    );
  }

  /**
   * The person's mouse moved over the page (its overlay's word, or the
   * well's own): the composer's keys come here while a tool is on. In
   * Interact the page is read while a message is written, so the composer
   * keeps them until they were lent.
   */
  pointed = (): void => {
    const { section } = this.#deps.paneLayout;
    if (!section) {
      return;
    }
    this.#under ??= on(
      window,
      "pointermove",
      ({ target }) => {
        if (!(target instanceof Node && section.contains(target))) {
          this.away();
        }
      },
      { capture: true, passive: true }
    );
    lendKeys(section, this.#working);
  };

  /** The mouse is elsewhere, or the pane goes. */
  away = (): void => {
    this.#under?.();
    this.#under = null;
  };

  readonly #standing = (): Standing => {
    const { paneMode, pinThread, tune } = this.#deps;
    return {
      mode: paneMode.mode,
      openPin: pinThread.openPin,
      pin: pinThread.focusedPin,
      pinsShown: paneMode.pinsShown,
      placing: paneMode.placing,
      tune: tune.on,
    };
  };

  /** The pane as it stood before a word's first letters were taken for its keys. */
  #standAgain(before: Standing): void {
    const { paneMode, pinThread, tune } = this.#deps;
    if (paneMode.mode !== before.mode) {
      paneMode.setMode(before.mode, before.placing);
    }
    if (tune.on !== before.tune) {
      tune.setOn(before.tune);
    }
    if (paneMode.pinsShown !== before.pinsShown) {
      paneMode.showPins(before.pinsShown);
    }
    if (before.openPin && pinThread.openPin !== before.openPin) {
      pinThread.openCard(before.openPin, "key");
    }
    if (pinThread.focusedPin !== before.pin) {
      pinThread.focusPin(before.pin, false);
      pinThread.focusedPin = before.pin;
    }
  }

  /**
   * A key on lent keys. One of the pane's does what it says at once; any
   * other that writes gives the composer its keys back and lands there. A
   * word can begin with the pane's letters ("the", "can"): the ones pressed
   * just before are undone and go to the composer ahead of it.
   */
  #lentKey(event: KeyboardEvent, name: PaneKey | null): void {
    const word =
      this.#word && event.timeStamp - this.#word.at <= WORD_MS
        ? this.#word
        : null;
    const before = word?.before ?? this.#standing();
    if (name && this.pressKey(name)) {
      event.preventDefault();
      this.#word =
        event.key.length === 1
          ? {
              at: event.timeStamp,
              before,
              letters: `${word?.letters ?? ""}${event.repeat ? "" : event.key}`,
            }
          : null;
      return;
    }
    if (!writes(event)) {
      return;
    }
    this.#word = null;
    if (takeKeysBack(word?.letters ?? "") && word) {
      this.#standAgain(before);
    }
  }

  /** Whether a key pressed on `target` is the pane's: inside it, or anywhere nothing else hears letters while the pointer is over the pane. */
  #hears(target: EventTarget | null): boolean {
    const { section } = this.#deps.paneLayout;
    return (
      !!section &&
      target instanceof Element &&
      !isField(target) &&
      (section.contains(target) ||
        (this.#under !== null && !target.closest(OWN_KEYS)))
    );
  }

  /**
   * A key pressed inside the pane, or with the mouse over it, outside a
   * field: the page's are heard as `cawco:key`. Enter on a focused control
   * is the control's own (a rail's row opens its own thread, a button
   * presses): the pane's Enter, the pin J and K stand on, is for where no
   * control has the focus.
   */
  paneKey(event: KeyboardEvent) {
    // A browser has no modes, pins or rail: its keys are the browser's own.
    if (this.#deps.paneSubject.isBrowser) {
      return;
    }
    const { target } = event;
    if (event.defaultPrevented || !this.#hears(target)) {
      return;
    }
    const held = event.metaKey || event.ctrlKey || event.altKey;
    const letter = event.key.length === 1 ? event.key.toLowerCase() : null;
    const named = held
      ? undefined
      : previewKey(
          letter === "c" && event.shiftKey ? "C" : (letter ?? event.key)
        );
    // Esc is `parentEscape`'s.
    const name = named && named !== "Escape" ? named : null;
    if (holdsLent(this.#deps.paneLayout.section)) {
      this.#lentKey(event, name);
      return;
    }
    if (
      !name ||
      (name === "Enter" &&
        target instanceof Element &&
        !!target.closest(PANE_CONTROL))
    ) {
      return;
    }
    event.preventDefault();
    this.pressKey(name);
  }

  /**
   * Esc pressed in the page and left to the host (overlay page.ts
   * `escapeToHost`): the focus in the frame keeps every key from this
   * document, so it is pressed here at the frame, where this document's
   * own Esc lands while the frame has the focus, and every Esc rule of the
   * host answers it in its own order: the topmost open layer first
   * (bits-ui's escape layer, on the document: a design graph's popover over
   * its stage, the preview's sheet), then the pane's unwinding
   * (`parentEscape`), the split's expansion (Split `escapeExpanded`) and
   * Full size (Shell).
   */
  escapeFromPage() {
    this.#deps.previewFrame.iframe?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
        composed: true,
      })
    );
  }

  parentEscape(event: KeyboardEvent) {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest("dialog[open]"))
    ) {
      return;
    }
    if (
      this.#deps.pinComposer.composing ||
      this.#deps.pinThread.openPin ||
      this.#deps.tune.on ||
      this.#deps.paneMode.mode !== "interact"
    ) {
      this.pressKey("Escape");
      event.preventDefault();
    }
  }

  /** A key the page's window heard (`cawco:key`). */
  heardKey(message: Record<string, unknown>) {
    const name = previewKey(message.key);
    if (name) {
      // A key the page's window heard: what it starts here lands at once
      // (motion/keyed), as for this window's own keys.
      landKey();
      if (name === "Escape") {
        this.escapeFromPage();
      } else {
        this.pressKey(name);
      }
    }
  }
}
