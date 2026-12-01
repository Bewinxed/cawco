/**
 * A session's empties, each the session's own pane in the state its words
 * say: a transcript with nothing said yet, one the hub couldn't read, one
 * whose machine is offline, one no machine has, Caw's panel before a
 * conversation starts, and the files a session shares, with none yet.
 */
import type { Face, Rect } from "./parts";
import { cutWindow, laptopAway, onSheet, onWindow, type Parts } from "./stage";

/** The transcript's room on a pane's face: under the head bar, over the composer. */
const room = (face: Face): Rect => ({
  u: 1.2,
  v: 5.4,
  w: face.w - 2.4,
  h: face.h - 12,
});

/** Earlier turns, quiet: a message from the person on the right, the agent's reply on the left. */
function turns(k: Parts, face: Face) {
  const r = room(face);
  return [
    k.L(
      k.rect(face, { u: r.u + r.w - 26, v: r.v + 3, w: 24, h: 5 }, 2),
      "faint"
    ),
    k.words(face, r.u + r.w - 23, r.v + 5.5, 17, "faint"),
    k.paragraph(face, r.u + 3, r.v + 12, [40, 46, 30], "faint"),
    k.paragraph(face, r.u + 3, r.v + 22, [36, 22], "faint"),
  ].join("");
}

/** No messages yet: one session's pane, its transcript empty, the caret blinking in its composer. */
export const transcript = () =>
  onWindow(
    "One session's pane: its head bar with the agent's mark and title, its transcript empty, nothing said yet, and its composer at its foot, the caret blinking where the first message goes.",
    (k, face) => [
      k.sessionHead(face),
      k.tray(face, room(face)),
      k.composer(face, { caret: true }),
    ]
  );

/** This transcript couldn't be read: the pane blank, its cable from the hub pulled out of its port. */
export const transcriptUnread = () =>
  cutWindow(
    "One session's pane with its transcript blank: it couldn't be read. Behind it the hub stands on its feet, and the cable from it lies on the ground, its plug pulled out of the pane's port, which glows where it plugs in.",
    (k, face) => [
      k.sessionHead(face),
      k.tray(face, room(face)),
      k.composer(face),
    ]
  );

/** This machine is offline: the session's pane, its last turns dimmed and its state's dot out, its laptop shut in front of it. */
export const sessionOffline = () =>
  onWindow(
    "One session's pane with its last turns dimmed and its state's dot out, and in front of it the laptop it runs on, its lid shut and its sleep light breathing: the machine is offline.",
    (k, face) => [k.sessionHead(face), turns(k, face), k.composer(face)],
    laptopAway
  );

/** This session isn't reachable: the pane dark, a search lit at its middle. */
export const sessionMissing = () =>
  onWindow(
    "One session's pane, dark: no machine the hub reaches has its transcript. A search glyph is lit at its middle.",
    (k, face) => {
      const r = room(face);
      return [
        k.sessionHead(face, { state: "none" }),
        k.glass(face, r),
        k.glyph(face, "search", r.u + r.w / 2, r.v + r.h / 2, 8, "lit"),
        k.composer(face),
      ];
    }
  );

/** Caw's panel before a conversation starts: the starters stacked over the composer, the first lit. */
export const conversation = () =>
  onWindow(
    "Caw's panel before a conversation starts: no message in it, three starter rows stacked over the composer, the first lit.",
    (k, face) => [
      k.sessionHead(face, { state: "none" }),
      k.words(face, 2, 10, 24, "mid"),
      ...[0.8, 0.6, 0.7].map((share, index) => {
        const r: Rect = {
          u: 2,
          v: face.h - 26 + index * 6.4,
          w: face.w - 4,
          h: 5.2,
        };
        const first = index === 0;
        return (
          k.raised(face, r, 0.6, { lit: first, radius: 1 }) +
          k.glyph(
            face,
            "chat",
            r.u + 2.6,
            r.v + 2.6,
            2,
            first ? "hi" : "mid",
            0.6
          ) +
          k.words(
            face,
            r.u + 5.4,
            r.v + 2.6,
            (r.w - 9) * share,
            first ? "mid" : "lo",
            0.6
          )
        );
      }),
      k.composer(face),
    ],
    { pane: { x: 0, left: 22, w: 44, h: 52, t: 2.4, foot: 1.4 } }
  );

/** No files yet: the session's files, a sheet of four empty shelves (pages, canvases, previews, files), Ask the act. */
export const files = () =>
  onSheet(
    "A session's files: four shelves, for its pages, canvases, previews and the files it shares, each with its glyph and name and nothing on it. The Ask button by the search is lit.",
    (k, face) => {
      const shelf = (face.h - 13) / 4;
      return [
        k.field(
          face,
          { u: 3, v: 3, w: face.w - 24, h: 4.6 },
          { mark: "search" }
        ),
        k.button(
          face,
          { u: face.w - 18, v: 3, w: 15, h: 4.6 },
          { mark: "chat", label: 6.5, lit: true }
        ),
        ...(["doc", "layers", "eye", "folder"] as const).map((mark, index) => {
          const v = 10 + index * shelf;
          return (
            k.glyph(face, mark, 5, v + 2, 2.6, "mid") +
            k.words(face, 8, v + 2, 9, "lo") +
            k.tray(face, { u: 3, v: v + 4, w: face.w - 6, h: shelf - 5.5 })
          );
        }),
      ];
    },
    { plan: { x: -30, y: -40, w: 58, d: 80, r: 3 } }
  );
