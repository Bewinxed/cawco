/**
 * The app's own failures, each the window that failed as an object: a page
 * at an address with nothing there, a page that broke, an artifact the hub
 * couldn't send, and an MCP server's sign-in that didn't finish.
 */
import type { Face, Glyph, Rect } from "./parts";
import { cutWindow, onWindow, type Parts } from "./stage";

/** A window's address bar across its top: its three dots, and the address in its field. */
export function address(k: Parts, face: Face) {
  return [
    ...[0, 1, 2].map((index) =>
      k.L(k.circle(face, 2.2 + index * 2.2, 2.6, 0.6), "lo")
    ),
    k.field(face, { u: 9, v: 0.6, w: face.w - 18, h: 4 }, { typed: 22 }),
    k.divider(face, 0, 5.4, face.w, "lo"),
  ].join("");
}

/** The window's page under its address bar. */
export const page = (face: Face): Rect => ({
  u: 1.2,
  v: 6.8,
  w: face.w - 2.4,
  h: face.h - 8,
});

/** A window whose page shows nothing, dark (`glass`) or blank, a glyph lit at its middle. */
export function marked(label: string, mark: Glyph, dark: boolean) {
  return onWindow(label, (k, face) => {
    const r = page(face);
    return [
      address(k, face),
      dark ? k.glass(face, r) : k.tray(face, r),
      k.glyph(face, mark, r.u + r.w / 2, r.v + r.h / 2, 8, "lit"),
    ];
  });
}

/** Page not found: a window at an address, its page empty, a map pin lit at its middle. */
export const pageMissing = () =>
  marked(
    "A window at an address with its page empty: nothing is there. A map pin is lit at its middle.",
    "pin",
    false
  );

/** Something went wrong: a window whose page broke, dark, a warning lit at its middle. */
export const pageFailed = () =>
  marked(
    "A window whose page broke: it stands dark, a warning lit at its middle.",
    "alert",
    true
  );

/** This artifact didn't open: the artifact's window blank, its cable from the hub pulled out. */
export const artifactFailed = () =>
  cutWindow(
    "An artifact's window with its page blank: it didn't open. Behind it the hub stands on its feet, and the cable from it lies on the ground, its plug pulled out of the window's port, which glows where it plugs in.",
    (k, face) => [address(k, face), k.tray(face, page(face))]
  );

/** Sign-in didn't finish: an MCP server's sign-in card in a window, its fields empty, a warning lit by its button. */
export const signInFailed = () =>
  onWindow(
    "A window holding an MCP server's sign-in card: its plug glyph, its two fields empty and its button, and beside the button a warning, lit: the sign-in didn't finish.",
    (k, face) => {
      const r = page(face);
      const card: Rect = {
        u: r.u + r.w / 2 - 16,
        v: r.v + 3,
        w: 32,
        h: r.h - 6,
      };
      const lift = 0.8;
      return [
        address(k, face),
        k.tray(face, r),
        k.raised(face, card, lift, { radius: 1.4 }),
        k.glyph(
          face,
          "plug",
          card.u + card.w / 2,
          card.v + 4.5,
          4,
          "mid",
          lift
        ),
        k.words(face, card.u + 8, card.v + 9.5, 16, "mid", lift),
        ...[12, 16.6].map((v) =>
          k.L(
            k.rect(
              face,
              { u: card.u + 3, v: card.v + v, w: card.w - 6, h: 3.4 },
              0.6,
              lift
            ),
            "lo"
          )
        ),
        k.L(
          k.rect(
            face,
            { u: card.u + 3, v: card.v + 21.6, w: card.w - 12, h: 3.6 },
            1.8,
            lift
          ),
          "mid"
        ),
        k.glyph(
          face,
          "alert",
          card.u + card.w - 4.5,
          card.v + 23.4,
          3.6,
          "lit",
          lift
        ),
      ];
    }
  );
