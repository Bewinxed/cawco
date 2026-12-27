/**
 * What the page says to the pane: each message the overlay posts from the
 * page's own origin (wire.ts), answered by the engine that owns what it
 * changes.
 */

import { CARD_WRITE, CARD_WRITE_AT } from "@cawco/core/card-writing";
import { previewMode } from "@cawco/core/comments/model";
import { detach } from "@cawco/core/detach";
import { ASK_MESSAGES } from "@cawco/core/element-asks";
import { pageSaid } from "@cawco/core/page-wire";
import {
  PAGE_POINTED_MESSAGE,
  PAGE_TOUCHED_MESSAGE,
  PREVIEW_LOCKED_MESSAGE,
} from "@cawco/core/preview/routes";
import { answersOf, STORY_ANSWER } from "@cawco/core/stage";
import {
  STAGE_DIALS_WRITTEN,
  STAGE_DIFFERENCES,
  STAGE_FAULT,
  STAGE_LAID,
  STAGE_REACHED,
  STAGE_SCROLLED,
  STAGE_SOURCED,
  STAGE_TIME,
  stageDialsWrittenOf,
  stageDifferencesOf,
  stageFaultOf,
  stageLaidOf,
  stageLeftOut,
  stageReachedOf,
  stageScrolledOf,
  stageSourcedOf,
  stageTimeOf,
} from "@cawco/core/stage-graph";
import {
  TUNE_CHECKED,
  TUNE_CHECKING,
  TUNE_GRIP,
  TUNE_PREVIEWED,
  TUNE_READING,
  TUNE_SELECTED,
} from "@cawco/core/stage-tune";
import { graphWords } from "@cawco/core/words/graph";
import { parkedWords } from "@cawco/core/words/parked";
import { sheetWords } from "@cawco/core/words/sheet";
import { lastInput } from "#lib/components/ui/fluid-tabs/last-input.js";
import { framePressed } from "#lib/components/ui/frame-press.svelte.js";
import { pressedIn } from "#lib/platform/frame-press.js";
import { heardInput } from "#lib/platform/reload.svelte.js";
import type { TuneSession } from "../graph/tune/tune-session.svelte";
import { runShellShortcut } from "../shell-shortcut";
import type { CardWritings } from "./card-writing.svelte";
import type { ChangeTour } from "./change-tour.svelte";
import type { CommentKit } from "./comment-kit.svelte";
import { downIn } from "./frame-down";
import { FrameLinks } from "./frame-links.svelte";
import type { PageHead } from "./page-head.svelte";
import type { PaneDoc } from "./pane-doc.svelte";
import type { PaneGraph } from "./pane-graph.svelte";
import type { PaneKeys } from "./pane-keys.svelte";
import type { PaneMode } from "./pane-mode.svelte";
import type { PaneNotice } from "./pane-notice.svelte";
import type { PaneQuestions } from "./pane-questions.svelte";
import type { PaneSheet } from "./pane-sheet.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import type { PinComposer } from "./pin-composer.svelte";
import type { PinHover } from "./pin-hover.svelte";
import type { PinThread } from "./pin-thread.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";
import type { PreviewReach } from "./preview-reach.svelte";
import { keepsTyped } from "./typed-words";
import {
  type PageMessage,
  pageMessage,
  previewCompose,
  previewPickPlace,
  previewPinId,
  previewSheet,
  previewShortcut,
  previewTitle,
  previewUrl,
  SHEET_BOUNDS,
  SHORTCUT_MESSAGE,
} from "./wire";

/** The page's words on the comment being written ({@link PageWire.heardComposer}). */
export type ComposerMessage = PageMessage & {
  type: "cawco:compose" | "cawco:compose-at" | "cawco:comment-placed";
};
const COMPOSER_MESSAGES: readonly string[] = [
  "cawco:compose",
  "cawco:compose-at",
  "cawco:comment-placed",
] satisfies ComposerMessage["type"][];
export const isComposerMessage = (
  message: PageMessage
): message is ComposerMessage => COMPOSER_MESSAGES.includes(message.type);
export interface PageWireDeps {
  /** A decision card's words, written over its page. */
  readonly cardWritings: CardWritings;
  readonly changeTour: ChangeTour;
  readonly commentKit: CommentKit;
  readonly instanceId: () => string;
  readonly onScreen: () => boolean;
  /** How the head stands over the page. */
  readonly pageHead: PageHead;
  readonly paneDoc: PaneDoc;
  /** What a design graph's page draws from. */
  readonly paneGraph: PaneGraph;
  readonly paneKeys: PaneKeys;
  readonly paneMode: PaneMode;
  readonly paneNotice: PaneNotice;
  /** The questions agents ask on the page's elements: where each stands, its pictures. */
  readonly paneQuestions: PaneQuestions;
  readonly paneSheet: PaneSheet;
  readonly paneSubject: PaneSubject;
  readonly pinComposer: PinComposer;
  readonly pinHover: PinHover;
  readonly pinThread: PinThread;
  readonly previewFrame: PreviewFrame;
  readonly previewReach: PreviewReach;
  /** Tune on the page: the element chosen, drawn, kept and checked. */
  readonly tune: TuneSession;
}

export class PageWire {
  readonly #deps: PageWireDeps;

  /** The page's links, as its program names them (a page's only; none for one with no program): their faces said, and an ask to open one answered. */
  readonly links: FrameLinks;

  /** Presses the page heard (`cawco:press`): each closes the title's tooltip, a press on the page being outside it. */
  presses = $state(0);

  constructor(deps: PageWireDeps) {
    this.#deps = deps;
    this.links = new FrameLinks(
      deps.previewFrame.post,
      deps.instanceId,
      () => {
        const { artifact } = deps.paneSubject;
        return artifact?.kind === "page" ? artifact.id : null;
      },
      deps.paneSubject.fleet.links
    );
  }

  /** What the stage's readers drop from `message` for being past their bounds (core `stageLeftOut`), said on the pane's line. */
  readonly #sayLeftOut = (message: { type: string }) => {
    const left = stageLeftOut(message.type, message);
    if (left) {
      this.#deps.paneNotice.say({
        again: null,
        message: graphWords.leftOut(left),
      });
    }
  };

  /**
   * The page's word on the comment being written: a press (or a radial's
   * Comment on ink) opened its composer, where its pill stands, and its
   * word on where it stands once it is sent. The pane's page says it through `receive`, a
   * canvas's through its stage (CanvasStages, `SlotActions.composer`).
   */
  heardComposer = (message: ComposerMessage) => {
    const { commentKit, pinComposer, pinHover, pinThread } = this.#deps;
    switch (message.type) {
      case "cawco:compose": {
        // A press on the page (or a radial's Comment) opened a comment's composer: nothing is written yet.
        const said = previewCompose(message);
        if (!said) {
          return;
        }
        if (pinThread.openPin) {
          pinThread.closeCard();
        }
        commentKit.loadKit();
        pinHover.drop();
        // The press was the page's, which the host never hears: the page's last input is it.
        lastInput.current = message.via === "key" ? "key" : "pointer";
        pinComposer.opened(said, message);
        break;
      }
      case "cawco:compose-at":
        pinComposer.heardAt(message);
        break;
      case "cawco:comment-placed":
        pinComposer.heardPlace(message);
        break;
    }
  };

  /**
   * The design's live story answered its pick (core `STORY_ANSWER`): kept
   * as the head's Pick keeps a direction, once the browser says the person
   * pressed in the page (platform/frame-press.ts), and only while the panel
   * still holds that design and its directions name the value.
   */
  readonly #answered = async (event: MessageEvent) => {
    const { paneDoc, paneNotice, paneSheet, previewFrame } = this.#deps;
    const said = pageSaid(event.data);
    const design = paneSheet.graph?.artifactId;
    const pressed = await pressedIn(previewFrame.iframe, event);
    const now = paneSheet.graph;
    if (
      said?.type !== STORY_ANSWER ||
      now?.artifactId !== design ||
      !answersOf(now?.spec.directions).includes(said.value) ||
      paneSheet.keptPick === said.value
    ) {
      return;
    }
    const refused = pressed
      ? paneDoc.doc?.keep("picked", said.value)
      : parkedWords.notKept(parkedWords.pressUnseen);
    if (refused) {
      paneNotice.say({ message: refused, again: null });
    }
  };

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one validated dispatch for the overlay's wire protocol.
  receive = (event: MessageEvent) => {
    const {
      changeTour,
      paneDoc,
      paneKeys,
      paneMode,
      paneNotice,
      paneSheet,
      paneSubject,
      pinComposer,
      pinHover,
      pinThread,
      previewFrame,
      previewReach,
    } = this.#deps;
    // The proxy's own page in the frame, from whatever origin answered
    // the frame's load (frame-down.ts): heard by its window alone.
    const down = downIn(event, previewFrame.iframe);
    if (down) {
      previewFrame.heard();
      previewFrame.heardDown(down);
      return;
    }
    // The page's own frame, from its own origin: nothing else is heard.
    if (
      !previewReach.paneOrigin ||
      event.source !== previewFrame.iframe?.contentWindow ||
      event.origin !== previewReach.paneOrigin
    ) {
      return;
    }
    // What is typed on the page is kept on this device (typed-words.ts): asked before the page says anything.
    if (
      previewReach.load &&
      paneSubject.artifactId &&
      keepsTyped(event, paneSubject.artifactId, previewReach.load)
    ) {
      previewFrame.heard();
      return;
    }
    previewFrame.heard();
    if (event.data?.type === PAGE_TOUCHED_MESSAGE) {
      heardInput();
      return;
    }
    if (event.data?.type === PAGE_POINTED_MESSAGE) {
      paneKeys.pointed();
      return;
    }
    if (event.data?.type === PREVIEW_LOCKED_MESSAGE) {
      previewFrame.turnedAway();
      return;
    }
    // A reference in a decision page's words, its Canvas's Open to draw,
    // its Preview's Open full: opened only when the page links to it.
    if (this.links.heard(event.data)) {
      return;
    }
    const ask = previewPickPlace(event.data);
    if (ask !== null) {
      previewFrame.askedPick(ask);
      return;
    }
    const message = pageMessage(event.data);
    if (!message) {
      return;
    }
    switch (message.type) {
      case "cawco:ready":
      case "cawco:navigated": {
        const at = previewUrl(message.url, previewReach.paneOrigin);
        if (!at) {
          return;
        }
        previewFrame.answered();
        if (message.type === "cawco:ready" && previewFrame.lacksKey(message)) {
          return;
        }
        const parsed = new URL(at);
        previewReach.keepAt(parsed);
        if (paneSubject.preview) {
          paneSubject.preview.title = previewTitle(message.title) ?? "";
        }
        // Drawn but not yet greeted: greeted now, so it stands in the
        // dashboard's theme and place before the cover lifts; its answer
        // (greeted) is the ready that shows it.
        if (message.type === "cawco:ready" && message.greeted !== true) {
          previewFrame.announce();
          break;
        }
        if (message.type === "cawco:ready") {
          previewFrame.ready(event.origin);
          // A new page holds no drawing: the design graph reaches its state again.
          paneSheet.link?.loaded();
          this.#deps.paneGraph.loaded();
          // Nor anything Tune chose on the last one, but what waits to be kept.
          this.#deps.tune.loaded(paneSubject.artifact?.id ?? null);
          previewFrame.letIn();
          if (paneNotice.failure?.again === "reload") {
            paneNotice.say(null);
          }
          // A page loaded again holds no comment being written.
          pinComposer.composing = null;
          this.#deps.cardWritings.over();
          // It has heard no mode yet: it stands still until it says so.
          paneMode.heard(null);
          paneMode.setMode(paneMode.mode, paneMode.placing);
          if (!paneMode.pinsShown) {
            paneMode.showPins(false);
          }
          // A new page follows the questions asked on it again.
          this.#deps.paneQuestions.loaded();
          pinComposer.restoreDraft();
          if (pinThread.openPin) {
            previewFrame.post({
              type: "cawco:track-pin",
              id: pinThread.openPin,
            });
          }
          previewFrame.post({
            type: "cawco:pin-marks",
            live: [...pinThread.live],
            unread: [...pinThread.unread],
          });
          if (!this.#deps.onScreen()) {
            // Loaded while its tab is off screen: held from the start.
            previewFrame.post({ type: "cawco:hold" });
          }
        }
        break;
      }
      case "cawco:mode-heard":
        paneMode.heard(previewMode(message.mode));
        break;
      case "cawco:held":
        previewFrame.heardHeld(message);
        break;
      case "cawco:captured":
        previewFrame.heardCaptured(message);
        break;
      case "cawco:pin-open": {
        const id = previewPinId(message.id);
        if (!id) {
          return;
        }
        // A tap in Comment mode opens a pin in place of `cawco:press`.
        framePressed();
        paneMode.placedAgain(id);
        pinThread.openCard(id, message.via === "key" ? "key" : "pointer");
        break;
      }
      case "cawco:compose":
      case "cawco:compose-at":
      case "cawco:comment-placed":
        if (isComposerMessage(message)) {
          if (message.type === "cawco:compose") {
            framePressed();
          }
          this.heardComposer(message);
        }
        break;
      case CARD_WRITE:
      case CARD_WRITE_AT:
        this.#deps.cardWritings.heard(message, event);
        break;
      case "cawco:pin-chain":
        pinThread.heardChain(message);
        break;
      case "cawco:peek":
        pinHover.heard(message);
        break;
      case "cawco:change-stops":
        changeTour.heardStops(message);
        break;
      // The page's own foot bar over the viewport's foot (its Send): Changed since you looked stands above it.
      case "cawco:page-foot":
        changeTour.heardFoot(message);
        break;
      // What stands at the page's top, under the head.
      case "cawco:page-head":
        this.#deps.pageHead.heard(message);
        break;
      case "cawco:change-pressed":
        changeTour.changePressed(message.anchor);
        break;
      case "cawco:pins-unplaced":
        paneDoc.heardUnplaced(message);
        break;
      case "cawco:files-moved":
        paneDoc.heardFilesMoved(message);
        break;
      case "cawco:sync":
        paneDoc.pageLink.heard(message);
        break;
      case "cawco:press":
        // A press on the page, outside the composer: the outside-press rule,
        // heard from the page's own process. A thread stays: it closes by its
        // Close or Esc alone.
        pinComposer.cancelComposer();
        this.#deps.cardWritings.leave();
        this.presses += 1;
        framePressed();
        break;
      case "cawco:pin-at":
        pinThread.heardPinAt(message);
        break;
      case ASK_MESSAGES.at:
        this.#deps.paneQuestions.heardAt(message);
        break;
      case ASK_MESSAGES.pictures:
        this.#deps.paneQuestions.heardPictures(message);
        break;
      case "cawco:key":
        paneKeys.heardKey(message);
        break;
      case SHORTCUT_MESSAGE: {
        // A shell combo the page left unhandled: the shell's, as from its own keys.
        const name = previewShortcut(message);
        if (name) {
          runShellShortcut(name);
        }
        break;
      }
      case "cawco:error":
        previewFrame.heardError(message);
        break;
      case "cawco:resolved":
        if (paneNotice.failure && paneNotice.failure.again === null) {
          paneNotice.say(null);
        }
        break;
      case "cawco:sheet": {
        // A sheet's page said its stories and props: the design graph's model, and the props on its Dials card.
        const said = previewSheet(message.sheet);
        if (said) {
          paneSheet.link?.heardSheet(said.sheet);
          const told = [
            ...(said.cut.length > 0
              ? [
                  sheetWords.sheetCut(
                    said.cut
                      .map((one) =>
                        sheetWords.sheetCutOf(one.kept, one.of, one.what)
                      )
                      .join(", ")
                  ),
                ]
              : []),
            ...(said.longNames > 0
              ? [sheetWords.namesCut(said.longNames, SHEET_BOUNDS.name)]
              : []),
          ];
          if (told.length > 0) {
            paneNotice.say({ message: told.join(" "), again: null });
          }
        }
        break;
      }
      case STAGE_REACHED: {
        // The stage reached the state the design graph asked for.
        this.#sayLeftOut(message);
        const said = stageReachedOf(message);
        if (said && paneSheet.link) {
          paneSheet.link.reached = said;
        }
        break;
      }
      case STAGE_LAID: {
        // The stage laid its drawing out: the design graph's split gives it what it needs.
        const said = stageLaidOf(message);
        if (said && paneSheet.link) {
          paneSheet.link.heardLaid(said);
        }
        break;
      }
      case STAGE_SCROLLED: {
        // Which way the person scrolled the drawing's page: the tools over its foot step aside going down, and a tap brings them back as it does an iOS toolbar.
        const said = stageScrolledOf(message);
        if (said && paneSheet.link) {
          paneSheet.link.scrolledDown = said.down;
        }
        break;
      }
      case STAGE_SOURCED: {
        // The design graph's page draws from its live stage now, or it didn't come.
        const said = stageSourcedOf(message);
        if (said) {
          this.#deps.paneGraph.heard(said);
        }
        break;
      }
      case STORY_ANSWER:
        detach(this.#answered(event), "hear a story's answer");
        break;
      case STAGE_FAULT: {
        // The component threw as it mounted: the page says so in the stage.
        this.#sayLeftOut(message);
        const said = stageFaultOf(message);
        if (said && paneSheet.link) {
          paneSheet.link.fault = said;
        }
        break;
      }
      case STAGE_DIFFERENCES: {
        // What differs from the state the design graph compares with: its lines at the stage's head.
        this.#sayLeftOut(message);
        const said = stageDifferencesOf(message);
        if (said && paneSheet.link) {
          paneSheet.link.heardDifferences(said);
        }
        break;
      }
      case STAGE_TIME: {
        // The move's clock: the Animation face's playhead runs from it.
        const said = stageTimeOf(message);
        if (said && paneSheet.link) {
          paneSheet.link.heardTime(said);
        }
        break;
      }
      case TUNE_READING:
      case TUNE_SELECTED:
      case TUNE_PREVIEWED:
      case TUNE_CHECKING:
      case TUNE_CHECKED:
      case TUNE_GRIP:
        // Tune: each read by its own reader (core stage-tune.ts), the page being untrusted.
        this.#deps.tune.heard(message);
        break;
      case STAGE_DIALS_WRITTEN: {
        // The agent's dials as written, read off the drawing: the Dials face stands on them.
        this.#sayLeftOut(message);
        const said = stageDialsWrittenOf(message);
        if (said && paneSheet.link) {
          paneSheet.link.dialsWritten = said.values;
        }
        break;
      }
    }
  };
}
