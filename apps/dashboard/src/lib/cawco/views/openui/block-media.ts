/**
 * What an agent's block reads its pictures, clips, sounds, pages and picks
 * through (tsk-330, tsk-599), set by where the block is drawn:
 * - in a reply (TranscriptBlock), a file from the session's machine or its
 *   project's folder as the hub serves it (transcript/block-sources.ts),
 *   pictures opening in the dashboard's Lightbox, a Preview framing a page
 *   or a design artifact of the conversation, and each Pick's question as
 *   the session's asks hold it, answered as the composer answers it;
 * - once kept as a page (decisions/host/Host.svelte), each file the hub
 *   copied beside the page, pictures opening in the house's PhotoSwipe,
 *   and a Pick's options at rest, taking no press: its question was the
 *   conversation's.
 *
 * InlineBlock lays `still` and its block's name over what the reply gives:
 * a replaced block's clips, sounds, pages and designs stand as stills and
 * its Picks take no press, so a transcript of replaced blocks holds no live
 * player or frame; each Pick finds its question by the block's name.
 */

import type { ChoiceEntry } from "@cawco/core/choices";
import type { BlockPickRecord } from "@cawco/core/inline-blocks";
import type { ParkedDirection } from "@cawco/core/parked";
import type { ArtifactSummary } from "@cawco/core/protocol";
import { type Component, getContext, setContext } from "svelte";
import type { ServedFile } from "#lib/platform/hub-file.js";
import { fileAnswerOf } from "#lib/platform/hub-read.js";
import { heldFetch } from "#lib/platform/leaving.js";
import type { ToldShape } from "../../decisions/host/page.svelte.js";
import type { DesignDrawn } from "../../graph/design-drawing";
import type { ViewerShot } from "../../lightbox/photoswipe";
import type { Unopened } from "../../preview/page-source";

/** A design joined live (`BlockPages.join`): its pick written as the graph's head writes it, and let go. */
export interface JoinedDesign {
  destroy: () => void;
  /** Writes the graph's `picked`, as its head's Pick does; a sentence when it was not kept. */
  keep: (key: "picked", file: string) => string | null;
}

/**
 * What mounts one direction of a design where no stage serves its page (a
 * states fixture): its states file's story, the real component with its
 * args, as its build draws it (graph/DirectionDrawing in the product).
 */
export type DirectionDrawer = Component<{ direction: ParkedDirection }>;

/** A conversation's page and design artifacts, as a reply's Preview finds one by its name and frames it. */
interface BlockPages {
  /** Mounts one direction of a design where no stage serves it (a states fixture); the graph's own stage page when left out. */
  drawer?: DirectionDrawer;
  /** Follows `design` as a block draws it from its build (graph/design-drawing.ts): `heard` hears its media as they stand and as they move; returns its stop. */
  follow: (
    design: ArtifactSummary,
    heard: (drawn: DesignDrawn) => void
  ) => () => void;
  /** Where `page` is loaded from, with the origin its frame's words are heard from; or why it can't be. */
  frame: (
    page: ArtifactSummary
  ) => Promise<{ origin: string; src: string } | Unopened>;
  /** Joins a design's doc: `onChoices` hears its picks as they stand now and as they move. */
  join: (
    design: ArtifactSummary,
    onChoices: (choices: Record<string, ChoiceEntry>) => void
  ) => JoinedDesign;
  /** Its artifacts as read; undefined while they are read. */
  list: () => readonly ArtifactSummary[] | undefined;
  /** Opens `artifact` in the session's panel, on its design graph for a design; a sentence when it didn't open. */
  open: (artifact: ArtifactSummary) => Promise<string | null>;
  /** A name the list holds no artifact of: the list is read again, once per name. */
  seek: (name: string) => void;
  /**
   * Where the still the hub kept of one drawing of `artifact` (a design's
   * drawing by its states file, a page by its name), as block `block` (its
   * fence's program `source`) showed it when that version was written, is
   * served, in either scheme (core block-stills.ts): what a replaced
   * block stands as; null where none could be (a story's artifact it holds
   * no picture of).
   */
  still: (
    artifact: ArtifactSummary,
    block: string,
    source: string,
    file: string
  ) => { dark: string; light: string } | null;
  /** The shape a drawing of `design` said at rest, kept for the next drawing of the same stories, width and args. */
  tell: (design: ArtifactSummary, told: ToldShape) => void;
}

/** A Pick's question as the session holds it: its record once asked, and whether it waits now. */
export interface BlockPickState {
  /** Its ask still waits on the person: it takes a press. */
  open: boolean;
  /** Its question's record, whatever its state; null until the hub has asked it. */
  record: BlockPickRecord | null;
  /** Why the last answer sent from the block was not taken; null while none failed. */
  refused: string | null;
}

/** A reply's Picks: each answered as the composer answers a question. */
interface BlockPicks {
  /** Sends `labels` (each its option's asked label) as the answer to the Pick's open question; a sentence when there is none to answer. */
  answer: (block: string, pick: string, labels: string[]) => string | null;
  /** A Pick's question, by the block's name and the Pick's id. */
  of: (block: string, pick: string) => BlockPickState;
}

/** Where a block's media come from where it is drawn. */
export interface BlockSources {
  /** Opens `shots` full size, at `index`, in the house's viewer. */
  open: (shots: ViewerShot[], index: number) => void;
  /** A reply's pages: none where a Preview is the host's own (a kept block). */
  pages?: BlockPages;
  /** A reply's Picks: none where a Pick stands at rest (a kept block, a story with no session). */
  picks?: BlockPicks;
  /** Where `file` is served, and its read; null when it names none a block may show. */
  src: (file: string) => ServedFile | null;
}

/** A block's media sources, with whether the block was replaced. */
export interface BlockMedia extends BlockSources {
  /** The block's name, which its Picks' questions and its designs' stills are kept by; none on a kept page. */
  readonly block?: string;
  /** The block's program as its fence holds it, which its designs' stills are kept by; none on a kept page. */
  readonly source?: string;
  /** Replaced: clips, sounds, pages and designs stand as stills, nothing live, and its Picks take no press. */
  readonly still: boolean;
}

const SOURCES = Symbol("block-sources");
const MEDIA = Symbol("block-media");

/** The sources the blocks drawn under this component read (a transcript, a fixture). */
export const provideBlockSources = (sources: BlockSources): void => {
  setContext(SOURCES, sources);
};

export const blockSourcesHere = (): BlockSources | undefined =>
  getContext<BlockSources | undefined>(SOURCES);

/** The media a block's components read: InlineBlock's, the host page's. */
export const provideBlockMedia = (media: BlockMedia): void => {
  setContext(MEDIA, media);
};

/** Where nothing provides any: no file is shown, each says so where it would stand. */
const NONE: BlockMedia = {
  src: () => null,
  open: () => undefined,
  still: false,
};

export const blockMediaHere = (): BlockMedia =>
  getContext<BlockMedia | undefined>(MEDIA) ?? NONE;

/**
 * A file served at an address the page was handed rather than built from a
 * hub route (a kept page's file beside it, a story's stage), read as Eden's
 * client would hand its answer back (hub-read `fileAnswerOf`).
 */
export const fileAt = (href: string): ServedFile => ({
  href,
  ask: async () => await fileAnswerOf(await heldFetch(href)),
});

/** A file a block's piece names, as it draws it: its name, its caption, and where it is served (null: none it may show). */
export const namedFile = (
  media: BlockMedia,
  file: unknown,
  caption: unknown
): {
  caption: string;
  file: string;
  name: string;
  source: ServedFile | null;
} => {
  const named = String(file ?? "");
  return {
    file: named,
    name: named.split("/").at(-1) ?? named,
    caption: caption ? String(caption) : "",
    source: media.src(named),
  };
};

/**
 * The frame each clip last showed, as a picture, by its address: taken
 * while its block was live, it stands as the clip's still once the block
 * is replaced (BlockVideo).
 */
export const clipStills = new Map<string, string>();
