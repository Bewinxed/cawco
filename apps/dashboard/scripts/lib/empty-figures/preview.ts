/**
 * A preview's down states, each the preview's own window in the state its
 * words say, with the hop that failed drawn beside it: its server stopped,
 * its machine asleep, the hub's cable out, its version gone, its page never
 * drawn.
 */
import { address, marked, page } from "./shell";
import { cutWindow, laptopAway, onWindow, WINDOW } from "./stage";

/** The terminal that runs a preview's server, standing in front of its window. */
const TERM = { x: 16, left: -4, w: 40, h: 24, t: 2.4, foot: WINDOW.foot };

/** The preview's server isn't running: its window dark, and in front the terminal that runs it, stopped, the caret waiting at its prompt. */
export const previewServer = () =>
  onWindow(
    "A preview's window standing dark, and in front of it the terminal that runs its server, its last lines still and its prompt waiting, the caret blinking: the server isn't running.",
    (k, face) => [address(k, face), k.glass(face, page(face))],
    {
      points: [
        [TERM.x - 3, TERM.left, 0],
        [TERM.x + TERM.t + 3, TERM.left - TERM.w, 0],
      ],
      round: (k) => {
        const term = k.pane(TERM);
        const { face } = term;
        return {
          front: [
            term.body,
            k.glass(face, { u: 0.8, v: 0.8, w: face.w - 1.6, h: face.h - 1.6 }),
            k.glyph(face, "terminal", 3.4, 3.6, 2.6, "lo"),
            k.paragraph(face, 3, 8, [22, 16, 26], "lo"),
            k.words(face, 3, 15.5, 1.6, "mid"),
            k.caret(face, 6, 15.5, 2),
          ].join(""),
        };
      },
    }
  );

/** The preview's machine isn't answering: its window dark, the laptop it runs on shut in front of it. */
export const previewMachine = () =>
  onWindow(
    "A preview's window standing dark, and in front of it the laptop that serves it, its lid shut and its sleep light breathing: the machine isn't answering.",
    (k, face) => [address(k, face), k.glass(face, page(face))],
    laptopAway
  );

/** The hub can't reach the preview: its window dark, its cable from the hub pulled out. */
export const previewHub = () =>
  cutWindow(
    "A preview's window standing dark. Behind it the hub stands on its feet, and the cable from it lies on the ground, its plug pulled out of the window's port, which glows where it plugs in.",
    (k, face) => [address(k, face), k.glass(face, page(face))]
  );

/** This version is gone: the preview's window empty, an archive lit at its middle. */
export const previewGone = () =>
  marked(
    "A preview's window with its page empty, an archive box lit at its middle: the version it showed is gone and can't come back.",
    "archive",
    false
  );

/** The page never drew: the preview's window blank, its load bar stopped partway, the part it filled lit. */
export const previewStalled = () =>
  onWindow(
    "A preview's window with its page blank and its load bar under the address stopped a third of the way, the part it filled lit: the page never drew.",
    (k, face) => [
      address(k, face),
      k.tray(face, page(face)),
      k.litLine(
        face,
        [
          [0, 5.4],
          [face.w * 0.34, 5.4],
        ],
        0.05
      ),
    ]
  );
