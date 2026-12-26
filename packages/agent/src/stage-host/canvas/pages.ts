/**
 * A design folder's canvas (core stage.ts `designOf`): the page the design
 * graph frames for a component artifact whose folder the hub keeps, served
 * at `/@cawco/canvas?file=…&spec=…` by the hub over the design's build
 * (hub graph-host.ts), or by its live stage (host.ts `servePages`), the
 * overlay in it as in every page a preview serves. It answers the graph's
 * messages as a states file's canvas does (stage.ts beside it; core
 * stage-graph.ts), for what a page can be:
 *
 * - each page (`file`, a direction) is one state, `Page`, said as its sheet
 *   (`cawco:sheet`) with no props, so the graph has nothing to save into
 *   code and no move to play, named as its direction is, else by the
 *   design's title (the spec's `title`);
 * - the page is the stage's own (Vite's), so an edit to its folder reaches
 *   the frame by Vite's HMR, a full reload of it where the edit can't be
 *   swapped in, and a compile error stands in it as Vite's error overlay;
 *   each load of the frame is dressed again in the picked scheme;
 * - a reach shows that page in the one frame this document holds, of this
 *   origin, so Comment mode points into it element by element and a pin
 *   anchors by selector there (overlay frames.ts);
 * - the view's width is the frame's: the page's viewport, its media queries
 *   and its `vw` answer it; a width wider than the room is drawn 1:1, the
 *   page scrolling across it, or with Fit scaled to stand whole (a
 *   transform the overlay maps its pins through);
 * - its scheme is the frame's `color-scheme`, which Firefox and WebKit give
 *   an embedded document as its preferred one (CSS Color Adjustment 1,
 *   "Opting Into a Preferred Color Scheme"); Chromium gives it the
 *   system's, so each `prefers-color-scheme` query of the page's own
 *   sheets is settled for the scheme too (core scheme-media.ts), and a page
 *   that draws dark has its root's `color-scheme` set to it, which its
 *   `light-dark()` and system colours follow.
 *
 * A page has no props, so it takes no dials: the person tunes its values
 * with Tune (core stage-tune.ts).
 *
 * The frame is a device's screen: as wide as the width picked and as tall
 * as the stage below the panel's head; the page scrolls inside it.
 */

import { detach } from "@cawco/core/detach";
import { VIEW_SCREENS, type ViewScreen } from "@cawco/core/page-wire";
import { MutationWatch } from "@cawco/core/realm";
import {
  eachRule,
  type MediaScheme,
  settledMedia,
} from "@cawco/core/scheme-media";
import type { SheetOnPage, Story } from "@cawco/core/stage";
import { BUILT_PARAM, canvasOf, FORMS } from "@cawco/core/stage";
import {
  STAGE_LAID,
  STAGE_LOAD,
  STAGE_REACH,
  STAGE_REACHED,
  STAGE_ROOM,
  STAGE_SCROLLED,
  STAGE_SOURCE,
  STAGE_SOURCED,
  type StageLaid,
  type StageReach,
  type StageReached,
  stageLoadOf,
  stageReachOf,
  stageRoomOf,
  stageSourceOf,
} from "@cawco/core/stage-graph";
import { type DrawnEdition, leveler } from "./edition";
import { groundOfPage } from "./ground";
import { personScroll } from "./person-scroll";

declare global {
  interface Window {
    /** A live page's of a design folder (host.ts `followsEdition`): which edition of the files it draws. */
    __cawcoEdition?: DrawnEdition;
  }
}

/** The one state each page is, by its export: shown by the page's own name (`display`). */
const PAGE_STORY = "Page";
/** The page's gutter beside the frame where the window has room for it, px: the live stage's (`--spacing-groups`). */
const GUTTER = 16;

const { files, spec } = canvasOf(location.pathname + location.search);
/** The page is the hub's (hub graph-host.ts), over the design's build, with no stage behind it; false once it draws from the design's stage ({@link sourced}). */
let built = document.getElementById("cawco-built") !== null;

/** Each page's name as the graph shows it, by its file: its direction's, else the design's title. */
const names: Record<string, string | null> = Object.fromEntries(
  files.map((file) => [
    file,
    spec.directions?.find((one) => one.file === file)?.name ??
      spec.title ??
      null,
  ])
);

/** Page `file`'s sheet: its one state, named as the page is, the design's name or its direction's. */
const sheetOf = (file: string): SheetOnPage => {
  const name = names[file] ?? null;
  const story: Story = {
    args: {},
    code: {},
    column: 0,
    component: null,
    crop: null,
    display: name,
    form: null,
    formUnread: null,
    from: null,
    label: null,
    line: 0,
    name: PAGE_STORY,
    play: false,
    readOnly: null,
    tags: [],
  };
  return {
    file,
    components: [],
    meta: { args: {}, code: {}, component: null, title: name },
    stories: [story],
  };
};

/** A word to the graph, through the overlay, which posts each to the panel. */
const tell = (type: string, detail: object) =>
  dispatchEvent(new CustomEvent(type, { detail }));

// Every page's sheet, said now and to a panel that says hello later (the overlay's `cawco:hello`).
const said: Record<string, SheetOnPage> = Object.fromEntries(
  files.map((file) => [file, sheetOf(file)])
);
Reflect.set(window, "__cawcoSheetsOnPage", said);
for (const sheet of Object.values(said)) {
  tell("cawco:sheet", sheet);
}

/* --- The frame ------------------------------------------------------------ */

const holder = document.createElement("div");
holder.dataset.slot = "design-holder";
let frame = document.createElement("iframe");
frame.title = names[files[0] ?? ""] ?? "";
holder.append(frame);
document.body.append(holder);

/** The view the graph last set: its scheme, its width (none: the room's), the screen it stands for, whether a wider width is scaled to fit. */
const view: {
  fit: boolean;
  scheme: MediaScheme | null;
  screen: ViewScreen;
  width: number | null;
} = { fit: false, scheme: null, screen: "device", width: null };
/** The room the panel's head takes over the page's top, px. */
let room = 0;
/** The page the frame shows, by its file; null before the first reach. */
let shown: string | null = null;
/** The frame's page has loaded since it was last given one. */
let loaded = false;

/** The page's width for the frame: its own, inside any scrollbar. */
const across = () => document.documentElement.clientWidth;

/** The view draws at the page's own window: Adapt (no width, the window's screen). */
const adapting = () => view.width === null && view.screen === "window";

/** The layout last told the graph, as said. */
let laidSaid = "";
/** `laidOut` told the graph, unless it is what was told last. */
function tellLaid(laidOut: StageLaid): void {
  const now = JSON.stringify(laidOut);
  if (now !== laidSaid) {
    laidSaid = now;
    tell(STAGE_LAID, laidOut);
  }
}

/** Where a page is asked what stands at its foot, as shares of its width, and how far above its foot, px: past a gutter, within the panel's tools. */
const FOOT_ACROSS = [0.1, 0.5, 0.9];
const FOOT_UP = 24;
/** How far down the frame's page reaches in the `down` px it is drawn in: all of it, but for a page that ends above and holds nothing at its foot (a bar fixed there), which the panel's tools stand clear of. */
function reaches(down: number): number {
  const doc = loaded ? frame.contentDocument : null;
  const ends = doc?.body.getBoundingClientRect().bottom ?? 0;
  if (!doc || ends <= 0 || ends >= down) {
    return down;
  }
  const held = FOOT_ACROSS.some((share) => {
    const at = doc.elementFromPoint(
      share * doc.documentElement.clientWidth,
      down - FOOT_UP
    );
    return at !== null && at !== doc.documentElement && at !== doc.body;
  });
  return held ? down : ends;
}

/**
 * Under Adapt, the frame's box as the browser laid it out for the window's
 * resize, told the graph: as wide as the window and as tall as the room
 * under the panel's head, or as its page where that ends above it.
 */
const adapted = new ResizeObserver(([entry]) => {
  const [box] = entry?.contentBoxSize ?? [];
  if (box && adapting()) {
    tellLaid({
      keeps: null,
      tall: Math.ceil(reaches(box.blockSize)),
      scale: 1,
      whole: 1,
      width: Math.ceil(box.inlineSize),
    });
  }
});

/**
 * The frame laid out at the width the graph picked; under Adapt at the
 * page's own window by CSS, as wide as the page and as tall as the room
 * under the panel's head, so the browser lays it out again in the layout
 * that resizes the window and nothing here reads the window for it (read
 * here on each resize, every step of a split's drag laid the page out
 * before the frame's own layout did); else the desk's up to the room. The
 * room is read once, before the writes: read after them, each read laid
 * the page out again.
 */
function laid(): void {
  document.body.style.paddingTop = `${room}px`;
  if (adapting()) {
    frame.style.width = "100%";
    frame.style.height = "100%";
    frame.style.transform = "";
    holder.style.width = "100%";
    holder.style.height = "100%";
    // Observed anew, so the box as it now stands is told whether or not it moved.
    adapted.unobserve(holder);
    adapted.observe(holder);
    return;
  }
  const wide = across();
  // @limit measured: the desk form's width on screen, FORMS.desk; a window wider than it draws the form, not the window
  const width =
    view.width ?? Math.min(FORMS.desk, Math.max(0, wide - 2 * GUTTER));
  const whole =
    view.width !== null && wide > 0 && width > wide ? wide / width : 1;
  const scale = view.fit ? whole : 1;
  const tall = Math.max(0, innerHeight - room);
  frame.style.width = `${width}px`;
  frame.style.height = `${tall / scale}px`;
  frame.style.transform = scale < 1 ? `scale(${scale})` : "";
  holder.style.width = `${width * scale}px`;
  holder.style.height = `${tall}px`;
  tellLaid({
    keeps: null,
    tall: Math.ceil(reaches(tall / scale) * scale),
    scale,
    whole,
    width,
  });
}

/* --- The scheme ------------------------------------------------------------ */

/** Each rule's and element's media as the page wrote it, once a scheme was settled in it. */
const writtenMedia = new WeakMap<object, string>();
/** The page's own `color-scheme` on its root, as its style attribute says it, before the picked one stood there. */
let ownRootScheme: string | null = null;

const isMediaRule = (rule: CSSRule): rule is CSSMediaRule =>
  "conditionText" in rule && "media" in rule;

/** `now`, the media of `owner`, set to the page's own settled for `scheme` (none: as the page wrote it) through `set`. */
function settle(
  owner: object,
  now: string,
  scheme: MediaScheme | null,
  set: (media: string) => void
): void {
  const own = writtenMedia.get(owner) ?? now;
  const answered = scheme ? settledMedia(own, scheme) : null;
  if (answered === null && !writtenMedia.has(owner)) {
    return;
  }
  writtenMedia.set(owner, own);
  set(answered ?? own);
}

/** Each media rule of `sheet`, at any depth, settled for `scheme` (none: as the page wrote it); another origin's sheet as it is. */
function settleSheet(sheet: CSSStyleSheet, scheme: MediaScheme | null): void {
  eachRule(sheet, (rule) => {
    if (isMediaRule(rule)) {
      settle(rule, rule.media.mediaText, scheme, (media) => {
        rule.media.mediaText = media;
      });
    }
  });
}

/**
 * The frame's page drawn in `scheme`: each `prefers-color-scheme` query in
 * its sheets and on its style and link elements settled, and its root's
 * `color-scheme` that scheme where the page draws dark at all (its own
 * `color-scheme` names dark); a light-only page keeps the canvas its
 * colours were chosen on.
 */
function pageScheme(scheme: MediaScheme | null): void {
  const doc = loaded ? frame.contentDocument : null;
  if (!doc) {
    return;
  }
  for (const el of doc.querySelectorAll("style[media], link[media]")) {
    settle(el, el.getAttribute("media") ?? "", scheme, (media) =>
      el.setAttribute("media", media)
    );
  }
  for (const sheet of Array.from(doc.styleSheets)) {
    settleSheet(sheet, scheme);
  }
  const root = doc.documentElement;
  root.style.colorScheme = ownRootScheme ?? "";
  const own = doc.defaultView?.getComputedStyle(root).colorScheme ?? "";
  if (scheme && own.includes("dark")) {
    root.style.colorScheme = scheme;
  }
}

/**
 * The scheme the person picked, on the frame (the page's preferred one, in
 * Firefox and WebKit), in the page ({@link pageScheme}), and on the ground
 * round it, the body's: the overlay keeps the root in the panel's theme.
 */
function dress(): void {
  const scheme = view.scheme ?? "";
  frame.style.colorScheme = scheme;
  document.body.style.colorScheme = scheme;
  pageScheme(view.scheme);
  ground();
}

/**
 * The ground round the frame (the room under the panel's head, the gutter
 * beside it) painted in the page's own, as drawn in the picked scheme
 * (ground.ts `groundOfPage`), so no band of another colour frames it; a
 * page that paints none stands on the scheme's canvas, the body's own.
 */
function ground(): void {
  const doc = loaded ? frame.contentDocument : null;
  document.body.style.backgroundColor = (doc && groundOfPage(doc)) ?? "";
}

/* --- A reach: the page shown ------------------------------------------------ */

/** The newest reach: an older one still loading answers superseded. */
let latest = 0;
/** The page holding the frame scrolled, heard with the frame's page as it stands now; none before one is. */
let hearOuter: (() => void) | null = null;
addEventListener("scroll", () => hearOuter?.(), { passive: true });
/** The frame's page heard: its scroll's way, and a press that closes the graph's open layers. */
function hearPage(): void {
  const page = frame.contentWindow;
  if (!page) {
    return;
  }
  const person = personScroll((down) => tell(STAGE_SCROLLED, { down }));
  const root = page.document.documentElement;
  // At its end the page's scroll, or a list's in it, goes on to the page holding it, whatever its own style does with it (body.ts FRAME_CSS).
  const handsOn = page.document.createElement("style");
  handsOn.textContent = "* { overscroll-behavior-y: auto !important; }";
  page.document.head.append(handsOn);
  // How far down it reaches follows what it holds, and is told as it changes.
  const reached = new ResizeObserver(() => laid());
  reached.observe(page.document.body);
  person.hear(page.document);
  // A list's scroll in it never bubbles: heard as it is captured.
  page.document.addEventListener(
    "scroll",
    ({ target }) =>
      person.scrolled(target === page.document ? root : (target as Element)),
    { capture: true, passive: true }
  );
  hearOuter = () =>
    person.scrolled(document.scrollingElement ?? document.documentElement);
  // A sheet the page adds later is drawn in the picked scheme too.
  const doc = frame.contentDocument;
  if (doc) {
    new MutationWatch((records) => {
      const added = records.flatMap((record) => Array.from(record.addedNodes));
      const links = added.filter(
        (node): node is HTMLLinkElement => node.nodeName === "LINK"
      );
      // A style's text swapped in (Vite's HMR of a sheet) changes the page's ground too.
      const restyled = records.some(
        (record) => record.target.nodeName === "STYLE"
      );
      if (restyled || added.some((node) => node.nodeName === "STYLE")) {
        pageScheme(view.scheme);
        ground();
      } else if (links.length > 0) {
        pageScheme(view.scheme);
      }
      // A stylesheet's rules arrive with its load: the page's ground is read again then.
      for (const link of links) {
        link.addEventListener(
          "load",
          () => {
            pageScheme(view.scheme);
            ground();
          },
          { once: true }
        );
      }
    }).observe(doc, { childList: true, subtree: true });
  }
  // The overlay tells the panel of a press on this document; one on the page's is this document's too.
  page.addEventListener(
    "pointerdown",
    () => dispatchEvent(new PointerEvent("pointerdown")),
    { capture: true, passive: true }
  );
}

/** Who wait for the frame's next load: each reach of a page it didn't show yet. */
const onLoaded: (() => void)[] = [];

/**
 * Each load of the frame's page, a reach's or its own (Vite's full reload
 * after an edit it can't swap in, a link the page follows): heard, and
 * drawn in the picked scheme.
 */
function stood(): void {
  loaded = true;
  ownRootScheme =
    frame.contentDocument?.documentElement.style.colorScheme || null;
  hearPage();
  pageScheme(view.scheme);
  ground();
  for (const done of onLoaded.splice(0)) {
    done();
  }
}
frame.addEventListener("load", stood);

/** Page `file`'s address: from the design's build, or its stage's. */
function addressOf(file: string): string {
  const at = new URL(`../${file}`, location.href);
  if (built) {
    at.searchParams.set(BUILT_PARAM, "1");
  }
  return at.href;
}

/**
 * The page drawn from the design's live stage, or its newest build, from
 * here on (core `STAGE_SOURCE`): loaded in a frame of its own behind the one
 * that stands, laid out as that is, and put in its place once it has. A
 * page its stage draws already is brought {@link level} with it. An ask for the live stage while it is on
 * its way joins it.
 */
function sourced(from: "build" | "live", behind: () => void): Promise<void> {
  if (from === "build") {
    return newestBuild();
  }
  if (!(built || goingLive)) {
    return level(behind);
  }
  goingLive ??= drawnFrom(from).finally(() => {
    goingLive = undefined;
  });
  return goingLive;
}
let goingLive: Promise<void> | undefined;

/** The page drawn from its newest build, where the live stage it was on its way to didn't come: once that draws the page, no build takes its place. */
async function newestBuild(): Promise<void> {
  await goingLive?.catch(() => undefined);
  await drawnFrom("build");
}

async function drawnFrom(from: "build" | "live"): Promise<void> {
  if (!built && from === "build") {
    return;
  }
  const were = built;
  built = from === "build";
  const file = shown;
  if (file === null) {
    return;
  }
  const next = document.createElement("iframe");
  next.title = frame.title;
  next.style.cssText = `${frame.style.cssText};position:absolute;visibility:hidden`;
  next.src = addressOf(file);
  await new Promise((done) => {
    next.addEventListener("load", done, { once: true });
    frame.after(next);
  });
  // The hub's own page for a stage that didn't start, or the browser's: no page of the design's.
  if (from === "live" && !next.contentDocument?.querySelector(STAGE_SERVED)) {
    next.remove();
    built = were;
    throw new Error("the design's stage served no page");
  }
  if (from === "build" && !built) {
    // Asked for the live stage meanwhile: this build waits on what comes of that.
    next.remove();
    await newestBuild();
    return;
  }
  const old = frame;
  // The same page, where the person had scrolled it.
  const { scrollX = 0, scrollY = 0 } = old.contentWindow ?? {};
  next.contentWindow?.scrollTo({
    behavior: "instant",
    left: scrollX,
    top: scrollY,
  });
  next.addEventListener("load", stood);
  frame = next;
  frame.style.position = "";
  frame.style.visibility = "";
  old.remove();
  laid();
  stood();
}
/** The live page brought level with its stage (edition.ts), by one loaded behind it where it isn't. */
const level = leveler(
  location.pathname.slice(0, location.pathname.lastIndexOf("/@cawco/")),
  () => {
    const on = frame;
    const win = on.contentWindow;
    const edition = built ? undefined : win?.__cawcoEdition;
    return Promise.resolve(
      edition
        ? {
            edition,
            files: [],
            gone: () => on !== frame || win?.__cawcoEdition !== edition,
          }
        : null
    );
  },
  () => drawnFrom("live")
);
/** What Vite's dev server writes into every page it serves: its client. */
const STAGE_SERVED = 'script[src*="/@vite/client"]';

/** The frame showing page `file`, loaded: at once when it shows it already. */
function show(file: string): Promise<void> {
  if (shown === file && loaded) {
    return Promise.resolve();
  }
  shown = file;
  loaded = false;
  frame.title = names[file] ?? "";
  return new Promise((done) => {
    onLoaded.push(done);
    frame.src = addressOf(file);
  });
}

async function reach(asked: StageReach): Promise<void> {
  latest = asked.ask;
  const answer: StageReached = { ask: asked.ask, move: null, on: asked.to };
  if (!files.includes(asked.to.file)) {
    tell(STAGE_REACHED, {
      ...answer,
      failed: {
        message: `No page ${asked.to.file} in this design.`,
        stack: "",
      },
    });
    return;
  }
  await show(asked.to.file);
  tell(
    STAGE_REACHED,
    asked.ask === latest ? answer : { ...answer, superseded: true as const }
  );
}

/* --- The graph's asks -------------------------------------------------------- */

/** What a word from the graph carries: the overlay hands each on as an event of its name (overlay page.ts `fromHost`). */
const detailOf = (event: Event): unknown =>
  event instanceof CustomEvent ? event.detail : null;

addEventListener(STAGE_REACH, (event) => {
  const asked = stageReachOf(detailOf(event));
  if (asked) {
    detach(reach(asked), "a design's reach");
  }
});
addEventListener(STAGE_SOURCE, (event) => {
  const asked = stageSourceOf(detailOf(event));
  if (asked) {
    sourced(asked.from, () =>
      tell(STAGE_SOURCED, { ...asked, behind: true })
    ).then(
      () => tell(STAGE_SOURCED, asked),
      (error: unknown) => {
        console.warn("[cawco] the design's live page didn't come:", error);
        tell(STAGE_SOURCED, { ...asked, failed: true });
      }
    );
  }
});
// An update passed the live page by (host.ts `pageEditionModule`).
addEventListener("cawco:behind", () => {
  detach(level(), "a design's page brought level");
});
addEventListener(STAGE_LOAD, (event) => {
  const asked = stageLoadOf(detailOf(event));
  const sheet = asked ? said[asked.file] : undefined;
  if (sheet) {
    tell("cawco:sheet", sheet);
  }
});
addEventListener("cawco:canvas-view", (event) => {
  const set = detailOf(event);
  if (!(set && typeof set === "object")) {
    return;
  }
  const scheme = "scheme" in set ? set.scheme : undefined;
  if (scheme === "light" || scheme === "dark") {
    view.scheme = scheme;
  }
  if ("widths" in set) {
    const [width] = Array.isArray(set.widths) ? set.widths : [];
    view.width = typeof width === "number" && width > 0 ? width : null;
  }
  const screen = "screen" in set ? set.screen : undefined;
  const known = VIEW_SCREENS.find((one) => one === screen);
  if (known) {
    view.screen = known;
  }
  if ("fit" in set && typeof set.fit === "boolean") {
    view.fit = set.fit;
  }
  dress();
  laid();
});
addEventListener(STAGE_ROOM, (event) => {
  const asked = stageRoomOf(detailOf(event));
  if (asked) {
    room = asked.px;
    laid();
  }
});
// Under Adapt CSS follows the window, and `adapted` tells what it laid out.
addEventListener("resize", () => {
  if (!adapting()) {
    laid();
  }
});

laid();
