/** Drawing an artifact as the person's panel does: its size, its limits and the daemon method. */

/**
 * The size an artifact's picture is drawn at: the dashboard's pane at a
 * desk, so a picture is the page as it is read there. A Files thumbnail
 * (dashboard page-thumbs.svelte.ts) and `artifact_read`'s `png` of a preview or a
 * page (agent artifact-picture.ts) both use it; a read may name its own
 * width.
 */
export const PICTURE_VIEW = { width: 640, height: 800 } as const;

/**
 * The daemon's control method that draws a preview or a page as the
 * person's panel does (agent artifact-picture.ts), in the hub machine's
 * Chromium on the artifact's own preview origin, overlay and all. Takes
 * `{ url, width, artifact: { id, kind, name }, sync }` and answers
 * `{ png, cut? }`, base64; `cut` says how much of a page longer than
 * `PICTURE_LIMITS.maxHeight` was drawn: `{ drawn, of }` in px.
 */
export const ARTIFACT_PICTURE = "artifactPicture";

/** An artifact as a page greets the overlay with it: its id, kind and name, and where its doc syncs on the page's origin. */
export interface HelloArtifact {
  artifact: { id: string; kind: string; name: string };
  sync: string;
}

/**
 * What {@link ARTIFACT_PICTURE} is asked: the page's URL and the width it
 * is drawn at, and the artifact it shows. `scheme`: the host's theme the page
 * is greeted with and the scheme the browser prefers (light when absent).
 * `screen`: its first screen alone, {@link PICTURE_VIEW} tall, as a
 * thumbnail shows it; else its whole length.
 */
export interface PictureAsk extends HelloArtifact {
  scheme?: "light" | "dark";
  screen?: boolean;
  url: string;
  width: number;
}

/** How much of a page longer than `PICTURE_LIMITS.maxHeight` its picture drew: `drawn` of `of` CSS px, from the top. */
export interface PictureCut {
  drawn: number;
  of: number;
}

/** What {@link ARTIFACT_PICTURE} answers: the picture, base64 PNG, and how much of a long page it drew. */
export interface PictureTaken {
  cut?: PictureCut;
  png: string;
}

/**
 * What scrolls a decision page (dashboard decisions host Decisions.svelte): the
 * page is the window's height, so its length is this element's, and a picture
 * opens the window to it (agent artifact-picture.ts).
 */
export const PICTURE_PAGE_SCROLLER = '[data-slot="page-scroll"]';

/** How an artifact's picture is bounded ({@link ARTIFACT_PICTURE}). */
export const PICTURE_LIMITS = {
  /** Widths a read may name, in CSS px: a phone's to a wide desk's. */
  // @limit external: content reflows at 320 CSS pixels (WCAG 2.2 SC 1.4.10, https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
  minWidth: 320,
  // @limit external: the widest display standard, UHD at 3840 pixels (ITU-R BT.2020, https://www.itu.int/rec/R-REC-BT.2020)
  maxWidth: 3840,
  /** The tallest picture, in CSS px: a page longer than this is drawn from its top, and the read says so. */
  // @limit external: Claude 4.7 and later models take images up to a 2,576 px long edge and downscale larger ones (https://platform.claude.com/docs/en/build-with-claude/vision)
  maxHeight: 2576,
  /**
   * How long a page stands ready before its picture: content painted and
   * no more than {@link PICTURE_LIMITS.inFlightMost} of its own requests in
   * flight, since its last paint, its last long task, its last time over
   * that, and the hello that places its pins (agent artifact-picture.ts
   * `watchReadiness`), as Files waits on a page. Its load and its readiness
   * are waited on while the page shows life (agent artifact-picture.ts
   * `drawPage`), and the picture itself too.
   */
  settleMs: 1000,
  /**
   * The requests a page may hold in flight and still stand ready: Chrome's
   * own network almost-idle, so a page that polls, or holds a long poll or
   * a stream open, reads ready once its own paints and its main thread go
   * quiet (agent artifact-picture.ts `watchReadiness`).
   */
  // @limit external: Chromium's network almost-idle is "no more than 2 network connections active in 0.5 seconds" (blink IdlenessDetector kNetworkQuietMaximumConnections = 2, https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/renderer/core/loader/idleness_detector.h), Puppeteer's networkidle2
  inFlightMost: 2,
} as const;
