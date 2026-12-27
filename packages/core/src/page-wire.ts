/**
 * Every `cawco:*` message the pages the agent serves exchange with the
 * dashboard frame around them, declared once with its fields. The page side
 * (agent canvas-host, stage-host), the pane's own posts (dashboard) and what
 * each reads are typed by these declarations, so a misspelled name or a
 * missing field fails the type check on either side.
 *
 * Two directions. {@link PageSays}: what a page says to the frame holding
 * it; {@link FrameSays}: what the frame says to the page. Each is a union
 * discriminated by `type`, built from a map of bodies keyed by the message's
 * name, so a reader narrows on `type` and a sender is checked against the
 * name it sends.
 *
 * The component stage's messages (the design graph's seam) are declared in
 * stage-graph.ts, which keeps their names and bodies; this file reuses them.
 * The preview overlay's own messages (pins, comments, the shell's keys: the
 * `packages/preview` overlay and the pane that reads it) are not declared
 * here.
 *
 * A page's message crosses `postMessage` with its body beside `type`. What
 * a frame says is read by {@link frameSaid}; what a page says, by
 * {@link pageSaid}, each checking the fields it hands on; the stage's own
 * bodies are read by stage-graph.ts's readers, as they were.
 */

import type {
  CARD_WRITE,
  CARD_WRITE_AT,
  CARD_WRITE_ROOM,
  CARD_WRITING,
  CARD_WRITTEN,
} from "./card-writing";
import type { Pin, PreviewMode } from "./comments/model";
import { PREVIEW_DOWNS, type PreviewDown } from "./preview/protocol";
import { PREVIEW_LOCKED_MESSAGE } from "./preview/routes";
import {
  CANVAS_AWAY,
  CANVAS_EMBED_FAILED,
  CANVAS_EMBED_PLAYING,
  CANVAS_EMBED_SIZE,
  EMBED_STANDS,
  type EmbedStands,
  PAGE_EMBED_LAID,
  PAGE_EMBED_MEASURE,
  type Scheme,
  type SheetOnPage,
  STORY_ANSWER,
} from "./stage";
import {
  STAGE_COMPARE,
  STAGE_DIALS,
  STAGE_DIALS_WRITTEN,
  STAGE_DIFFERENCES,
  STAGE_FAULT,
  STAGE_GUIDES,
  STAGE_LAID,
  STAGE_LET_GO,
  STAGE_LOAD,
  STAGE_PAUSE,
  STAGE_PLAY,
  STAGE_REACH,
  STAGE_REACHED,
  STAGE_RETIME,
  STAGE_REVEAL,
  STAGE_RING,
  STAGE_ROOM,
  STAGE_SCROLLED,
  STAGE_SEEK,
  STAGE_SOURCE,
  STAGE_SOURCED,
  STAGE_TIME,
  type StageCompare,
  type StageDials,
  type StageDialsWritten,
  type StageDifferences,
  type StageFault,
  type StageGuides,
  type StageLaid,
  type StageLetGo,
  type StageLoad,
  type StagePause,
  type StagePlay,
  type StageReach,
  type StageReached,
  type StageRetime,
  type StageReveal,
  type StageRing,
  type StageRoom,
  type StageScrolled,
  type StageSeek,
  type StageSource,
  type StageSourced,
  type StageTime,
} from "./stage-graph";
import type { UnsentDraft } from "./unsent-words";

/** A message whose body is nothing but its name. */
type Bare = object;

/** A message whose fields the one that reads it checks, as the overlay's own are. */
type Fields = Record<string, unknown>;

/** What of a page's edges the host's chrome takes, px (preview overlay `takeInset`). */
export interface FrameInset {
  bottom?: number;
  side?: number;
  top?: number;
}

/**
 * Where a host stands the page it frames, as its `cawco:hello` says it:
 * whether its head names the page (`headed`), whether it draws no
 * scrollbar beside it (`bareScroll`), its floating head's room over the
 * page's top, px (`headRoom`), and what its chrome takes of the page's
 * edges (`inset`); and in a frame's name alone, the scheme it draws in from
 * its first paint (`theme`, a build's page: agent canvas/preview-page.ts),
 * which a hello says beside it.
 */
export interface FramePlace {
  bareScroll?: boolean;
  headed?: boolean;
  headRoom?: number;
  inset?: FrameInset;
  theme?: Scheme;
}

/** What marks a frame's name as the place its host stands it in. */
const PLACE_NAME = "cawco-place:";

/**
 * A frame's `name` saying `place`: the page reads it as its window's name
 * (`window.name`, the frame's browsing context name) the moment its overlay
 * runs, in its head and before its first paint (preview overlay `takePlace`),
 * where the hello that says the same comes only once the page has loaded,
 * and a page laid out before it moved as the hello stood it in its place.
 * `own`, a part no one can guess, for a frame no other window may find by its
 * name (dashboard lone-frame.svelte.ts).
 */
export const framePlaceName = (place: FramePlace, own?: string): string =>
  `${PLACE_NAME}${JSON.stringify(own === undefined ? place : { ...place, own })}`;

/** The place a frame's name says ({@link framePlaceName}); null for any other name. */
export function framePlaceOf(name: string): FramePlace | null {
  if (!name.startsWith(PLACE_NAME)) {
    return null;
  }
  try {
    const read: unknown = JSON.parse(name.slice(PLACE_NAME.length));
    return read && typeof read === "object" ? (read as FramePlace) : null;
  } catch {
    return null;
  }
}

/**
 * What a drawing's viewport lengths (`100dvh`, `50vw`) and the height of a
 * story with none of its own answer: `device`, the whole screen its width
 * names (core stage.ts `screenHeight`: a width he picked, Phone to Wide, is
 * that device's screen); `window`, the room the page's own window gives it
 * (the design graph's Adapt and a design folder's content: the width the
 * panel's, the height the panel's below its head).
 */
export const VIEW_SCREENS = ["device", "window"] as const;
export type ViewScreen = (typeof VIEW_SCREENS)[number];

/** The stage's view as the pane sets it: scheme, the widths picked, the screen they stand for, motion, fit. */
export interface CanvasView {
  fit: boolean;
  motion: "on" | "reduce";
  scheme: Scheme | "both" | "page";
  screen: ViewScreen;
  /** Null: each story at its own form. */
  widths: number[] | null;
}

/** An element pressed on a canvas (no drag), as its page says it. */
export interface CanvasPress {
  button: number;
  /** The topmost element under the point, a bound label as its container; none on the empty canvas. */
  element: {
    box: { height: number; width: number; x: number; y: number };
    id: string;
    text: string;
    type: string;
  } | null;
  modifiers: { alt: boolean; ctrl: boolean; meta: boolean; shift: boolean };
  pointer: string;
  screen: { x: number; y: number };
}

/** The words a canvas page's rail says to the dashboard that holds it. */
export const RAIL_SAYS = [
  "cawco:dock",
  "cawco:undock",
  "cawco:done",
  "cawco:remove",
] as const;

/** Each message a page says to the frame holding it: its body (the fields beside `type`), by the message's name. */
export interface PageSaysBodies {
  /** The overlay's, asked where the comment being written stands: its `target` (core `CommentTarget`), or the `error` in words; the composer reads each field. */
  "cawco:comment-placed": Fields;
  /** The overlay's: a press (or a radial's Comment) on a canvas's ink opened a composer; the chain of what it may stand on, read by the pane's `previewCompose`. */
  "cawco:compose": Fields;
  /** The overlay's: where on the canvas the composer's target stands, read by the pane's `previewPinAt`. */
  "cawco:compose-at": Fields;
  "cawco:dock": Bare;
  "cawco:done": Bare;
  /** The proxy's page: the hop that didn't answer, and the machine's words for it. */
  "cawco:down": { down: PreviewDown; why: string | null };
  /** Elements the page's doc holds, drawn and not deleted. */
  "cawco:drawn": { count: number };
  "cawco:element-press": CanvasPress;
  "cawco:pictured": Bare;
  "cawco:remove": Bare;
  /** A sheet's page: its stories and props, for the pane's inspector. */
  "cawco:sheet": { sheet: SheetOnPage };
  /** A held stroke snapped to the shape `id`. */
  "cawco:snap": { id: string };
  "cawco:undock": Bare;
  /** The overlay's: the person asks to write a card's field in the host's composer, and where that field stands as it moves; each field is read by core `cardWritingOf` and the box where it is used. */
  [CARD_WRITE]: Fields;
  [CARD_WRITE_AT]: Fields;
  /** A view's stories can't be shown as asked, for `why`; `threw`: what one threw, in its own words, which its build's reader keeps (agent in-page/page.ts `hearShapes`). */
  [CANVAS_EMBED_FAILED]: { threw?: string; why: string };
  /** A view's story is mounted and its play runs: its shape comes once that has landed. */
  [CANVAS_EMBED_PLAYING]: Bare;
  /** A canvas embed's shape; `margin` is a drawn canvas's, `stands` a design graph's, and `floats` whether its window places something of its stories the person meets. */
  [CANVAS_EMBED_SIZE]: {
    floats?: boolean;
    height: number;
    margin?: number;
    stands?: EmbedStands;
    width: number | null;
  };
  /** A framed page's layout: its document's height, px, and whether more of it stands above or below its frame. */
  [PAGE_EMBED_LAID]: { above: boolean; below: boolean; height: number };
  [PREVIEW_LOCKED_MESSAGE]: Bare;
  [STAGE_DIALS_WRITTEN]: StageDialsWritten;
  [STAGE_DIFFERENCES]: StageDifferences;
  [STAGE_FAULT]: StageFault;
  [STAGE_LAID]: StageLaid;
  [STAGE_REACHED]: StageReached;
  [STAGE_SCROLLED]: StageScrolled;
  [STAGE_SOURCED]: StageSourced;
  [STAGE_TIME]: StageTime;
  /** The design's story answered its pick: `value`, as its directions name it. */
  [STORY_ANSWER]: { value: string };
}

/** Each message a frame says to the page it holds: its body, by the message's name. */
export interface FrameSaysBodies {
  "cawco:canvas-view": { view: CanvasView };
  /** The person sent the comment being written: the page says where it stands ("cawco:comment-placed"), and the pane writes it. */
  "cawco:comment-place": Bare;
  /** The pane wrote that comment on its own link: the page draws it at once. */
  "cawco:commented": { pin: Pin };
  /** The composer closed with nothing said: its pill goes. */
  "cawco:compose-cancel": Bare;
  /** The draft's row in the host's list pressed, its pill standing nowhere on the page: its composer opens again. */
  "cawco:compose-open": Bare;
  /** The composer closed with its words kept: its pill stays, saying it holds a draft. */
  "cawco:compose-park": Bare;
  /** The composer's target chip chose another of the press's chain. */
  "cawco:compose-target": { index: number };
  "cawco:hello": FramePlace & {
    artifact?: { id: string; kind: string; name: string; title?: string };
    sync?: string;
    theme: Scheme;
    /** The host's composer writes a decision card's words, over the card (core card-writing.ts); without it a card has its own plain field. */
    writesCards?: boolean;
  };
  /** The page's first word from its host: who it is, where its doc is synced, the theme, where it stands. */
  /** The overlay's: the canvas is held while its panel is off screen, and let go. */
  "cawco:hold": Bare;
  /** The pane's mode; `place` is the moved pin the next tap in Comment places again. */
  "cawco:mode": { mode: PreviewMode; place: string | null };
  "cawco:pencil-double-tap": Bare;
  /** The page draws its picture now and posts it. */
  "cawco:picture": Bare;
  /**
   * Where the host stands the canvas: docked in the artifact panel or not;
   * and whether a composer there takes it back (`handsBack`, unsaid as
   * true): an artifact's own tab holds none, so no Dock, Undock or Done.
   */
  "cawco:place": { docked?: boolean; handsBack?: boolean; inset?: FrameInset };
  "cawco:release": Bare;
  "cawco:story-args": { args: Record<string, unknown> | null; story: string };
  "cawco:story-select": { story: string | null };
  "cawco:theme": { theme: Scheme };
  /** The hub didn't keep comment `pin` after all, or it was let go unsent: the page takes it off. */
  "cawco:uncommented": { pin: string };
  /** The comments the pane holds unsent, from before the update core unsent-words.ts names: each drawn at its place. */
  "cawco:unsent-pins": { drafts: UnsentDraft[] };
  /** The pane's pane is away, or back: a canvas holds its animation frames while away. */
  [CANVAS_AWAY]: { away: boolean };
  [CARD_WRITE_ROOM]: { height: number };
  [CARD_WRITING]: Bare;
  [CARD_WRITTEN]: Bare;
  /** A framed page is asked its layout, told back as {@link PAGE_EMBED_LAID} as it moves. */
  [PAGE_EMBED_MEASURE]: Bare;
  [STAGE_COMPARE]: StageCompare;
  [STAGE_DIALS]: StageDials;
  [STAGE_GUIDES]: StageGuides;
  [STAGE_SOURCE]: StageSource;
  [STAGE_LET_GO]: StageLetGo;
  [STAGE_LOAD]: StageLoad;
  [STAGE_PAUSE]: StagePause;
  [STAGE_PLAY]: StagePlay;
  [STAGE_REACH]: StageReach;
  [STAGE_RETIME]: StageRetime;
  [STAGE_REVEAL]: StageReveal;
  [STAGE_RING]: StageRing;
  [STAGE_ROOM]: StageRoom;
  [STAGE_SEEK]: StageSeek;
}

/** The message each key of `bodies` is: its `type` and its body. */
type Said<Bodies> = {
  [Type in keyof Bodies]: { type: Type } & Bodies[Type];
}[keyof Bodies];

/** What a page says to the frame holding it. */
export type PageSays = Said<PageSaysBodies>;
/** What a frame says to the page it holds. */
export type FrameSays = Said<FrameSaysBodies>;

/** The body of the page's message `Type`: the fields beside its `type`. */
export type PageBody<Type extends keyof PageSaysBodies> = PageSaysBodies[Type];
/** The body of the frame's message `Type`: the fields beside its `type`. */
export type FrameBody<Type extends keyof FrameSaysBodies> =
  FrameSaysBodies[Type];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const SCHEMES = ["light", "dark"] as const;
const schemeOf = (value: unknown): Scheme | null =>
  SCHEMES.find((one) => one === value) ?? null;

/** The frame's messages a canvas page reads off `postMessage` itself, the rest reaching it through the overlay. */
export type FrameHeard = Extract<
  FrameSays,
  {
    type:
      | typeof CANVAS_AWAY
      | "cawco:hello"
      | "cawco:pencil-double-tap"
      | "cawco:picture"
      | "cawco:place"
      | "cawco:theme";
  }
>;

/**
 * What a frame said, read: the message and the fields of it that are read,
 * or null for any other value. A hello or a place is read to its theme or
 * its docked and hands-back flags: the rest of either is the overlay's.
 */
export function frameSaid(value: unknown): FrameHeard | null {
  if (!isRecord(value)) {
    return null;
  }
  switch (value.type) {
    case CANVAS_AWAY:
      return { type: CANVAS_AWAY, away: value.away === true };
    case "cawco:hello": {
      const theme = schemeOf(value.theme);
      return theme ? { type: "cawco:hello", theme } : null;
    }
    case "cawco:theme": {
      const theme = schemeOf(value.theme);
      return theme ? { type: "cawco:theme", theme } : null;
    }
    case "cawco:place":
      return {
        type: "cawco:place",
        docked: value.docked === true,
        handsBack: value.handsBack !== false,
      };
    case "cawco:picture":
      return { type: "cawco:picture" };
    case "cawco:pencil-double-tap":
      return { type: "cawco:pencil-double-tap" };
    default:
      return null;
  }
}

/** Whether a frame's message says its pane is away ({@link CANVAS_AWAY}); undefined for any other message. */
export const awaySaid = (data: unknown): boolean | undefined => {
  const said = frameSaid(data);
  return said?.type === CANVAS_AWAY ? said.away : undefined;
};

/** The page's messages the pane reads off `postMessage` itself, by the fields they carry; the stage's and the sheet's are read where they are. */
export type PageHeard = Extract<
  PageSays,
  {
    type:
      | typeof CANVAS_EMBED_FAILED
      | typeof CANVAS_EMBED_PLAYING
      | typeof CANVAS_EMBED_SIZE
      | typeof PAGE_EMBED_LAID
      | typeof PREVIEW_LOCKED_MESSAGE
      | typeof STORY_ANSWER
      | (typeof RAIL_SAYS)[number]
      | "cawco:down"
      | "cawco:drawn"
      | "cawco:pictured"
      | "cawco:snap";
  }
>;

/** A framed page's layout ({@link PAGE_EMBED_LAID}), read: null without a height. */
const laidSaid = (
  value: Record<string, unknown>
):
  | (PageBody<typeof PAGE_EMBED_LAID> & { type: typeof PAGE_EMBED_LAID })
  | null =>
  typeof value.height === "number" && Number.isFinite(value.height)
    ? {
        type: PAGE_EMBED_LAID,
        height: value.height,
        above: value.above === true,
        below: value.below === true,
      }
    : null;

/** A canvas embed's shape ({@link CANVAS_EMBED_SIZE}), read: null without a height. */
const sizeSaid = (
  value: Record<string, unknown>
):
  | (PageBody<typeof CANVAS_EMBED_SIZE> & { type: typeof CANVAS_EMBED_SIZE })
  | null => {
  if (typeof value.height !== "number") {
    return null;
  }
  const stands = EMBED_STANDS.find((one) => one === value.stands);
  return {
    type: CANVAS_EMBED_SIZE,
    height: value.height,
    width: typeof value.width === "number" ? value.width : null,
    ...(stands ? { stands } : {}),
  };
};

/** What a page said, read: the message with its fields checked, or null for any other value. */
export function pageSaid(value: unknown): PageHeard | null {
  if (!isRecord(value)) {
    return null;
  }
  switch (value.type) {
    case CANVAS_EMBED_FAILED:
      return typeof value.why === "string"
        ? { type: CANVAS_EMBED_FAILED, why: value.why }
        : null;
    case CANVAS_EMBED_PLAYING:
      return { type: CANVAS_EMBED_PLAYING };
    case CANVAS_EMBED_SIZE:
      return sizeSaid(value);
    case PAGE_EMBED_LAID:
      return laidSaid(value);
    case PREVIEW_LOCKED_MESSAGE:
      return { type: PREVIEW_LOCKED_MESSAGE };
    case STORY_ANSWER:
      return typeof value.value === "string"
        ? { type: STORY_ANSWER, value: value.value }
        : null;
    case "cawco:down": {
      const down = PREVIEW_DOWNS.find((hop) => hop === value.down);
      return down
        ? {
            type: "cawco:down",
            down,
            why: typeof value.why === "string" ? value.why : null,
          }
        : null;
    }
    case "cawco:drawn":
      return typeof value.count === "number"
        ? { type: "cawco:drawn", count: value.count }
        : null;
    case "cawco:snap":
      return typeof value.id === "string"
        ? { type: "cawco:snap", id: value.id }
        : null;
    case "cawco:dock":
    case "cawco:undock":
    case "cawco:done":
    case "cawco:remove":
    case "cawco:pictured":
      return { type: value.type };
    default:
      return null;
  }
}
