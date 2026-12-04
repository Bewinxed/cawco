/**
 * The page's faces loaded, asked once a page, at an idle moment.
 *
 * Reading `document.fonts.ready` updates style and layout at once in
 * Chromium when no face is loading: a part that asked it as it mounted laid
 * the page out inside hydration (the composer's hint, 26ms at 1x; each
 * inline block once more). Every part asks this instead, and the one read
 * happens where nothing else is going on (`whenIdle`).
 */
import { whenIdle } from "./idle-build.svelte";

let ready: Promise<void> | null = null;

/** Settles once the page's faces have loaded: at the first idle moment after it is first asked, at the soonest. */
export function fontsReady(): Promise<void> {
  ready ??= new Promise<void>((done) => {
    whenIdle(() => {
      document.fonts.ready.then(
        () => done(),
        () => done()
      );
    });
  });
  return ready;
}
