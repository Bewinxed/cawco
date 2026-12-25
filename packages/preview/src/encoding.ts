/**
 * The encoding a page's bytes are in, found as the HTML standard finds it
 * (html.spec.whatwg.org "encoding sniffing algorithm", html-encoding-sniffer):
 * its byte order mark, else what its answer's Content-Type names, else the
 * `<meta charset>` in its first 1024 bytes, else UTF-8.
 */
import sniffed from "html-encoding-sniffer";

/** A Content-Type's charset, quoted or not. */
const CHARSET = /;\s*charset\s*=\s*"?([^\s";]+)/iu;
/**
 * The encodings CawCo's tag can't be written into as it is: in UTF-16 and,
 * after an escape, in ISO-2022-JP an ASCII byte is no letter of its own, and
 * `replacement` is what a browser refuses to read. In every other one the
 * standard names, ASCII bytes are ASCII.
 */
const NOT_ASCII = new Set([
  "UTF-16LE",
  "UTF-16BE",
  "ISO-2022-JP",
  "replacement",
]);

const encodingOf = (bytes: Uint8Array, contentType: string | null): string => {
  const label = contentType?.match(CHARSET)?.[1];
  const found = sniffed(bytes, {
    ...(label === undefined ? {} : { transportLayerEncodingLabel: label }),
    defaultEncoding: "UTF-8",
  });
  return found === "replacement" ? "UTF-8" : found;
};

/** A page as its server sent it: its bytes, the encoding they are in, and its words. */
export interface SentPage {
  bytes: Uint8Array;
  encoding: string;
  text: string;
}

/** `bytes` read in the encoding they are in; `contentType`, their answer's, null where whoever serves them says none of its own. */
export const readPage = (
  bytes: Uint8Array,
  contentType: string | null
): SentPage => {
  const encoding = encodingOf(bytes, contentType);
  // Every encoding the standard names is one Bun decodes; its type lists fewer.
  const decoder = new TextDecoder(encoding as Bun.Encoding);
  return { bytes, encoding, text: decoder.decode(bytes) };
};

/** Whether a page in `encoding` goes to the browser in its own bytes, CawCo's tag written among them, rather than written again in UTF-8. */
export const keepsBytes = (encoding: string): boolean =>
  encoding !== "UTF-8" && !NOT_ASCII.has(encoding);

/** The Content-Type that goes on with a page whose answer said `contentType`: its charset where the page went in its own bytes ({@link keepsBytes}), else UTF-8. */
export const typeSent = (contentType: string | null): string => {
  const encoding = encodingOf(new Uint8Array(), contentType);
  return typeIn(keepsBytes(encoding) ? encoding : "UTF-8");
};

/** The Content-Type of a page in `encoding`. */
export const typeIn = (encoding: string): string =>
  `text/html; charset=${encoding.toLowerCase()}`;
