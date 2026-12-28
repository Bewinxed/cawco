/**
 * The house's picture viewer: PhotoSwipe (https://photoswipe.com) on the
 * house's glyphs, clock and chrome (`cawco-pswp`, lightbox/photoswipe.css),
 * one setup for every page that opens a picture large: the dashboard's
 * Lightbox and a decision page's Image (decisions/host/Image.svelte).
 * PhotoSwipe loads the first time a picture is opened, its own sheet with it,
 * so no opener can draw the viewer without it (a picture in a composer's card
 * opened flat over the chat, no backdrop and no Close, 2026-12-22). A decision
 * page's sheet carries it (host.css), its build taking the import here as
 * nothing (hub decision-host.ts `partSheets`).
 *
 * Its slides are pictures, and drawings shown as they stand (a diagram's
 * SVG, on the house's diagram look, `[data-slot=diagram]`): PhotoSwipe's
 * HTML slide, which it fits to the screen and fades in where a picture
 * zooms out of its box, and which takes no pinch zoom. Under each, where
 * its opener asks for it (`describeShots`), the description bar says its caption and its path, offers the picture's
 * original, and, for a slide that is an option of a question still asked,
 * the option's own press (`pick`), which answers and closes the viewer.
 */
import type PhotoSwipe from "photoswipe";
import type { PhotoSwipeOptions, SlideData } from "photoswipe";
import { type Component, mount, unmount } from "svelte";
import {
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconZoomIn,
} from "#lib/icons.js";
import { lengthOf } from "#lib/platform/css-px.js";
import {
  dur,
  ease,
  houseRoot,
  motionOk,
} from "#lib/platform/motion/curves.svelte.js";
import ViewerPick from "./ViewerPick.svelte";

/** One slide: a picture, or a drawing shown as it stands; with its words and, where it answers, its press. */
export type ViewerShot = {
  alt: string;
  caption?: string;
  /** Where its file is, said under it in the mono face. */
  path?: string;
  /** Answers the question the slide is an option of, as a press on the option does; none once nothing waits. */
  pick?: { irreversible: boolean; press: () => void } | undefined;
  height: number;
  width: number;
} & (
  | {
      kind?: "picture";
      src: string;
      /** Drawn cropped (`object-fit: cover`), so the zoom opens out of the crop. */
      cropped?: boolean;
      /** The thumbnail on the page it zooms out of and back into. */
      element?: HTMLElement;
    }
  | {
      kind: "drawing";
      /** Its SVG's markup, drawn on the house's diagram look. */
      svg: string;
    }
);

/** A glyph component's markup, for PhotoSwipe's `…SVG` button options. */
function markup(glyph: Component): string {
  const host = document.createElement("div");
  const drawn = mount(glyph, { target: host });
  const html = host.innerHTML;
  unmount(drawn);
  return html;
}

/** A shot as PhotoSwipe's slide. */
export const slideOf = (shot: ViewerShot): SlideData =>
  shot.kind === "drawing"
    ? {
        html: `<div class="pswp__drawing type-label" data-slot="diagram">${shot.svg}</div>`,
        width: shot.width,
        height: shot.height,
        alt: shot.alt,
      }
    : {
        src: shot.src,
        msrc: shot.src,
        width: shot.width,
        height: shot.height,
        alt: shot.alt,
        element: shot.element,
        thumbCropped: shot.cropped,
      };

/** The room what floats over the page's top takes (`--page-inset-top`, px): a picture stands under it, as the page does. */
const roomOver = (): number =>
  lengthOf(document.documentElement, "--page-inset-top");

/**
 * PhotoSwipe, loaded: a maker of a viewer on the house's look, `options`
 * over it. The viewer is made, not opened: its caller hears its events,
 * then calls `init()`.
 */
export async function loadPhotoSwipe(): Promise<
  (options: PhotoSwipeOptions) => PhotoSwipe
> {
  const [{ default: PhotoSwipeCore }] = await Promise.all([
    import("photoswipe"),
    import("photoswipe/style.css"),
  ]);
  return (options) => {
    const root = houseRoot();
    const gallery = new PhotoSwipeCore({
      mainClass: "cawco-pswp",
      bgOpacity: 1,
      showHideAnimationType: motionOk.current ? "zoom" : "none",
      showAnimationDuration: dur("--duration-slow"),
      hideAnimationDuration: dur("--duration-base"),
      easing: ease("--ease-drawer"),
      closeTitle: "Close image",
      closeSVG: markup(IconClose),
      arrowPrevSVG: markup(IconChevronLeft),
      arrowNextSVG: markup(IconChevronRight),
      zoomSVG: markup(IconZoomIn),
      paddingFn: () => ({ top: roomOver(), bottom: 0, left: 0, right: 0 }),
      appendToEl: root,
      ...options,
    });
    if (root.getRootNode() !== document) {
      hearInside(gallery, root);
    }
    return gallery;
  };
}

/** The viewer's keys and its hold on the focus, which PhotoSwipe hears on the document, heard on `root` too: in a decision page's cards neither goes past their edge (core house-edge.ts). */
function hearInside({ events }: PhotoSwipe, root: HTMLElement): void {
  const add = events.add.bind(events);
  events.add = (target, type, listener, passive) => {
    add(target, type, listener, passive);
    if (target === document) {
      add(root, type, listener, passive);
    }
  };
}

/** A viewer made of `shots` (its `dataSource`, `slideOf` each) draws each one's description bar under it. */
export function describeShots(
  gallery: PhotoSwipe,
  shots: readonly ViewerShot[]
): void {
  gallery.on("uiRegister", () => {
    gallery.ui?.registerElement({
      name: "description",
      appendTo: "root",
      onInit: (foot, pswp) => describe(foot, pswp, shots),
    });
  });
}

/**
 * The bar under the slide in view: its caption and path, the picture's
 * original, and its option's press while its question waits (a kit
 * Button in the primary role, mounted once and shown for a slide that
 * answers).
 */
function describe(
  foot: HTMLElement,
  pswp: PhotoSwipe,
  shots: readonly ViewerShot[]
): void {
  const bar = document.createElement("div");
  bar.className = "bar";
  foot.append(bar);
  const lines = document.createElement("div");
  lines.className = "lines";
  const original = document.createElement("a");
  const act = document.createElement("div");
  act.className = "act";
  /** The slide's own Pick this, taken down as the next slide's goes up. */
  let shown: ReturnType<typeof mount> | undefined;
  const drop = () => {
    if (shown) {
      unmount(shown);
      shown = undefined;
    }
  };
  pswp.on("destroy", drop);
  bar.append(lines, original, act);

  const show = (shot: ViewerShot | undefined) => {
    lines.replaceChildren(
      ...[
        [shot?.caption, "caption"],
        [shot?.path, "path"],
      ].flatMap(([text, kind]) => {
        if (!text) {
          return [];
        }
        const line = document.createElement("span");
        line.className = kind ?? "";
        line.textContent = text;
        return [line];
      })
    );
    // A base64 image has no page to open: Chrome refuses top-level data:
    // navigation, so it is offered as a file instead. A drawing has no
    // original apart from what it shows.
    original.hidden = shot?.kind === "drawing" || !shot;
    if (shot && shot.kind !== "drawing") {
      original.href = shot.src;
      if (shot.src.startsWith("data:")) {
        original.download = shot.path?.split("/").pop() ?? shot.alt;
        original.removeAttribute("target");
        original.textContent = "Save original";
      } else {
        original.removeAttribute("download");
        original.target = "_blank";
        original.rel = "noreferrer";
        original.textContent = "Open original";
      }
    }
    const pick = shot?.pick;
    drop();
    act.hidden = !pick;
    if (pick) {
      shown = mount(ViewerPick, {
        target: act,
        props: {
          irreversible: pick.irreversible,
          onpick: () => {
            pick.press();
            pswp.close();
          },
        },
      });
    }
  };
  pswp.on("change", () => show(shots[pswp.currIndex]));
}
