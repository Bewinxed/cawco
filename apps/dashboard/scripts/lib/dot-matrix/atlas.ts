/**
 * The dot-matrix strips' masks as one raster atlas per stylesheet
 * (scripts/dot-matrix.ts), a pixel per cell: each frame of each strip is
 * its grid's cells, their alpha the cell's level, the lit cells and the
 * unlit ones each a region of their own. A strip reads its region scaled by
 * its grid's pitch with no smoothing (`image-rendering: pixelated`), so a
 * cell is a pitch-square block at its level, and a tile of one dot square
 * per pitch, repeated (`gridTile`), cuts each block to its square
 * (`mask-composite: intersect`). Every square stands on whole CSS pixels,
 * so at a whole device pixel ratio each is whole device pixels at its
 * level, as the SVG masks drew them with `shape-rendering: crispEdges` and
 * a `stroke-opacity`. Each SVG mask in a data URL was a document of its
 * own, built as the page was first laid out (23 distinct strips on a
 * session page's first screen, 15ms of its first layout at 1x); the atlas
 * is one small picture, decoded once and read by every strip, in a data URL
 * still, so it reaches a shadow root's tree and a frame's.
 */

import { crc32 } from "node:zlib";

/** Cells of one alpha, each at its [column, row] in its region. */
export interface Layer {
  alpha: number;
  cells: [number, number][];
}

interface Placed {
  layers: Layer[];
  x: number;
  y: number;
}

export class Atlas {
  /** The atlas's width in cells: regions are shelved left to right within it. */
  readonly width: number;
  height = 0;
  #x = 0;
  #shelf = 0;
  readonly #placed: Placed[] = [];

  constructor(width: number) {
    this.width = width;
  }

  /** Places a `w` × `h` cell region drawing `layers`; answers its top left corner, in cells. */
  place(w: number, h: number, layers: Layer[]): [number, number] {
    if (this.#x + w > this.width) {
      this.#x = 0;
      this.#shelf = this.height;
    }
    const at: [number, number] = [this.#x, this.#shelf];
    this.#x += w;
    this.height = Math.max(this.height, this.#shelf + h);
    this.#placed.push({ x: at[0], y: at[1], layers });
    return at;
  }

  /** The atlas as a PNG in a CSS `url()`. */
  url(): string {
    const stride = 1 + this.width * 2;
    const rows = new Uint8Array(stride * this.height);
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        rows[y * stride + 1 + x * 2] = 255;
      }
    }
    for (const { x, y, layers } of this.#placed) {
      for (const { alpha, cells } of layers) {
        for (const [cx, cy] of cells) {
          rows[(y + cy) * stride + 1 + (x + cx) * 2 + 1] = alpha;
        }
      }
    }
    return pngUrl(this.width, this.height, rows);
  }
}

/** A level as the SVG's `stroke-opacity` drew it: its alpha byte. */
export const alphaOf = (level: number): number =>
  Math.min(255, Math.round(level * 255));

/** A grid's tile, `pitch` px square: its one dot square, `dot` px, opaque at its top left. */
export function gridTile(pitch: number, dot: number): string {
  const stride = 1 + pitch * 2;
  const rows = new Uint8Array(stride * pitch);
  for (let y = 0; y < pitch; y += 1) {
    for (let x = 0; x < pitch; x += 1) {
      rows[y * stride + 1 + x * 2] = 255;
      rows[y * stride + 1 + x * 2 + 1] = x < dot && y < dot ? 255 : 0;
    }
  }
  return pngUrl(pitch, pitch, rows);
}

const chunk = (type: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};

/**
 * `bytes` as a zlib stream of stored blocks (RFC 1950, RFC 1951 §3.2.4):
 * the same bytes from any machine, which no compressor's own choices vary.
 */
function stored(bytes: Uint8Array): Uint8Array {
  const BLOCK = 65_535;
  const blocks = Math.max(1, Math.ceil(bytes.length / BLOCK));
  const out = new Uint8Array(2 + blocks * 5 + bytes.length + 4);
  out.set([0x78, 0x01], 0);
  let at = 2;
  for (let i = 0; i < blocks; i += 1) {
    const part = bytes.subarray(i * BLOCK, (i + 1) * BLOCK);
    // The block's header: last or not, stored; its length and the length's
    // ones' complement, each little-endian.
    const inverse = BLOCK - part.length;
    out[at] = i === blocks - 1 ? 1 : 0;
    out[at + 1] = part.length % 256;
    out[at + 2] = Math.floor(part.length / 256);
    out[at + 3] = inverse % 256;
    out[at + 4] = Math.floor(inverse / 256);
    out.set(part, at + 5);
    at += 5 + part.length;
  }
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65_521;
    b = (b + a) % 65_521;
  }
  new DataView(out.buffer).setUint32(at, b * 65_536 + a);
  return out;
}

/**
 * A gray-and-alpha PNG of `rows` (each a filter byte of none, then its
 * pixels), in a CSS `url()`, its rows stored: the committed sheet is what
 * any machine makes, and the sheet's own compression in transfer takes the
 * repeats out.
 */
function pngUrl(w: number, h: number, rows: Uint8Array): string {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, w);
  view.setUint32(4, h);
  header.set([8, 4, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", stored(rows)),
    chunk("IEND", new Uint8Array()),
  ];
  const bytes = Buffer.concat(parts);
  return `url("data:image/png;base64,${bytes.toString("base64")}")`;
}
