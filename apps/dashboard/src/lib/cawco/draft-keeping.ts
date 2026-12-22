/**
 * One composer's draft kept in one box, for as long as its surface holds it:
 * what every field that writes for the composer's store does (draft-store.ts),
 * whichever draws it (transcript/keep-draft.svelte.ts, a conversation's and
 * New Session's; preview/comment-drafts.svelte.ts, a comment's and a reply's).
 *
 * Read back once, then written as it changes, at most every 250ms, and at
 * once when the page is put away, a reload this tab does itself is about to
 * run (`keepsDrafts`), or the surface goes. Nothing is written until the
 * read has landed: the empty draft a surface starts with must not replace
 * the stored one. Words typed while the read was in flight are the newer
 * ones, and stand.
 *
 * Each tab keeps its own (kept-drafts.ts). Where it has none, the draft a
 * gone tab left there is in the field at once, never waiting to hear from
 * the other tabs; should its tab be open after all, slow to say so or back
 * from a reload, the words go back to it, unless they were changed here.
 */
import { detach } from "@cawco/core/detach";
import { on } from "svelte/events";
import {
  type DraftPlace,
  giveDraftBack,
  openDraft,
  saveDraft,
} from "./draft-store";
import { keepsDrafts } from "./reload.svelte";
import { onHere, onTaken } from "./tabs";
import type { DraftContent } from "./transcript/composer-draft.svelte";

/** At most this often a draft is written, ms. */
const WRITE_MS = 250;

const EMPTY: DraftContent = {
  text: "",
  images: [],
  texts: [],
  files: [],
  canvas: null,
};

/** The draft as its surface holds it (ComposerDraft). */
interface Held {
  fill: (content: DraftContent) => void;
  readonly hasContent: boolean;
  readonly keep: DraftContent;
}

export class DraftKeeping {
  readonly #box: string;
  readonly #draft: Held;
  readonly #onback: () => void;
  readonly #offs: (() => void)[];
  /** Changes are written only once the read has landed (`kept`), and until the surface goes (`stopped`). */
  #phase: "kept" | "reading" | "stopped" = "reading";
  /** Where the words stand on their page, a comment's: null for nowhere, undefined where the box never said. */
  place: DraftPlace | null | undefined;
  /** The words came from the box: this tab's own, or a gone tab's. */
  held = false;
  /** The tab the draft was taken from, and the draft as it came: the same still, it goes back when that tab turns up. */
  #taken: { as: string; from?: string } | null = null;
  /** The draft as it should be stored, waiting for the next write: taken as it changed, since a teardown reads state as it stood before the change that ended it. */
  #unwritten: DraftContent | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The read has landed, or failed. */
  readonly opened: Promise<void>;

  constructor(
    draft: Held,
    box: string,
    {
      offers = () => true,
      onback = () => undefined,
      was,
    }: {
      /** Whether a draft a gone tab left in the box is one for this surface as it opens. */
      offers?: () => boolean;
      /** The words left the field for the tab they were taken from. */
      onback?: () => void;
      /** The key this tab kept the draft under before the box was one for every tab. */
      was?: string | null;
    } = {}
  ) {
    this.#box = box;
    this.#draft = draft;
    this.#onback = onback;
    this.opened = this.#open(offers, was);
    this.#offs = [
      // The page put away, which a reload and a navigation away pass through
      // as well as iOS putting a Home Screen app in the background, where it
      // may close the app with no pagehide.
      on(document, "visibilitychange", () => {
        if (document.hidden) {
          detach(this.write(), "write");
        }
      }),
      on(window, "pagehide", () => detach(this.write(), "write")),
      keepsDrafts(() => this.write()),
      onHere((tab) => {
        if (this.#taken?.from === tab) {
          this.#letGo(() => giveDraftBack(box));
        }
      }),
      onTaken(() => {
        this.changed();
        detach(this.write(), "write");
      }),
    ];
  }

  async #open(offers: () => boolean, was?: string | null): Promise<void> {
    let found: Awaited<ReturnType<typeof openDraft>>;
    try {
      found = await openDraft(
        this.#box,
        () =>
          !(this.#phase === "stopped" || this.#draft.hasContent) && offers(),
        was
      );
    } catch {
      // No database: drafts do not start, so nothing is ever written.
      return;
    }
    if (this.#phase === "stopped") {
      return;
    }
    this.#phase = "kept";
    // Chosen while the read was in flight, the place is the newer one too.
    const chosen = this.place;
    if (found && !this.#draft.hasContent) {
      this.#draft.fill(found.content);
      const { own, place } = found;
      // Another tab's composer was open there: here its pill says it waits.
      this.place =
        chosen ?? (own || !place ? place : { ...place, parked: true });
      this.held = true;
      this.#taken = { as: this.#said(), from: found.from };
      detach(this.#letGoUnless(found.mine), "letGoUnless");
    }
    if (chosen || !this.held) {
      this.changed();
    }
  }

  /** The draft in one text, for whether it is still as it came. */
  #said(): string {
    return JSON.stringify(this.#draft.keep);
  }

  /** The words are another tab's after all: they leave the field as they came, `end` ending this tab's copy. Changed here since, they stay. */
  #letGo(end: () => Promise<void>): void {
    const same = this.#taken?.as === this.#said();
    this.#taken = null;
    if (!same || this.#phase === "stopped") {
      return;
    }
    this.#draft.fill({ ...EMPTY });
    this.place = null;
    this.#rest();
    detach(end(), "letGo");
    this.#onback();
  }

  /** Another tab may have taken them first. */
  async #letGoUnless(mine: Promise<boolean>) {
    if (!(await mine)) {
      this.#letGo(() => saveDraft(this.#box, EMPTY));
    }
  }

  /** Nothing waits to be written. */
  #rest(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#unwritten = null;
  }

  /** The draft changed: written soon. */
  changed(): void {
    if (this.#phase !== "kept") {
      return;
    }
    this.#unwritten = this.#draft.keep;
    this.#timer ??= setTimeout(() => this.write(), WRITE_MS);
  }

  /** Where the words stand changed. */
  stand(place: DraftPlace | null): void {
    this.place = place;
    this.changed();
  }

  /** Writes what is waiting; resolves once it is stored. */
  write(): Promise<void> {
    const due = this.#unwritten;
    this.#rest();
    return due ? saveDraft(this.#box, due, this.place) : Promise.resolve();
  }

  /** The draft is done with (sent, or dismissed): its stored copy goes now. */
  end(): void {
    this.#rest();
    this.place &&= null;
    this.#taken = null;
    if (this.#phase === "kept") {
      detach(saveDraft(this.#box, EMPTY), "saveDraft");
    }
  }

  /** The surface goes: what waits is written, and the keeping ends. */
  stop(): void {
    detach(this.write(), "write");
    this.#phase = "stopped";
    for (const off of this.#offs) {
      off();
    }
  }
}
