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
 * as soon; again once they have come to rest, the shape the next view
 * reserves; and as they lay out anew from then on. One that can't draw what
 * its address names says why (`CANVAS_EMBED_FAILED`).
 */

import { readWithin } from "@cawco/core/bounded";
import { framePlaceOf, frameSaid, type PageSays } from "@cawco/core/page-wire";
import { isA, SizeWatch } from "@cawco/core/realm";
import {
  CANVAS_EMBED_FAILED,
  CANVAS_EMBED_SIZE,
  type EmbedStands,
  type Scheme,
  sectionName,
  storyRefOf,
} from "@cawco/core/stage";
import { drawingAsked } from "@cawco/core/stage-build";
import { graphWords } from "@cawco/core/words/graph";
import { quote } from "@cawco/providers/quote";
import { holdAway } from "./away";
import {
  type BodyGround,
  bodyGroundIn,
  DOCUMENT_CSS,
  wearScheme,
} from "./body";
import { holdFocus } from "./held-focus";
import { holdPageScroll } from "./held-scroll";
import { cropHeld, drawnWidth } from "./ink";
import { keepShell, layersOf } from "./layers";
import { type MountedStory, type MountStory, StoryRefused } from "./mount";
import { arriving, SETTLE_MOST_MS } from "./page";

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

/** Why story `ref` isn't drawn, in plain words, for the view that says it. */
function whyNot(ref: string, error: unknown): string {
  const { file, story } = storyRefOf(ref);
  if (error instanceof StoryRefused && error.kind !== "threw") {
    return error.kind === "shared"
      ? error.message
      : graphWords.sectionFailed.page(sectionName(null, null, file ?? story));
  }
  const said = quote(
    (error instanceof Error ? error.message : String(error)).trim()
  );
  return graphWords.storyThrew(story, said);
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
  holdFocus(window);
  holdPageScroll(window);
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
      why: graphWords.sectionFailed.page(document.title),
    });
    return;
  }
  const pictures = picturesHeard();
  let failure = false;
  const fail = (why: string) => {
    failure = true;
    say({ type: CANVAS_EMBED_FAILED, why });
  };

  /** How they stand from the next word on: `arriving` until they first come to rest, or the person acts in them. */
  let stands: EmbedStands = "arriving";
  let said = "";
  /** The shape told as it stands now, unless it is what was told last. */
  const tell = () => {
    if (failure) {
      return;
    }
    const height = Math.ceil(holder.offsetHeight);
    // Each as wide as what it draws (ink.ts `drawnWidth`), up to its width.
    const width = Math.ceil(
      Math.max(
        ...drawn.map(({ story }) =>
          drawnWidth(story.body, layersOf(story.body))
        )
      )
    );
    const now = `${stands} ${width} ${height}`;
    if (now !== said) {
      said = now;
      say({ type: CANVAS_EMBED_SIZE, height, width, stands });
    }
  };
  for (const input of ["pointerdown", "keydown"] as const) {
    document.addEventListener(
      input,
      // A story that presses itself open as it mounts is at rest all the same.
      ({ isTrusted }) => {
        if (isTrusted) {
          stands = "moved";
        }
      },
      true
    );
  }

  try {
    await Promise.all(
      asked.stories.map(async (ref) => {
        const story = await mountStory(holder, {
          story: ref,
          width: asked.width,
          args: asked.args,
          scheme,
          failed: (error) => fail(whyNot(ref, error)),
        }).catch((error: unknown) => {
          console.error(
            `[cawco] story ${ref} is not drawn:`,
            error instanceof StoryRefused ? (error.cause ?? error) : error
          );
          throw new Error(whyNot(ref, error));
        });
        // The scheme may have turned as it mounted.
        story.wear(scheme);
        drawn.push({ ref, story });
      })
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }
  ground = bodyGroundIn([
    ...document.styleSheets,
    ...document.adoptedStyleSheets,
  ]);
  dressPage(scheme, ground);

  /** Each time a drawing laid out anew, or its crop or its layers moved its frame. */
  let changes = 0;
  /** What each change does past counting: nothing until its first word is out, then the shape told as it lays out. */
  let told = (): void => undefined;
  const uncut = () =>
    drawn.filter(({ story }) => story.crop && !cropHeld(story.body));
  const cut = Promise.withResolvers<void>();
  const laid = new SizeWatch(() => {
    changes += 1;
    if (uncut().length === 0) {
      cut.resolve();
    }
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
  if (uncut().length > 0) {
    await Promise.race([
      cut.promise,
      inView.promise.then(() => readWithin(CROP_WAIT_MS, () => cut.promise)),
    ]);
    const missing = uncut();
    if (missing.length > 0) {
      fail(
        missing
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
  told = tell;
  tell();
  await rested();
  if (stands === "arriving") {
    stands = "rest";
  }
  tell();

  /**
   * The drawings at rest: a frame gone by in which nothing laid out anew,
   * the faces loaded, their entrances played to their end and their
   * pictures arrived; at most {@link SETTLE_MOST_MS} from when they stood in
   * view, for one that never does (a ticker, a carousel). An entrance is
   * waited for, never landed: a framework's transition ends by its own
   * clock (Svelte's runs to its planned end in its frame loop, the Web
   * Animation only drawing it).
   */
  async function rested(): Promise<void> {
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
        ...document
          .getAnimations()
          .filter(
            (one) =>
              arriving(one) &&
              isA(one.effect, "KeyframeEffect") &&
              drawn.some(({ story }) =>
                story.body.contains((one.effect as KeyframeEffect).target)
              )
          )
          .map((one) => one.finished),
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
