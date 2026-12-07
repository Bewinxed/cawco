/**
 * A linked result's acts (core linked.ts), one set for its chip's menu
 * (LinkedActs) and its card (LinkedCard), each act with its words and its
 * glyph: open it where it lives, copy a commit's hash, open its pull
 * request, ask for changes; and the acts that undo, send or start work,
 * which ask first in the menu (its `asker`, the kit's AskFirst) and then
 * go, as the person's own words, to the session that made the thing. What became of the last act is
 * said beside the chip (`said`).
 */
import {
  type AskedAct,
  asksFirst,
  type LinkedAct,
  type LinkedView,
} from "@cawco/core/linked";
import { markdownLink } from "@cawco/core/references";
import { unhandled } from "@cawco/core/unhandled";
import { commonWords } from "@cawco/core/words/common";
import { linkedWords } from "@cawco/core/words/linked";
import {
  Asker,
  type AskFirstRequest,
} from "#lib/components/ui/ask-first/index.js";
import {
  IconComment,
  IconCopy,
  IconExternal,
  IconHistory,
  IconLandBranch,
  IconLandPullRequest,
  IconMerge,
  IconUndo,
} from "#lib/icons.js";
import { copyRefused, copyToClipboard } from "#lib/platform/copy.js";
import { sessionTitle } from "./session-names.svelte";
import { boardStore } from "./stores/board.svelte";
import { submitCommand } from "./stores/commands.svelte";

/** Each act's glyph; `open`'s is its place's mark where the chip knows it (LinkedActs, LinkedCard). */
export const ACT_GLYPHS: Record<LinkedAct, typeof IconCopy> = {
  open: IconExternal,
  copy: IconCopy,
  pull: IconLandPullRequest,
  revert: IconUndo,
  checkout: IconLandBranch,
  merge: IconMerge,
  changes: IconComment,
  undo: IconUndo,
  rollback: IconHistory,
};

/** An act's words. */
export function actLabel(view: LinkedView, act: LinkedAct): string {
  const words = linkedWords.act;
  switch (act) {
    case "open":
      return words.open(view.forge ? linkedWords.forge(view.forge) : null);
    case "pull":
      return words.pull(view.forge);
    case "copy":
    case "revert":
    case "checkout":
    case "merge":
    case "changes":
    case "undo":
    case "rollback":
      return words[act];
    default:
      return unhandled("linked act", act);
  }
}

export class LinkedActions {
  /** Its menu stands open. */
  open = $state(false);
  /** The act that asks first, asked in its menu (the kit's AskFirst). */
  readonly asker = new Asker<AskFirstRequest>();
  /** What became of its last act, said beside the chip; null: nothing to say. */
  said = $state<{ words: string; failed: boolean } | null>(null);
  readonly #view: () => LinkedView;
  readonly #maker: () => string;

  constructor(view: () => LinkedView, maker: () => string) {
    this.#view = view;
    this.#maker = maker;
  }

  /** The session that made it, by its title. */
  get makerName(): string {
    return sessionTitle(this.#maker()) ?? commonWords.itsSession;
  }

  /**
   * An act picked, in the menu or on the card: one that asks first opens
   * the menu at its question and answers true, the menu staying open; any
   * other runs now.
   */
  pick(act: LinkedAct): boolean {
    const view = this.#view();
    if (asksFirst(act)) {
      this.open = true;
      this.asker.ask(this.#question(view, act));
      return true;
    }
    switch (act) {
      case "copy":
        this.#copy(view.sha);
        return false;
      case "pull":
        away(view.pullUrl);
        return false;
      case "changes":
        away(view.reviewUrl);
        return false;
      case "open":
        away(view.url);
        return false;
      default:
        return unhandled("linked act", act);
    }
  }

  /** The menu closes: a question standing in it is put away with it. */
  close(): void {
    this.asker.dismiss();
    this.open = false;
  }

  /** An act that asks first, as its question: what it does and who does it, then the act, sent as the person's words to the session that made the thing. */
  #question(view: LinkedView, act: AskedAct): AskFirstRequest {
    const label = actLabel(view, act);
    return {
      title: linkedWords.ask.question(label, view.title),
      body: linkedWords.ask[act](this.makerName),
      cancelLabel: linkedWords.ask.cancel,
      confirmLabel: label,
      icon: ACT_GLYPHS[act],
      pendingLabel: linkedWords.ask.sending,
      run: () => {
        const maker = this.#maker();
        const machineId = boardStore.instanceIndex.byId.get(maker)?.machineId;
        if (!machineId) {
          throw new Error(linkedWords.notSent(linkedWords.noMaker));
        }
        submitCommand(maker, machineId, {
          kind: "send",
          intent: {
            text: linkedWords.told[act](markdownLink(view.title, view.href)),
          },
        });
        this.said = { words: linkedWords.sent(this.makerName), failed: false };
        return Promise.resolve();
      },
    };
  }

  #copy(sha: string | null): void {
    if (!sha) {
      return;
    }
    copyToClipboard(linkedWords.act.copy, sha).then((copied) => {
      this.said = copied
        ? null
        : { words: copyRefused(linkedWords.act.copy), failed: true };
    });
  }
}

/** An act that leaves for a page of the thing's place, in a tab of its own. */
function away(url: string | null): void {
  if (url) {
    window.open(url, "_blank", "noopener");
  }
}
