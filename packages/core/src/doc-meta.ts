/**
 * An artifact's doc's `meta` map, typed: every key the hub, a page, a
 * canvas's screen and the panel read or write there ({@link DocMeta}), who
 * may write each ({@link META_WRITERS}), and the one door to the map
 * ({@link docMeta}, {@link getMeta}, {@link setMeta}). The keys are the
 * stored strings; nothing else names the map.
 */
import type { ArtifactDoes, ArtifactKind } from "./artifact-kinds";
import type { Changed } from "./changed-things";
import type { CommentAttachment } from "./comments/attachment";
import type { MapChange, MapDoc } from "./doc-maps";
import type { HeldSends, SentTo } from "./held-sends";
import type { ErrorsUnread, PageFaultsKept } from "./page-faults";
import type { ArtifactPromotion } from "./protocol";
import type { CanvasShapes, SheetRead, StageState } from "./stage";

/**
 * The artifact's latest ask, kept in its doc (`meta.asked`): the session
 * whose tool call made it (create, update, revise, show), when, the step
 * it was asked at while the session was at work on its plan (`step`: set,
 * the plan waits on it until it is answered or deleted, {@link planHolds}),
 * and when the writer's next turn ended with its plan not waiting on it and
 * no new show.
 */
export interface ArtifactAsked {
  at: string;
  /** Back on the person's list by itself, after a change of it its writer said nothing of (hub changing.ts): it stands until it is answered, withdrawn or asked anew, whatever its writer goes on to. */
  back?: true;
  by: string;
  movedAt?: string;
  /** What changed since the person last looked, or how what it waited on ended, said first of a question that is back on their list (hub changing.ts). */
  since?: string;
  step?: string;
}

/** The agent's close of a question: acted on his answer (`taken`), or superseded (`withdrawn`). */
export interface QuestionClose {
  as: "taken" | "withdrawn";
  at: string;
  /** The session that closed it. */
  by: string;
  /** Taken: his words it acted on, quoted; withdrawn: what superseded it. */
  why: string;
}

/**
 * Who sent a page: the person pressing Send, or the hub, once every
 * question had his answer (`sendAnswered`). A send from before the hub
 * kept it (2026-11-05) reads as his.
 */
export type SentBy = "person" | "hub";

/**
 * What an artifact's revisions changed that the person hasn't looked at, as
 * the hub reads them (the doc's `meta.changes`): a page's elements, a
 * decision page's cards, a canvas's elements. Each is a stop the panel
 * marks until the person has looked at it; one he hasn't is carried into
 * the next revision's set ({@link carryChanges}), so the set is "since you
 * looked", never only the latest revision's.
 */
export interface ArtifactChanges {
  /** When the latest revision was read. */
  at: string;
  items: ChangedItem[];
  /**
   * What the person's looks at them are kept by (the doc's `seen`): a page's
   * revision; a canvas's scene version (`meta.sceneVersion`), which each of
   * the agent's updates moves while the canvas stays the one live scene.
   */
  revision: number;
  /**
   * When the revision before it was made: an agent's reply in a pin's thread
   * after it is that revision's answer ({@link bindChanges}).
   */
  since?: string;
}

/**
 * One thing a revision changed: `element`, a page's element by its
 * selector, marked where it stands; `card`, a decision card, by its
 * selector (`#decision-<id>`); `canvas`, a canvas's element by its id;
 * `removed`, something gone, with no box to mark, stood in the tag by its
 * label alone. The anchor is what the person's look is kept by.
 */
export interface ChangedItem {
  /** Its words now, whole; `label` when it has none past its label. */
  after?: string;
  anchor: string;
  /** Whether the agent answered its pin in the revision that changed it (a reply in its thread since the revision before). */
  answered?: boolean;
  /** Its words, whole, when the person last looked; none when it was put in. */
  before?: string;
  /** The kind of thing it is and what the revision did to it: its chip's mark and status. None in a set from before the hub kept it. */
  changed?: Changed;
  /** What it is, by name ("Headline", "Button": core pin-name.ts `elementName`). */
  element?: string;
  kind: "element" | "card" | "canvas" | "removed";
  /** Its words now, or what it is: the "after". */
  label: string;
  /** It moved: the element it came after then, and the one it comes after now, by their words (empty: it came first). */
  moved?: { after: string; before: string };
  /** The comment it answers, or the one that stands on it, by pin id. */
  pin?: string;
  /** The revision (a canvas's scene version) that last changed it. */
  revision?: number;
  /** How many revisions changed it since the person looked. */
  times?: number;
}

/** The person's note with what they held, kept until the delivery that carries them (`meta.heldNote`). */
export interface HeldNote {
  at: string;
  /** What it carries, stored on the hub by reference. */
  attachments?: CommentAttachment[];
  text: string;
}

/**
 * What an artifact's doc keeps in its `meta` map, by key. Every key is
 * optional: a doc made before a key was kept, or one the hub never wrote,
 * reads it as absent.
 */
export interface DocMeta {
  /** The panel head's one line: what the person does here, in his words (hub `stampMeta`). */
  ask: string;
  /** Its latest ask: who asked, when, at which plan step (hub artifacts needs.ts). */
  asked: ArtifactAsked;
  /** What its revisions changed that the person hasn't looked at. */
  changes: ArtifactChanges;
  /** Who may answer it and how (hub `stampMeta`). */
  does: ArtifactDoes;
  /** A draft: a canvas the person started, or a page not yet shown. */
  draft: boolean;
  /** A design graph's frames as a browser drew them, by frame. */
  drawnShapes: CanvasShapes["drawn"];
  /** A served artifact's page errors sent to its agent, each once; not read yet while {@link errorsUnread} holds it. */
  errorsHeard: string[];
  /** Those of {@link errorsHeard} whose message its agent hasn't read, by the message's uuid: `waits`, it starts no turn and is read with the session's next. */
  errorsUnread: Record<string, ErrorsUnread>;
  /** Why no session took the errors still owed, as their last delivery was refused; `ended`, that each session they could go to takes no more input. Gone once one hears them. */
  errorsUntaken: { ended?: true; why: string };
  /** What a browser met drawing a page or preview at its revision now (core page-faults.ts, hub `pageFault`). */
  faults: PageFaultsKept;
  /**
   * A folder preview's: the key of its files as the hub keeps them now
   * (preview proxy.ts `folderKey`), written at each write of them (hub
   * artifacts service `folderWritten`). Every open page of it that joined
   * its doc loads again when it moves (preview overlay/page.ts
   * `filesMoved`).
   */
  folderKey: string;
  /** A held next version: its artifact's seq when it was forked (hub `holdNext`), after which the person's answers there are newer than it (hub `promote`). */
  forkedAt: number;
  /**
   * The build a design graph is drawn from (core stage-build.ts
   * `BuiltCanvas`), by its key; how its files stand now (`files`): that key
   * while they are what it was built from, else a word of their own for each
   * way they stand, so a page that draws another than this is behind them
   * (dashboard pane-graph.svelte.ts); and when (ms epoch) an edit last moved
   * them while a panel showed it, which the panels open then go to its live
   * stage for. None where its stage alone draws it.
   */
  graph: { build: string; editedAt?: number; files?: string };
  /** An artifact handed to its parent and not opened since (hub `handOver`). */
  handed: true;
  /** The person's note with what they held, until the delivery that carries them. */
  heldNote: HeldNote;
  /** Made for a block of its maker's reply (artifact_create's `inline`, tsk-599): listed and not opened, a block's Preview showing it. */
  inline: boolean;
  /** The artifact's kind, copied from its row (hub `stampMeta`). */
  kind: ArtifactKind;
  /** When the person last looked at it. */
  lookedAt: string;
  /** The last piece a decision page shows that moved to another version, and that version (hub `versionMoved`, preview overlay/page.ts `mediaMoved`). */
  mediaAt: string;
  /** An option's media whose decision page went: the page's id (hub `discard`). */
  mediaOf: string;
  /** Its name (hub `stampMeta`). */
  name: string;
  /** The hub's own Send of the person's answers, taken by no session after every try: when, and why. Gone once a Send goes. */
  notSent: { at: string; why: string };
  /** A page that asks choices carries its own Send at its foot (hub `stampMeta`). */
  ownSend: boolean;
  /** Its page's hash: its program's for a decision page, its HTML's for a page, its canvas address's for a component. */
  pageHash: string;
  /** Excalidraw's pen mode, once a pen touched a canvas: its screen's to write. */
  penDetected: boolean;
  penMode: boolean;
  /** When a canvas's latest picture was kept; null once it holds nothing (hub artifacts sync.ts `artifactPicture`). */
  pictureAt: string | null;
  /** A decision page's: the machine each picture it shows was read on, by the name its Image gives. */
  pictureMachines: Record<string, string>;
  /**
   * The one view of a page or a sheet that writes where its marks stand (a
   * pin found again, one moved aside), by the id its overlay joined with:
   * the hub names the first main view joined of those joined now (hub
   * artifacts sync.ts `electPlacer`). Every other view only shows its marks,
   * so two views of one page never write them back and forth.
   */
  placer: string;
  /** A decision page's: the work folder its relative Images were last published from. */
  programDir: string;
  /** A decision page's: the machine that folder is on. */
  programMachine: string;
  /**
   * A decision page's: the reach its work folder was read with, its place's
   * own sessions' (hub place-reads.ts `folderAt`): the clone bounding it,
   * when one does, and its project. None for a folder named on a machine,
   * which its reviser reads as itself.
   */
  programReach: [{ id: string; path: string } | null, string | null];
  /** A project page's last commit into the project's folder. */
  promoted: ArtifactPromotion;
  /** When each question that was off the person's list while this was changed came back, by question key (hub changing.ts). */
  questionsBack: Record<string, string>;
  /** The agent's closes of its questions, by question key: the hub's alone to write. */
  questionsClosed: Record<string, QuestionClose>;
  /** Made for its maker's own reading (artifact_create's `reading`): never handed up, never the person's, its name refused to any other tree, and gone when its maker's work item ends (hub artifacts service `itemEnded`). */
  reading: boolean;
  /** When the session last changed it, a revision or a new ask. */
  revisedAt: string;
  /** Its revision, copied from its row (hub `stampMeta`). */
  revision: number;
  /** A sheet's saved sections the agent has not heard yet. */
  saves: string[];
  /** A canvas's scene version, which each of the agent's updates moves. */
  sceneVersion: number;
  /** When the person last pressed Send. */
  sentAt: string;
  /** Who sent it last: the person, or the hub once every question had his answer. */
  sentBy: SentBy;
  /** The words a page's `cawco.send(text)` sent with the last send. */
  sentText: string | null;
  /** The session that heard the last Send ({@link sentAt}); none while its project holds it (core held-sends.ts). */
  sentTo: SentTo;
  /** The address the person's last send was made on. */
  sentUrl: string;
  /** The last Send ({@link sentAt}) was held on its project, no session taking it then (core held-sends.ts). */
  sentWaited: true;
  /** A design graph's sheet as its stage last read it. */
  sheet: SheetRead;
  /** A folder preview whose files can't be shown again, with why (hub artifacts/folder-move.ts: its copy was gone from its machine when the hub came to keep its files). */
  sourceGone: { at: string; why: string };
  /** A served artifact's stage as it last stood. */
  stage: StageState;
  /** The step of its maker's plan it was made at, by id (hub artifacts/service.ts `askedNow`). */
  step: string;
  /** Its title, as the session last named it. */
  title: string;
  /** Why a design graph can't be drawn as its session's last work on it left it, its code not building or its stories throwing, while the last build that drew stands; gone once a newer one takes its place. */
  unbuildable: string;
  /**
   * A design graph not the person's yet, no build of it held (hub
   * artifacts/unbuilt.ts): why its last build failed, once one has, and
   * whether its session heard so from the call that waited on it; `inline`,
   * made for a block of a reply, which no panel opens. Gone as it is handed
   * over.
   */
  unbuilt: { heard?: true; inline?: true; why?: string };
  /** A design graph's shapes as the views of it said them at rest, by who drew them and what they show (core stage.ts `CanvasShapes`). */
  viewShapes: CanvasShapes["said"];
  /** What the person sent of it that its project holds still, and why (core held-sends.ts); none once a session has it. */
  waits: HeldSends;
  /**
   * Each session that wrote it (a create of its kind and name, an update, a
   * revision), by id, and the newest write it knows of: its own, or a later
   * one by another session that its read was told of (hub artifacts
   * service `movedSince`).
   */
  writers: Record<string, string>;
  /** When the agent's last write to a canvas landed (hub artifacts/canvas.ts): a picture posted before it (`pictureAt`) shows the drawing as it was before that write. */
  wroteAt: string;
}

export type DocMetaKey = keyof DocMeta;

/**
 * Who may write each key: the hub; the person, on any artifact (Send all's
 * note); or the person's canvas screen, on a canvas. The hub's socket gate
 * (hub artifacts sync.ts) keeps a client's change to any other key out.
 */
export const META_WRITERS = {
  asked: "hub",
  ask: "hub",
  changes: "hub",
  does: "hub",
  draft: "hub",
  drawnShapes: "hub",
  errorsHeard: "hub",
  errorsUnread: "hub",
  errorsUntaken: "hub",
  faults: "hub",
  folderKey: "hub",
  forkedAt: "hub",
  graph: "hub",
  handed: "hub",
  heldNote: "person",
  kind: "hub",
  lookedAt: "hub",
  mediaAt: "hub",
  mediaOf: "hub",
  name: "hub",
  notSent: "hub",
  ownSend: "hub",
  pageHash: "hub",
  penDetected: "canvas",
  penMode: "canvas",
  pictureAt: "hub",
  pictureMachines: "hub",
  placer: "hub",
  programDir: "hub",
  programMachine: "hub",
  programReach: "hub",
  promoted: "hub",
  questionsBack: "hub",
  questionsClosed: "hub",
  reading: "hub",
  inline: "hub",
  revision: "hub",
  revisedAt: "hub",
  saves: "hub",
  sceneVersion: "hub",
  sentAt: "hub",
  sentBy: "hub",
  sentText: "hub",
  sentTo: "hub",
  sentUrl: "hub",
  sentWaited: "hub",
  sheet: "hub",
  sourceGone: "hub",
  stage: "hub",
  step: "hub",
  title: "hub",
  unbuildable: "hub",
  unbuilt: "hub",
  viewShapes: "hub",
  waits: "hub",
  wroteAt: "hub",
  writers: "hub",
} as const satisfies { [K in DocMetaKey]-?: "hub" | "person" | "canvas" };

/** The keys a client writes: the person's on any artifact, his canvas screen's on a canvas. */
export type ClientMetaKey = {
  [K in DocMetaKey]: (typeof META_WRITERS)[K] extends "hub" ? never : K;
}[DocMetaKey];

/** Whether `key` is one the doc's `meta` keeps. */
const isMetaKey = (key: string): key is DocMetaKey =>
  Object.hasOwn(META_WRITERS, key);

/** Who may write `key`, any string a client sent; undefined for a key the doc does not keep. */
export const metaWriter = (
  key: string
): (typeof META_WRITERS)[DocMetaKey] | undefined =>
  isMetaKey(key) ? META_WRITERS[key] : undefined;

/** A doc's `meta` map, its keys and values {@link DocMeta}'s. */
export interface MetaMap {
  delete: (key: DocMetaKey) => void;
  /** Every key and value it holds, a key a client wrote that the doc does not keep included. */
  entries: () => IterableIterator<[string, unknown]>;
  get: <K extends DocMetaKey>(key: K) => DocMeta[K] | undefined;
  has: (key: DocMetaKey) => boolean;
  keys: () => IterableIterator<string>;
  observe: (watcher: (change: MapChange) => void) => void;
  set: <K extends DocMetaKey>(key: K, value: DocMeta[K]) => unknown;
  unobserve: (watcher: (change: MapChange) => void) => void;
}

/** `doc`'s `meta` map: the one place a doc's map is named "meta". */
export const docMeta = (doc: MapDoc): MetaMap =>
  // Cast kept: a Yjs map holds one value type for every key (yjs#499, https://github.com/yjs/yjs/issues/499), so `getMap<T>` cannot say {@link DocMeta}'s value per key; this is the one place that says it.
  doc.getMap("meta") as unknown as MetaMap;

/** `doc`'s `meta` value at `key`; undefined when it holds none. */
export const getMeta = <K extends DocMetaKey>(
  doc: MapDoc,
  key: K
): DocMeta[K] | undefined => docMeta(doc).get(key);

/** Writes `value` at `key` of `doc`'s `meta` (inside the caller's transaction, when it has one). */
export const setMeta = <K extends DocMetaKey>(
  doc: MapDoc,
  key: K,
  value: DocMeta[K]
): void => {
  docMeta(doc).set(key, value);
};
