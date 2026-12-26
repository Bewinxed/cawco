/**
 * Whether the person pressed inside a frame just before it said something,
 * for a frame whose code is not the dashboard's (a design's story answering
 * its pick, core `STORY_ANSWER`). Nothing the frame says is evidence: its
 * script can post anything at any moment. What is, is the browser's own
 * record of a press, HTML's transient activation
 * (html.spec.whatwg.org/multipage/interaction.html#tracking-user-activation),
 * which no script writes: a trusted press or key marks the window it lands
 * in, that window's ancestors, and those under it of its own origin.
 *
 * - Chromium says it of the sender beside the message
 *   (`MessageEvent.userActivation`, asked by the sender's
 *   `includeUserActivation`). A press on the dashboard never marks a frame of
 *   another origin, so an active sender was pressed.
 * - WebKit and Gecko say only whether this window is active, which a press
 *   on the dashboard makes it too. So this window's own presses are heard
 *   here, and the frame's word waits until the last of them has run out: a
 *   window still active then was pressed in a frame, and the frame holding
 *   the focus is the one pressed.
 *
 * Where neither can tell (a browser without `navigator.userActivation`, a
 * press on the dashboard while the word waited), it is no press.
 */

/** How long a press keeps its windows active, ms. */
// @limit external: 5 s in WebKit (LocalDOMWindow.cpp `defaultTransientActivationDuration`), Chromium (user_activation_state.h `kActivationLifespan`) and Gecko (`dom.user_activation.transient.timeout`)
const ACTIVE_MS = 5000;
/** A press is heard here a moment after the browser marks it. Our call: past a busy page's late event. */
const HEARD_MS = 100;

/** What the browser marks a window active on (the standard's "activation triggering input event"). */
const PRESSES = [
  "keydown",
  "mousedown",
  "pointerdown",
  "pointerup",
  "touchend",
] as const;

/** When this window itself was last pressed. A press before this module loaded went unheard: a window active as it loads counts as pressed then. */
let pressedHere = Number.NEGATIVE_INFINITY;
if (typeof window !== "undefined") {
  if (navigator.userActivation?.isActive) {
    pressedHere = performance.now();
  }
  for (const type of PRESSES) {
    addEventListener(
      type,
      ({ isTrusted }) => {
        if (isTrusted) {
          pressedHere = performance.now();
        }
      },
      { capture: true, passive: true }
    );
  }
}

/** Whether `frame` has the focus, asked of the tree it stands in: from outside a shadow root (lone-frame.svelte.ts) the document names the root's host. */
const holdsFocus = (frame: HTMLIFrameElement): boolean => {
  const root = frame.getRootNode();
  return (
    (root instanceof Document || root instanceof ShadowRoot) &&
    root.activeElement === frame
  );
};

/** Whether the person pressed inside `frame` just before it said `said`; at once in Chromium, elsewhere once this window's own last press has run out. */
export async function pressedIn(
  frame: HTMLIFrameElement | null | undefined,
  said: MessageEvent
): Promise<boolean> {
  if (!frame || said.source !== frame.contentWindow) {
    return false;
  }
  if ("userActivation" in MessageEvent.prototype) {
    const { userActivation } = said as MessageEvent & {
      userActivation: UserActivation | null;
    };
    return userActivation?.isActive === true;
  }
  if (!holdsFocus(frame)) {
    return false;
  }
  const last = pressedHere;
  const left = last + ACTIVE_MS + HEARD_MS - performance.now();
  if (left > 0) {
    await new Promise((done) => {
      setTimeout(done, left);
    });
  }
  return pressedHere === last && navigator.userActivation?.isActive === true;
}

/**
 * {@link pressedIn}, said at once: for what a frame may only ask for, where
 * a wait would stand between the person's press and what it opens. Outside
 * Chromium a press on the dashboard counts while the frame holds the focus.
 */
export const pressedInNow = (
  frame: HTMLIFrameElement | null | undefined,
  said: MessageEvent
): boolean => {
  if (!frame || said.source !== frame.contentWindow) {
    return false;
  }
  if ("userActivation" in MessageEvent.prototype) {
    const { userActivation } = said as MessageEvent & {
      userActivation: UserActivation | null;
    };
    return userActivation?.isActive === true;
  }
  return holdsFocus(frame) && navigator.userActivation?.isActive === true;
};
