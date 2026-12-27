/**
 * A build's own page (core stage-build.ts `builtUrl`): the stories its
 * address names, drawn one under another in this one document by the
 * build's mount (mount.ts), for a view that only shows them: a Preview on a
 * decision page, in a reply's block or in the composer, and the daemon as
 * it measures a build (agent stage-render.ts `measureBuilt`). The view
 * holding it makes its window as wide as the stories lay out and as tall as
 * that width's screen, so media queries, `vw`, `dvh`, `position: fixed` and a
 * popover's flip answer as in the app's window, and shows the part of it
 * the stories draw on.
 *
 * It tells that view its shape (core `CANVAS_EMBED_SIZE`) once every story
 * has mounted and laid out with its fonts, waiting on no animation frame,
 * so a page the browser draws rarely (off screen, or not shown yet) says it
 * as soon (a story with a play stands once that has landed, which needs
 * frames: the view is told it waits on that, `CANVAS_EMBED_PLAYING`); then whether that shape is the one it rests at, which a view
 * that knows none from this engine waits for ({@link EmbedStands}); again
 * once they have come to rest, the shape the next view reserves; and as
 * they lay out anew from then on. Until they rest it says the shape their
 * entrances end at, never one they pass through. One that can't draw what
 * its address names says why (`CANVAS_EMBED_FAILED`).
 */

import { readWithin } from "@cawco/core/bounded";
import { framePlaceOf, frameSaid, type PageSays } from "@cawco/core/page-wire";
import { isA, SizeWatch } from "@cawco/core/realm";
import {
  CANVAS_EMBED_FAILED,
  CANVAS_EMBED_PLAYING,
  CANVAS_EMBED_SIZE,
  type EmbedStands,
  type Scheme,
  sectionName,
  storyRefOf,
} from "@cawco/core/stage";
import { drawingAsked } from "@cawco/core/stage-build";
import { graphWords } from "@cawco/core/words/graph";
import { quote } from "@cawco/providers/quote";
import { answerArg } from "./answer";
import { holdAway } from "./away";
import {
  type BodyGround,
  bodyGroundIn,
  DOCUMENT_CSS,
  wearScheme,
} from "./body";
import { holdFocus } from "./held-focus";
import { holdPageScroll } from "./held-scroll";
import { keepShell, standsOverPage } from "./layers";
import { type MountedStory, type MountStory, StoryRefused } from "./mount";
import { arriving, atEnd, SETTLE_MOST_MS } from "./page";
import { holdScreen, pinScreen, screenOf } from "./screen";
import { offerField } from "./typed-beside";

/** Between two stories, px: the gap a view reserves between them (dashboard Preview.svelte, `--spacing-items`). */
const BETWEEN = 8;

/**
 * How long a cropped story's element may take to arrive, once its page has
 * stood in view, before its view is told its crop found nothing: until then
 * its shape waits, since the whole drawing is not what it shows. Our call:
 * past an element that comes with its data a few frames after the mount
 * (the @ menu opened by a typed `@`, usage lines read from their store).
 */
const CROP_WAIT_MS = 5000;

/** How long the drawings may take to show whether they stand at the shape they rest at, before the view is told that they can't: it shows them then. Our call: past a picture off the hub and a component that lays itself out over a few frames, short of a wait. */
const STEADY_MOST_MS = 1000;
/** How long a browser may take to draw a frame, past which it draws none here (Chromium, a frame out of view). Our call: past a busy page's slow frame. */
const FRAME_MOST_MS = 250;

/** Says `message` to the page holding this one. */
const say = (message: PageSays): void =>
  window.parent.postMessage(message, "*");

/** The next frame drawn and its observers delivered. */
const frameDrawn = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => setTimeout(done, 0));
  });

/** Each sheet the document links that is still on its way (the app's font set, linked by its preview file), settling once it has loaded or failed. */
const sheetsComing = (): Promise<unknown>[] =>
  [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
    .filter((link) => !(link.sheet || link.disabled))
    .map(
      (link) =>
        new Promise((done) => {
          link.addEventListener("load", done, { once: true });
          link.addEventListener("error", done, { once: true });
        })
    );

/** What `error` says, as it was thrown. */
const saidBy = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).trim();

/** Why story `ref` isn't drawn, in plain words, for the view that says it. */
function whyNot(ref: string, error: unknown): string {
  const { file, story } = storyRefOf(ref);
  if (error instanceof StoryRefused && error.kind === "load") {
    return `${graphWords.sectionFailed.page(sectionName(null, null, file ?? story))}.`;
  }
  const said = quote(saidBy(error));
  return error instanceof StoryRefused && error.kind === "play"
    ? graphWords.playThrew(story, said)
    : graphWords.storyThrew(story, said);
}

/**
 * Each picture of the drawings that hasn't arrived, settling once it has
 * loaded or failed (one that fails stands as what its component draws for
 * one). A picture has arrived once its event has run, never when it says it
 * is `complete`: a broken one is complete before its error's handler runs.
 * A lazy one loads only once it is scrolled to: never waited for.
 */
function picturesHeard(): (body: HTMLElement) => Promise<unknown>[] {
  const arrived = new WeakMap<HTMLImageElement, string>();
  for (const type of ["load", "error"] as const) {
    document.addEventListener(
      type,
      ({ target }) => {
        if (isA(target, "HTMLImageElement")) {
          arrived.set(target, target.src);
        }
      },
      true
    );
  }
  return (body) =>
    [...body.querySelectorAll("img")]
      .filter(
        (img) =>
          img.loading !== "lazy" &&
          !!img.getAttribute("src") &&
          arrived.get(img) !== img.src
      )
      .map(
        (img) =>
          new Promise((done) => {
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
          })
      );
}

/** The document made the drawing's, before anything mounts in it: where its stories stand, and its focus, scroll and frames held as every page of a design's are. */
function setUp(seen: () => void): HTMLElement {
  // Nobody reads this page's errors but the browser's console.
  window.__cawcoErrors = undefined;
  const style = document.createElement("style");
  style.dataset.cawcoCanvas = "";
  style.textContent = DOCUMENT_CSS;
  document.head.prepend(style);
  document.documentElement.classList.add("cawco-frame-page");
  offerField();
  holdFocus(window);
  holdPageScroll(window);
  holdScreen(window);
  holdAway(window, (inView) => {
    if (inView) {
      seen();
    }
  });
  // The app's page it opened with is no layer any story opens.
  keepShell(document);
  const holder = document.createElement("div");
  holder.id = "cawco-frame";
  holder.style.rowGap = `${BETWEEN}px`;
  document.body.prepend(holder);
  return holder;
}

/**
 * The scheme this page draws in, told `changed` as it changes: the one the
 * page holding it draws in, which it says in the frame's name before the
 * first paint (core `framePlaceName`) and as it turns (`cawco:theme`); the
 * system's where nobody says one. Never the document's own preference where
 * one is said: Chromium gives a framed document the system's, whatever
 * scheme its frame stands in.
 */
function schemeSaid(changed: (scheme: Scheme) => void): Scheme {
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const system = (): Scheme => (dark.matches ? "dark" : "light");
  let said = framePlaceOf(window.name)?.theme;
  addEventListener("message", (event) => {
    const heard = event.source === window.parent ? frameSaid(event.data) : null;
    if (heard?.type === "cawco:theme" && heard.theme !== said) {
      said = heard.theme;
      changed(said);
    }
  });
  dark.addEventListener("change", () => {
    if (!said) {
      changed(system());
    }
  });
  return said ?? system();
}

/**
 * The document itself drawn in `scheme`, as the app's own is: its root and
 * its body on the project's `ground` once its sheets are in, on the
 * browser's canvas in that scheme before, so nothing round a drawing or
 * ahead of it stands in another.
 */
function dressPage(scheme: Scheme, ground: BodyGround | null): void {
  for (const el of [document.documentElement, document.body]) {
    wearScheme(el, scheme, ground ?? { background: "Canvas", color: "" });
  }
}

/** Draws what this page's address asks with `mountStory`, and tells the page holding it how it stands. */
export async function drawPreview(mountStory: MountStory): Promise<void> {
  const inView = Promise.withResolvers<void>();
  const holder = setUp(inView.resolve);
  const drawn: { ref: string; story: MountedStory }[] = [];
  let ground: BodyGround | null = null;
  let scheme = schemeSaid((now) => {
    scheme = now;
    dressPage(now, ground);
    for (const { story } of drawn) {
      story.wear(now);
    }
  });
  dressPage(scheme, null);
  const asked = drawingAsked(location.search);
  if (!asked) {
    say({
      type: CANVAS_EMBED_FAILED,
      why: `${graphWords.sectionFailed.page(document.title)}.`,
    });
    return;
  }
  const pictures = picturesHeard();
  let failure = false;
  /** They can't be shown, for `why`; `error`, what a story threw. */
  const fail = (why: string, error?: unknown) => {
    failure = true;
    say({
      type: CANVAS_EMBED_FAILED,
      why,
      ...(error === undefined ? {} : { threw: saidBy(error) }),
    });
  };

  /** How they stand from the next word on. */
  let stands: EmbedStands = "mounted";
  /** They have come to rest once, or the person acted in them. */
  const rested = () => stands === "rest" || stands === "moved";
  /** The drawings' finite motions running now. */
  const entrances = () =>
    document
      .getAnimations()
      .filter(
        (one) =>
          arriving(one) &&
          isA(one.effect, "KeyframeEffect") &&
          drawn.some(({ story }) =>
            story.body.contains((one.effect as KeyframeEffect).target)
          )
      );
  /** The drawings' shape: as they stand once at rest or acted in, as their entrances end until then. */
  const shape = (): { height: number; width: number } => {
    const tall = () =>
      Math.ceil(holder.offsetHeight) -
      drawn.reduce((all, { story }) => all + story.added(), 0);
    return {
      height: rested() ? tall() : atEnd(entrances(), tall),
      width: Math.ceil(Math.max(...drawn.map(({ story }) => story.across()))),
    };
  };
  let said = { height: 0, width: 0 };
  let saidStands: EmbedStands | null = null;
  /** The shape told, unless it is what was told last: that the person acted is news only once it moves something. */
  const tell = () => {
    if (failure) {
      return;
    }
    let now = shape();
    // Its window is to be as big as it: laid out in its screen from here on (screen.ts).
    const screen = screenOf(window);
    const wider = now.width > screen.wide;
    if (now.height > screen.tall || wider) {
      pinScreen(window, screen, wider);
      now = shape();
    }
    const news = stands !== saidStands && stands !== "moved";
    if (news || now.height !== said.height || now.width !== said.width) {
      said = now;
      saidStands = stands;
      say({
        type: CANVAS_EMBED_SIZE,
        ...now,
        floats: drawn.some(({ story }) => standsOverPage(story.body)),
        stands,
      });
    }
  };
  /** The drawings measured now, their frames grown round what they show. */
  const measure = () => {
    for (const { story } of drawn) {
      story.measure();
    }
  };
  /** They stand `next` from now on, unless the person has acted in them, and are told so. */
  const come = (next: EmbedStands) => {
    if (stands !== "moved") {
      stands = next;
    }
    measure();
    tell();
  };
  // The person's own act, heard ahead of the story: one that presses itself open as it mounts is at rest all the same.
  for (const act of ["pointerdown", "keydown", "pointerover"] as const) {
    document.addEventListener(
      act,
      ({ isTrusted, type }) => {
        // The pointer passing over a drawing on its way in acts on nothing yet.
        if (isTrusted && (type !== "pointerover" || stands === "rest")) {
          stands = "moved";
        }
      },
      true
    );
  }

  /** Each time a drawing laid out anew, or its crop or what it shows moved its frame. */
  let changes = 0;
  /** What each change does past counting: nothing until its first word is out, then the shape told as it lays out. */
  let told = (): void => undefined;

  try {
    await Promise.all(
      asked.stories.map(async (ref) => {
        const story = await mountStory(holder, {
          story: ref,
          width: asked.width,
          args: asked.args,
          ...answerArg(asked.answers ?? []),
          scheme,
          failed: (error) => fail(whyNot(ref, error), error),
          holding: { measured: () => told(), rested },
          playing: () => say({ type: CANVAS_EMBED_PLAYING }),
        }).catch((error: unknown) => {
          console.error(
            `[cawco] story ${ref} is not drawn:`,
            error instanceof StoryRefused ? (error.cause ?? error) : error
          );
          throw new Error(whyNot(ref, error), { cause: error });
        });
        // The scheme may have turned as it mounted.
        story.wear(scheme);
        drawn.push({ ref, story });
      })
    );
  } catch (error) {
    fail(
      saidBy(error),
      error instanceof Error ? (error.cause ?? error) : error
    );
    return;
  }
  ground = bodyGroundIn([
    ...document.styleSheets,
    ...document.adoptedStyleSheets,
  ]);
  dressPage(scheme, ground);

  /** The drawings whose crop has yet to find what it names. */
  const uncut = new Set(drawn.filter(({ story }) => story.crop));
  const cut = Promise.all(
    [...uncut].map(async (one) => {
      await one.story.crop?.found;
      uncut.delete(one);
    })
  );
  const laid = new SizeWatch(() => {
    changes += 1;
    told();
  });
  for (const { story } of drawn) {
    laid.observe(story.body);
    // By its border box: it grows round an opened menu by its padding (layers.ts `holdLayers`), which its content box never shows.
    laid.observe(story.frame, { box: "border-box" });
  }

  await readWithin(SETTLE_MOST_MS, async () => {
    await Promise.all(sheetsComing());
    // Laid out, so the faces its text is set in are asked for.
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  });
  if (uncut.size > 0) {
    await Promise.race([
      cut,
      inView.promise.then(() => readWithin(CROP_WAIT_MS, () => cut)),
    ]);
    if (uncut.size > 0) {
      fail(
        [...uncut]
          .map(({ ref, story }) =>
            graphWords.cropFoundNothing(
              storyRefOf(ref).story,
              story.crop?.selector ?? []
            )
          )
          .join(" ")
      );
      return;
    }
  }
  come("mounted");
  told = tell;
  if (await steady()) {
    come("steady");
  } else {
    come("arriving");
    // Told again as they come into view, where every browser draws them: a wrong size is put right before their entrance has played.
    await inView.promise;
    if (await steady()) {
      come("steady");
    }
  }
  await atRest();
  come("rest");

  /**
   * Whether the drawings stand at the shape they rest at: their pictures
   * in, and a frame drawn in which that shape stayed. False where the
   * browser draws no frame here to tell by, or they still move it
   * {@link STEADY_MOST_MS} on.
   */
  async function steady(): Promise<boolean> {
    const end = performance.now() + STEADY_MOST_MS;
    const left = () => Math.max(0, end - performance.now());
    while (left() > 0) {
      const coming = drawn.flatMap(({ story }) => pictures(story.body));
      if (coming.length > 0) {
        await readWithin(left(), () => Promise.allSettled(coming));
      }
      measure();
      const { height, width } = shape();
      const drew = await readWithin(FRAME_MOST_MS, frameDrawn);
      if (drew.kind === "unanswered") {
        return false;
      }
      measure();
      const now = shape();
      if (now.height === height && now.width === width) {
        return true;
      }
    }
    return false;
  }

  /**
   * The drawings at rest: a frame gone by in which nothing laid out anew,
   * the faces loaded, their entrances played to their end and their
   * pictures arrived; at most {@link SETTLE_MOST_MS} from when they stood in
   * view, for one that never does (a ticker, a carousel). An entrance is
   * waited for, never landed: a framework's transition ends by its own
   * clock (Svelte's runs to its planned end in its frame loop, the Web
   * Animation only drawing it).
   */
  async function atRest(): Promise<void> {
    await inView.promise;
    const end = performance.now() + SETTLE_MOST_MS;
    const left = () => Math.max(0, end - performance.now());
    while (left() > 0) {
      const at = changes;
      await frameDrawn();
      if (changes !== at) {
        continue;
      }
      const waits = [
        ...(document.fonts.status === "loaded" ? [] : [document.fonts.ready]),
        ...entrances().map((one) => one.finished),
        ...drawn.flatMap(({ story }) => pictures(story.body)),
      ];
      if (waits.length === 0) {
        return;
      }
      await readWithin(left(), () => Promise.allSettled(waits));
    }
    console.warn(
      `[cawco] ${asked?.stories.join(", ")} still settling ${SETTLE_MOST_MS} ms after coming into view: its shape is said as it stood.`
    );
  }
}
