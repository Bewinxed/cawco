/**
 * The page's faces loaded, asked once a page, in the next frame.
 *
 * Reading `document.fonts.ready` updates style and layout at once in
 * Chromium when no face is loading: a part that asked it as it mounted laid
 * the page out inside hydration (the composer's hint, 26ms at 1x; each
 * inline block once more). Every part asks this instead, and the one read
 * happens in the next frame's callbacks, where the frame is about to bring
 * the page's style up to date in any case: a diagram waiting on its faces
 * draws in the frame after it asks, never at an idle moment that may be
 * seconds off.
 */
let ready: Promise<void> | null = null;

/** Settles once the page's faces have loaded: in the frame after it is first asked, at the soonest. @browser */
export function fontsReady(): Promise<void> {
  ready ??= new Promise<void>((done) => {
    requestAnimationFrame(() => {
      document.fonts.ready.then(
        () => done(),
        () => done()
      );
    });
  });
  return ready;
}
