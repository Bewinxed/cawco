/**
 * A file an element shows and the dashboard also reads: its address for the
 * element (`href`) and the request that reads it (`ask`), its answer read by
 * hub-read's file readers (`hubFileRead`, `hubFileAsk`): an output's words, a captions
 * file's text, the hub's refusal when a picture or a clip doesn't load.
 */
import { hubPath } from "@cawco/hub/client";
import { fileAnswerOf, type HubAnswer } from "./hub-read";
import { heldFetch } from "./leaving";

export interface ServedFile {
  /** The request for the file `href` names, as Eden's client hands its answer back: its bytes, as a Blob (hub-read `fileOf`), which no data reader takes. */
  ask: () => Promise<HubAnswer<Blob>>;
  /** Its first byte alone: whether it is served, and the refusal where it isn't. */
  first: () => Promise<HubAnswer<Blob>>;
  /** Its address, for an element's `src` or a link. */
  href: string;
}

/** The header that asks for a file's first byte alone. */
const FIRST_BYTE = { range: "bytes=0-0" };

/** A query as an address spells it. */
const asText = (query: Record<string, string | boolean>) =>
  Object.fromEntries(
    Object.entries(query).map(([name, value]) => [name, String(value)])
  );

/**
 * The file `route` serves for `query`: its address and its read, both made
 * from the one route, so the element and the read never name two files.
 */
export function hubFile<Q extends Record<string, string | boolean>>(
  route: {
    "~path": string;
    get: (options: {
      headers?: Record<string, string>;
      query: Q;
    }) => Promise<HubAnswer<Blob>>;
  },
  query: Q
): ServedFile {
  return {
    href: hubPath(route, asText(query)),
    ask: () => route.get({ query }),
    first: () => route.get({ headers: FIRST_BYTE, query }),
  };
}

/**
 * A file served at an address the page was handed rather than built from a
 * hub route (a message's picture, a kept page's file beside it, a story's
 * stage), read as Eden's client would hand its answer back (hub-read
 * `fileAnswerOf`).
 */
export const fileAt = (href: string): ServedFile => ({
  href,
  ask: async () => await fileAnswerOf(await heldFetch(href)),
  first: async () =>
    await fileAnswerOf(await heldFetch(href, { headers: FIRST_BYTE })),
});
