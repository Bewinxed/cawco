/**
 * The comment being written: its composer beside the pill the press put down, its draft kept per artifact, and the page's answer to Comment.
 */

import { DRAFT_PIN } from "@cawco/core/comments/made-view";
import type { CommentTarget, Pin, Said } from "@cawco/core/comments/model";
import type { FrameSays } from "@cawco/core/page-wire";
import { previewWords } from "@cawco/core/words/preview";
import { z } from "zod";
import {
  ComposeTargetSchema,
  DraftPlaceSchema,
} from "#lib/cawco/stored-shapes.js";
import { readJson, unstore } from "#lib/platform/storage.js";
import type { DraftKeeping } from "../draft-keeping";
import type { DraftPlace } from "../draft-store";
import { pressOutside } from "../press-outside";
import type { DraftContent } from "../transcript/composer-draft.svelte";
import type { CommentKit } from "./comment-kit.svelte";
import { saidIn } from "./comment-kit.svelte";
import { NEXT_COMMENT } from "./comment-rows";
import type { PaneCanvas } from "./pane-canvas.svelte";
import type { PaneDoc } from "./pane-doc.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";
import { type ComposeTarget, type PreviewPinAt, previewPinAt } from "./wire";

/** Where every tab's next comment on artifact `id` stood, in one record, before each tab's draft held its own (draft-store `DraftPlace`). */
const sharedPlace = (id: string) => `cawco-comment-draft:${id}`;

/** The place every tab shared, moved to the draft that holds the words it was for: let go only once it is stored there. */
function takeSharedPlace(
  keeping: DraftKeeping<DraftContent>,
  artifactId: string
) {
  const key = sharedPlace(artifactId);
  const place = readJson(key, DraftPlaceSchema.nullable(), null);
  if (place) {
    keeping.stand(place);
    keeping.write().then(
      () => unstore("local", key),
      () => {
        // Not stored: it stands where it was, for the next load.
      }
    );
  }
}

/** Where the page says the comment being written stands (core `CommentTarget`): what of it the pane reads; the hub checks the rest as it takes the comment. */
const PlaceSchema = ComposeTargetSchema.and(
  z.object({
    ink: z.string().optional(),
    point: z.object({ x: z.number(), y: z.number() }).optional(),
    title: z.string().optional(),
  })
);
export interface PinComposerDeps {
  readonly commentKit: CommentKit;
  readonly markFocused: (id: string) => void;
  readonly paneCanvas: PaneCanvas;
  readonly paneDoc: PaneDoc;
  readonly paneSubject: PaneSubject;
  readonly previewFrame: PreviewFrame;
}
export class PinComposer {
  readonly #deps: PinComposerDeps;

  /**
   * The comment being written: what the press may stand on (innermost
   * first, out to the whole page), the one chosen, where its hollow pill
   * stands, and its words on their way. Nothing is written until Comment.
   */
  composing = $state<{
    at: PreviewPinAt | null;
    chain: ComposeTarget[];
    chosen: number;
    error: string;
    sending: boolean;
  } | null>(null);

  /** The composer's float, whose outside presses close it. */
  composerFloat = $state<HTMLElement>();

  /** The comment being written was asked for the whole page from the rail's + (its composer then hangs from the rail's glass beside the page). */
  composingPage = $state(false);

  /**
   * To the page the comment being written stands on: a canvas's is its
   * stage's frame (canvas/stage.svelte.ts), which the pane's own frame
   * never is; any other page's, the pane's.
   */
  post = (message: FrameSays) => {
    if (this.#deps.paneSubject.isCanvas) {
      this.#deps.paneCanvas.stage?.post(message);
    } else {
      this.#deps.previewFrame.post(message);
    }
  };

  /**
   * The composer closes with nothing written (Esc, a press outside it, a
   * mode switch, a thread opened). Holding words or chips, it is parked
   * (The Work Outlives Its Surface Rule): its hollow pill stays at its
   * target saying it holds a draft, and one press on it opens the composer
   * again with them; its words and chips stay as the next comment's draft,
   * an upload in flight going on. Empty, its pill goes.
   */
  cancelComposer = () => {
    if (!this.composing) {
      return;
    }
    this.composing = null;
    if (this.#deps.commentKit.nextDraft?.hasContent) {
      this.post({ type: "cawco:compose-park" });
      const place = this.#keeping?.place;
      this.keepDraftAt(place ? { ...place, parked: true } : null);
    } else {
      this.post({ type: "cawco:compose-cancel" });
      this.keepDraftAt(null);
    }
  };

  /** What keeps the next comment's draft, its words and where they stand; null until the kit is here. */
  get #keeping() {
    return this.#deps.commentKit.drafts?.keeping(NEXT_COMMENT) ?? null;
  }

  constructor(deps: PinComposerDeps) {
    this.#deps = deps;
    // The words went back to the tab they were taken from: their pill goes too.
    deps.commentKit.onback = (key) => {
      if (key === NEXT_COMMENT) {
        this.composing = null;
        this.post({ type: "cawco:compose-cancel" });
      }
    };
    $effect(() => {
      if (!this.composing) {
        this.composingPage = false;
      }
    });
    // A press anywhere in the dashboard outside the composer closes it; one in a
    // modal layer or a menu (its target chip's) is that layer's.
    $effect(() => {
      const float = this.composerFloat;
      if (!float) {
        return;
      }
      return pressOutside(float, (event) => {
        if (!(
          event.target instanceof Element &&
          event.target.closest(
            "[aria-modal='true'], dialog[open], [role='menu']"
          )
        )) {
          this.cancelComposer();
        }
      });
    });
  }

  keepDraftAt(next: DraftPlace | null) {
    this.#deps.commentKit.withDrafts((drafts) =>
      drafts.keeping(NEXT_COMMENT)?.stand(next)
    );
  }

  /** What the page said of a draft it opened (`cawco:compose`): kept, open. */
  keepComposed(
    said: { chain: ComposeTarget[]; chosen: number },
    message: Record<string, unknown>
  ) {
    const target = said.chain[said.chosen];
    if (!target) {
      return;
    }
    const { point } = message;
    this.keepDraftAt({
      target,
      parked: false,
      ...(typeof point === "object" &&
      point !== null &&
      "x" in point &&
      typeof point.x === "number" &&
      "y" in point &&
      typeof point.y === "number"
        ? { point: { x: point.x, y: point.y } }
        : {}),
      ...(typeof message.inkId === "string" ? { inkId: message.inkId } : {}),
    });
  }

  /**
   * A page loaded, or loaded again under his hands: the draft kept for it
   * comes back at its target, parked or open as it was, once per load. One a
   * gone tab left comes back parked: its pill says it is there, and opens it.
   */
  restoreDraft() {
    const { artifactId } = this.#deps.paneSubject;
    if (!artifactId) {
      return;
    }
    this.#deps.commentKit.withDrafts((drafts) => {
      const keeping = drafts.keeping(NEXT_COMMENT);
      keeping?.opened.then(() => {
        if (this.#deps.paneSubject.artifactId === artifactId) {
          this.#comeBack(keeping, artifactId);
        }
      });
    });
  }

  #comeBack(keeping: DraftKeeping<DraftContent>, artifactId: string) {
    if (keeping.place === undefined && keeping.held) {
      takeSharedPlace(keeping, artifactId);
    }
    const { place } = keeping;
    if (!place || this.composing) {
      return;
    }
    this.#deps.previewFrame.post({
      type: "cawco:compose-restore",
      target: { ...place.target, point: place.point, inkId: place.inkId },
      parked: place.parked,
    });
  }

  /**
   * The draft put away while the page draws it nowhere (its element gone,
   * hidden, or another state's: overlay pins.ts `draftOff`), as the row it
   * takes in the Comments list, where a comment whose element is gone
   * stands; null while its pill stands on the page, its composer is open,
   * or there is none.
   */
  readonly strayDraft = $derived.by((): Pin | null => {
    const away = this.#deps.paneDoc.pageUnplaced[DRAFT_PIN];
    const draft = this.#deps.commentKit.nextDraft;
    if (
      !(away && draft?.hasContent && this.#keeping?.place) ||
      this.composing
    ) {
      return null;
    }
    return {
      anchor: { element: DRAFT_PIN },
      at: away.at,
      by: "person",
      elements: [],
      id: DRAFT_PIN,
      kind: "comment",
      movedAt: away.at,
      number: 0,
      thread: [{ id: DRAFT_PIN, by: "person", at: away.at, text: draft.text }],
    };
  });

  /** The stray draft's row pressed: its composer opens again with what it held ({@link strayDraft}). */
  openStray = () => this.post({ type: "cawco:compose-open" });

  /** What the person sent, until the page says where it stands. */
  #sent: Said | null = null;

  /** Comment: the page is asked where the comment stands, and the pane writes it there ({@link heardPlace}); `held`, kept to send with the others (core `ThreadEntry.held`). */
  comment(text: string, held = false) {
    if (!(this.composing && this.#deps.commentKit.nextDraft)) {
      return;
    }
    this.#sent = { ...saidIn(this.#deps.commentKit.nextDraft, text), held };
    this.composing.error = "";
    this.composing.sending = true;
    this.post({ type: "cawco:comment-place" });
  }

  /** The page's word on where the comment sent stands: written there, the composer goes; else the words are back in it with why. */
  heardPlace(message: Record<string, unknown>) {
    const said = this.#sent;
    this.#sent = null;
    // The page's word alone writes nothing: only what the person sent just now.
    if (!said) {
      return;
    }
    const pin = this.#written(message, said);
    if (typeof pin === "string") {
      this.#notWritten(pin);
      return;
    }
    // Written, whether or not its composer still stands: an Esc that came
    // before the page's answer closed the composer, not the comment.
    this.post({ type: "cawco:commented", pin });
    this.composing = null;
    this.keepDraftAt(null);
    // The newest comment is the one J and K step from.
    this.#deps.markFocused(pin.id);
    this.#deps.commentKit.drafts?.discard(NEXT_COMMENT);
  }

  /** `said` written where the page says it stands: its pin, or why it wasn't kept. */
  #written(message: Record<string, unknown>, said: Said): Pin | string {
    if (typeof message.error === "string") {
      return message.error;
    }
    const place = PlaceSchema.safeParse(message.target);
    if (!place.success) {
      return previewWords.commentNotKept;
    }
    return (
      this.#deps.paneDoc.doc?.comment(place.data as CommentTarget, said) ??
      previewWords.lostComments.comment
    );
  }

  /** The words sent back in the composer, `why` under them. */
  #notWritten(why: string) {
    const draft = this.#deps.commentKit.nextDraft;
    if (!(this.composing && draft)) {
      return;
    }
    if (draft.unsent) {
      draft.fill(draft.unsent);
      draft.settle();
    }
    this.composing.sending = false;
    this.composing.error = why;
  }

  /** The page opened a comment's composer (`cawco:compose`): nothing is written yet. */
  opened(
    said: { chain: ComposeTarget[]; chosen: number },
    message: Record<string, unknown>
  ) {
    this.composing = {
      at: this.composing?.at ?? null,
      chain: said.chain,
      chosen: said.chosen,
      error: "",
      sending: false,
    };
    this.keepComposed(said, message);
  }

  /** The page said where the composer's pill stands (`cawco:compose-at`). */
  heardAt(message: Record<string, unknown>) {
    if (this.composing) {
      this.composing.at = previewPinAt(message);
    }
  }
}
