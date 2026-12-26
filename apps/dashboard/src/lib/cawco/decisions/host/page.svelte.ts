/**
 * What the host page knows beside its program: the person's picks and the
 * time of their last Send as the overlay's bridge hears them
 * (`window.cawco`), the files its Images show with their sizes, and the
 * artifacts its Canvas and Preview pieces show, as the hub served them
 * (hub decision-program.ts `programHost`, preview.ts `servePage`).
 */
import type { CardField, CardWriting } from "@cawco/core/card-writing";
import type { ChoiceEntry } from "@cawco/core/choices";
import { PICTURES_TAG, type PictureSize } from "@cawco/core/decisions-library";
import type { DecisionMedia, SaidShape, Scheme } from "@cawco/core/stage";
import { decisionsWords } from "@cawco/core/words/decisions";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import { getContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { z } from "zod";
import { MediaArtifactSchema } from "#lib/cawco/stored-shapes.js";
import type { RowDrawn } from "./row-drawn.js";
import { scheme } from "./scheme.svelte.js";

/**
 * Who hears a media well's real width (Well.svelte `picture`: its piece's
 * own width at 1 CSS px per px, null once it has none or is gone), by the
 * well's own key: the card it stands in and the page.
 */
export type MediaWidths = (key: object, width: number | null) => void;
/** The context a well finds its hearer under (Decisions, Decision and Option set it). */
export const MEDIA_WIDTHS = "decision-media-widths";

/**
 * What the page calls the pieces under it, read when drawn: a Decision sets
 * its question, an Option its label, so a Canvas or Preview inside names
 * itself by the page's own words ({@link pieceName}).
 */
export type PieceNames = () => string;
/** The context a piece finds what the page calls it under (Decision and Option set it). */
export const PIECE_NAME = "decision-piece-name";

/**
 * What a Canvas or Preview is called on screen and to a reader: its caption, else the
 * label of the option it stands in, else its card's question, else its
 * piece's word (core `decisionsWords.pieceCanvas`, `piecePreview`). Never its
 * artifact's name, which the page's writer chose for itself (a blind
 * benchmark's `image-settings-arm-a` said which arm was which). Call it in
 * the piece's script, where its context is read.
 */
export function pieceName(
  caption: () => unknown,
  piece: "canvas" | "preview"
): () => string {
  const page = getContext<PieceNames | undefined>(PIECE_NAME);
  return () => {
    const own = typeof caption() === "string" ? String(caption()).trim() : "";
    return (
      own ||
      page?.().trim() ||
      (piece === "canvas"
        ? decisionsWords.pieceCanvas
        : decisionsWords.piecePreview)
    );
  };
}

/** The context a card's and an option's id on the page is found under (Decision and Option set it): a component drawn in it is named after it, so a comment on it is found again across revisions. */
export const PIECE_HOLDER = "decision-piece-holder";

/** Who hears a picture's width over its height (Image.svelte), by the picture's own key, null once it is gone: the Row it stands in. */
export type PictureRatios = (key: object, ratio: number | null) => void;
/** The context a picture finds its Row's ear under (Row sets it; Column clears it). */
export const PICTURE_RATIOS = "decision-picture-ratios";

export interface HeardWidths {
  /** How many wells have said theirs. */
  count: () => number;
  hear: MediaWidths;
  widest: () => number;
}

/** Wells' real widths heard, each passed on to `on` (the page, from a card); the widest of them, 0 with none. */
export function hearWidths(on?: MediaWidths): HeardWidths {
  const heard = new SvelteMap<object, number>();
  return {
    count: () => heard.size,
    hear: (key, width) => {
      if (width === null) {
        heard.delete(key);
      } else {
        heard.set(key, width);
      }
      on?.(key, width);
    },
    widest: () => Math.max(0, ...heard.values()),
  };
}

/** The picks by decision id, as the hub keeps them now. */
export const picks = $state<{ now: Record<string, ChoiceEntry> }>({ now: {} });

/**
 * Why a write of the person's was refused (the bridge's bounds, or the hub:
 * an agent's browser writes no pick), in the refuser's words, said on the
 * card they last pressed or typed in (`card`), or on the page when they
 * pressed none; null while nothing is refused. The picks the page hears
 * next are the ones the hub kept. A new press on a card takes it down.
 */
export const refusal = $state<{ card: string | null; reason: string | null }>({
  card: null,
  reason: null,
});

/** The person pressed or typed in card `card`: what was refused before is taken down, and a refusal now is said there. */
export const pressedIn = (card: string): void => {
  refusal.card = card;
  refusal.reason = null;
};

/** What they wrote on card `card` wasn't kept, for `reason`: said there, whichever card they pressed since; with none, on the page. */
export const refusedOn = (card: string | null, reason: string): void => {
  refusal.card = card;
  refusal.reason = reason;
};

/** The person's last Send, as the hub keeps it: when, ISO (its doc's `meta.sentAt`; null before), and what it waits for while no session has it, in words (core held-sends.ts). */
export const sent = $state<{ at: string | null; waits: string | null }>({
  at: null,
  waits: null,
});

/** An artifact a Canvas or Preview names, as the hub has it; null when it is gone (core `DecisionMedia`). */
export type MediaArtifact = DecisionMedia;

export const served = $state<{
  /** Each Image's file as written, to its address beside the page. */
  files: Record<string, string>;
  media: Record<string, MediaArtifact>;
  /** Each picture's size by its address (hub page-pictures.ts): an address with none is a file no reader knew. */
  pictures: Record<string, PictureSize>;
}>({ files: {}, media: {}, pictures: {} });

const PictureSizeSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
  scale: z.number().positive(),
}) satisfies z.ZodType<PictureSize>;

/** A shape a Preview heard its canvas say at rest, the engine and the build that drew it, with what it draws: the stories it names, the width and the args it sets (core `saidKey`). */
export interface ToldShape extends SaidShape {
  args?: Record<string, unknown>;
  stories: string[];
  width: number | null;
}

/** A picture as a view serves it: its address, and its size where a reader knew it. */
export interface ServedPicture {
  size?: PictureSize | undefined;
  src: string;
}

/** Hears a design's story answer its pick (core `STORY_ANSWER`): the value, and whether the browser says the person pressed there. */
export type AnswerHeard = (value: string, pressed: boolean) => void;

/**
 * Where a Preview, a Canvas and an Image find what they draw, and a Preview
 * tells the shape it heard: on a decision page, the page's media and
 * pictures and its `shape` beside the page's own address; in a reply's
 * block, what the block reads of its design (views/openui/
 * BlockDesign.svelte); in the composer, what the hub says of a parked
 * card's (parked/CardPiece.svelte). One frame, one boot order and one
 * sizing for every view that shows one.
 */
export interface PreviewSource {
  /** A design's story answered its pick with `value`, and whether the browser says the person pressed there; none where the view takes no answer. */
  answered?: AnswerHeard | undefined;
  /** The story stands with no edge drawn round it, where the live drawing that takes its place has none. */
  bare?: boolean | undefined;
  /** Artifact `id` as the view has it: undefined while it isn't known, null when it is gone. */
  media: (id: string) => MediaArtifact | undefined;
  /** Where the picture an Image names as `file` is served, and its size; undefined where the view holds none. */
  picture: (file: string) => ServedPicture | undefined;
  /** The scheme the view draws in now, read as it is drawn. */
  scheme: () => Scheme;
  /** Hears whether a story of its design stands drawn; none where the view doesn't ask. */
  stood?: ((drawn: boolean) => void) | undefined;
  /** The shape heard, kept for the next Preview of the same stories, width and args in a browser like this one. */
  tellShape: (artifact: string, told: ToldShape) => void;
}

/** The context a piece finds its source under; none: the decision page's own ({@link pageSource}). */
export const PREVIEW_SOURCE = "decision-preview-source";

/** A decision page's: its served media, and each shape told beside the page's own address (hub preview.ts `PAGE_SHAPE_PATH`). */
const pageSource: PreviewSource = {
  media: (id) => served.media[id],
  picture: (file) => {
    const src = served.files[file];
    return src ? { src, size: served.pictures[src] } : undefined;
  },
  scheme: () => scheme.now,
  tellShape: (artifact, told) => {
    fetch("shape", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artifact, ...told }),
    }).catch(() => undefined);
  },
};

/** The source a piece under this component draws from (read in its script). */
export const previewSourceHere = (): PreviewSource =>
  getContext<PreviewSource | undefined>(PREVIEW_SOURCE) ?? pageSource;

/** The JSON in one of the page's script tags, as `schema`'s shape; `fallback` when it is missing, not JSON, or not that shape. */
const jsonIn = <S extends z.ZodType>(
  doc: Document,
  id: string,
  schema: S,
  fallback: z.output<S>
): z.output<S> => {
  try {
    const read = schema.safeParse(
      JSON.parse(doc.getElementById(id)?.textContent ?? "")
    );
    return read.success ? read.data : fallback;
  } catch {
    return fallback;
  }
};

/** The program in a page the hub served, its script tag's escape undone. */
export const programIn = (doc: Document): string =>
  (doc.getElementById("cawco-program")?.textContent ?? "").replaceAll(
    "<\\/",
    "</"
  );

/** What the page carries beside its program, taken in. */
export const takeServed = (doc: Document): void => {
  served.files = jsonIn(
    doc,
    "cawco-files",
    z.record(z.string(), z.string()),
    {}
  );
  const media = jsonIn(
    doc,
    "cawco-media",
    z.record(z.string(), MediaArtifactSchema),
    {}
  );
  // Each piece in place, and only one that moved: its Preview or Canvas
  // loads again, and every other stands as it is.
  for (const id of Object.keys(served.media)) {
    if (!(id in media)) {
      delete served.media[id];
    }
  }
  for (const [id, now] of Object.entries(media)) {
    if (JSON.stringify(served.media[id]) !== JSON.stringify(now)) {
      served.media[id] = now;
    }
  }
  served.pictures = jsonIn(
    doc,
    PICTURES_TAG,
    z.record(z.string(), PictureSizeSchema),
    {}
  );
};

/** The bridge, once the overlay put it on the window; null where CawCo does not show the page. */
export interface Bridge {
  choose: (choice: string, option: string | string[] | null) => Promise<void>;
  /** Opens what a `cawco:` reference in the page's words names, where a chip of it opens (core reference-faces.ts): the refusal's words, or null once it opened. */
  follow: (href: string) => Promise<string | null>;
  /** The person is on something here that opens artifact `artifact`: its stage starts waking (openers.ts). */
  near: (artifact: string) => void;
  note: (choice: string, text: string) => Promise<void>;
  on: {
    (
      event: "picks",
      listener: (picks: Record<string, ChoiceEntry>) => void
    ): () => void;
    (
      event: "sent",
      listener: (sentAt: string | null, waits: string | null) => void
    ): () => void;
    /** Why a write of the person's was refused, as each is (overlay page-state.ts `refusedWrite`). */
    (
      event: "refused",
      listener: (reason: string, choice?: string) => void
    ): () => void;
    /** Whether CawCo's own composer writes the page's cards, and the field it is writing (overlay card-writing.ts). */
    (
      event: "writing",
      listener: (able: boolean, now: CardWriting | null) => void
    ): () => void;
  };
  /** Opens an artifact where a chip of it opens (the host's `openReference`): the refusal's words, or null once it opened. */
  open: (artifact: string) => Promise<string | null>;
  /** The shadow root of `host`'s that the page's cards are drawn in (overlay witness.ts `root`). */
  root: (host: Element) => ShadowRoot;
  /** `control` names what the person pressed: the hub's journal says it. */
  send: (text?: string, control?: "page-send" | "page-key") => Promise<void>;
  set: (key: string, value: unknown) => Promise<void>;
  /** What the person is typing under `key`, not `set` until they rest: kept on their device meanwhile (core typed-words.ts). */
  typing?: (key: string, typed: { note: string } | { value: unknown }) => void;
  /** His answer to card `choice` in his own words, with no pick (its Other line). */
  words: (choice: string, text: string) => Promise<void>;
  /** Asks for card `choice`'s `field` to be written in CawCo's own composer, over the place the card keeps it (core card-writing.ts); whether it was asked. */
  write: (choice: string, field: CardField) => boolean;
}

export const bridge = (): Bridge | null => window.cawco ?? null;

/** Whether CawCo's own composer writes this page's cards, and the field it is writing. */
const writer = $state<{ able: boolean; now: CardWriting | null }>({
  able: false,
  now: null,
});
/** Hears it from now on. */
export const hearWriting = (): void => {
  bridge()?.on("writing", (able, now) => {
    writer.able = able;
    writer.now = now;
  });
};

/** Who hears why the last write under each key wasn't kept ({@link keeps}). */
const askers = new Map<string, (reason: string) => void>();

/**
 * What the person wrote under `key`, asked of the page to keep. `refused`
 * hears why it wasn't, at once or as the page's worker or the hub says so:
 * it puts back what is kept, and says it where they wrote. So nothing the
 * page won't keep stands there as if it were.
 */
export const keeps = (
  key: string,
  write: Promise<void> | undefined,
  refused: (reason: string) => void
): void => {
  askers.set(key, refused);
  write?.catch((error: unknown) => {
    const said = error instanceof Error ? error.message : String(error);
    refused(
      said === pageWritesWords.notPressed ? pageWritesWords.notKept : said
    );
  });
};

/** Hears what the page or the hub refuses of the person's from now on: by who asked it, else on the card it is of or was pressed last. */
export const hearRefusals = (): void => {
  bridge()?.on("refused", (reason, choice) => {
    const asker = choice === undefined ? undefined : askers.get(choice);
    if (asker) {
      asker(reason);
    } else {
      refusal.reason = reason;
    }
  });
};

/**
 * Where a card reads its picks and writes them: on a decision page, the
 * overlay's bridge, which stores a press on an option itself (pick.ts); in
 * the composer that parks the card (transcript/ParkedPrompt.svelte), the
 * artifact's doc the composer holds, a press written through `pick`. `bare`:
 * the card stands in a surface of its own (the composer's), so it draws none.
 */
export interface DecisionHost {
  bare: boolean;
  /** The card's reason stands beside it on a desk (the composer's two columns), so the card says it only where there is no room for that. */
  beside?: () => boolean;
  /** Where its note and its dials' values are kept, and on a page his own words too (the composer's host keeps those itself, `other`). */
  bridge: () =>
    | (Pick<Bridge, "note"> & Partial<Pick<Bridge, "set" | "typing" | "words">>)
    | null;
  /**
   * An answer in his own words, where the host takes one (the composer's
   * parked card, Needs you): the card draws Other as its last option and
   * the line it opens under the options; the host keeps what is written
   * and sends it.
   */
  other?: {
    /** The line stands open. */
    open: () => boolean;
    /** Other pressed: the line opens, the keys on it. */
    press: (event: MouseEvent) => void;
    /** What is written on it. */
    text: () => string;
    write: (text: string) => void;
    /** Enter sends, Esc puts the line down. */
    keys: (event: KeyboardEvent) => void;
    /** The line's field, for the host to focus. */
    field: (field: HTMLInputElement | null) => void;
  };
  /** A press on an option, where nothing else stores it: the options now chosen. */
  pick?: (choice: string, options: string[]) => void;
  picks: () => Record<string, ChoiceEntry>;
  /**
   * The row the card's options stand in by what they show, where the host
   * sizes itself to it (the composer, parked/card-row.ts); null for options
   * of words. None on a page, whose card lays them out by its own wells.
   */
  row?: () => RowDrawn | null;
  /** With `row`: who hears the widths of the media the card's options share, and the widest of them as the host knows it before any is drawn. */
  shared?: { hear: MediaWidths; widest: () => number };
  /**
   * CawCo's own composer, where whoever shows the page has one to stand over
   * it: the card's note and his own words are written there, over the place
   * the card keeps them (core card-writing.ts), with files and names the
   * page can't reach. Without it the card has its own plain field: a page in
   * the iPhone and Mac app, whose host has no composer to stand there yet.
   */
  writer?: {
    able: () => boolean;
    ask: (choice: string, field: CardField) => void;
    now: () => CardWriting | null;
  };
}

/** The context a card finds its host under; none on a decision page. */
export const DECISION_HOST = "decision-host";

/** The page's own host: the overlay's bridge and the picks it hears. */
const PAGE_HOST: DecisionHost = {
  bare: false,
  bridge,
  picks: () => picks.now,
  writer: {
    able: () => writer.able,
    ask: (choice, field) => bridge()?.write(choice, field),
    now: () => writer.now,
  },
};

/** The host a card stands in: the one its parent provides, else the page's. Call it in the card's script. */
export const decisionHost = (): DecisionHost =>
  getContext<DecisionHost | undefined>(DECISION_HOST) ?? PAGE_HOST;

/** This page's artifact id and the overlay's served hash, from the overlay's tag. */
export const overlayTag = (): { artifact: string | null; hash: string } => {
  const tag = document.querySelector<HTMLScriptElement>(
    "script[data-page-hash]"
  );
  return {
    artifact: tag?.dataset.artifact ?? null,
    hash: tag?.dataset.pageHash ?? "",
  };
};
