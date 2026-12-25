/**
 * Encode a URI as the QR the kit's QrCode draws: a dot a module, the three
 * finder eyes apart, and the middle kept clear for Caw's head. Error
 * correction Q (25%) reads past that gap in every reader tried: at M (15%)
 * ZBar lost most of a passkey's codes (Apple's Vision none), 2026-12-25.
 */
import { encode, QrCodeDataType } from "uqr";

/** The quiet zone's modules, inside the plate. */
const QUIET = 2;

/** The head's side, as a share of the code's. */
const HEAD_SHARE = 0.18;

/** How many handfuls the dots come in: each moves as one, so a thousand dots cost this many animations. */
const HANDFULS = 32;

/** How far a handful starts from its place, in modules. */
const SCATTER = 7;

/** A dot as wide as its module. */
const DOT = "a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0z";

interface Handful {
  /** Its start, modules from its place. */
  dx: number;
  dy: number;
  /** An SVG `d` of its dots. */
  path: string;
  /** Its place in the order the handfuls move in, 0 to 1. */
  turn: number;
}

export interface QrCode {
  /** The finder eyes' top-left corners. */
  eyes: { x: number; y: number }[];
  handfuls: Handful[];
  /** The head's side, in modules. */
  head: number;
  /** The total side length including the quiet zone. */
  size: number;
}

export function qrPath(uri: string): QrCode {
  const { data, size, types } = encode(uri, { ecc: "Q", border: QUIET });
  const side = size - QUIET * 2;
  // Odd, so it centres on a module.
  const head = Math.floor((side * HEAD_SHARE) / 2) * 2 + 1;
  const middle = (size - 1) / 2;
  const clear = head / 2 + 0.5;
  const paths = Array.from({ length: HANDFULS }, () => "");
  data.forEach((row, y) => {
    row.forEach((on, x) => {
      const underHead =
        Math.abs(x - middle) < clear && Math.abs(y - middle) < clear;
      if (on && !underHead && types[y]?.[x] !== QrCodeDataType.Position) {
        // Neighbours in different handfuls, the same ones for the same code.
        const at = (x * 13 + y * 7 + x * y) % HANDFULS;
        paths[at] += `M${x} ${y + 0.5}${DOT}`;
      }
    });
  });
  const far = size - QUIET - 7;
  return {
    size,
    head,
    eyes: [
      { x: QUIET, y: QUIET },
      { x: far, y: QUIET },
      { x: QUIET, y: far },
    ],
    handfuls: paths.map((path, index) => {
      // The golden angle spreads their starts evenly round their places.
      const angle = index * 2.4;
      return {
        path,
        dx: Math.cos(angle) * SCATTER,
        dy: Math.sin(angle) * SCATTER,
        turn: index / HANDFULS,
      };
    }),
  };
}
