/**
 * A file an element shows and the dashboard also reads: its address for the
 * element (`href`) and the request that reads it (`ask`), its answer read by
 * hub-read's file readers (`hubFileRead`, `hubFileAsk`): an output's words, a captions
 * file's text, the hub's refusal when a picture or a clip doesn't load.
 */
import { hubPath } from "@cawco/hub/client";
import type { HubAnswer } from "./hub-read";

export interface ServedFile {
  /** The request for the file `href` names, as Eden's client hands its answer back: its bytes, as a Blob (hub-read `fileOf`), which no data reader takes. */
  ask: () => Promise<HubAnswer<Blob>>;
  /** Its address, for an element's `src` or a link. */
  href: string;
}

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
    get: (options: { query: Q }) => Promise<HubAnswer<Blob>>;
  },
  query: Q
): ServedFile {
  return {
    href: hubPath(route, asText(query)),
    ask: () => route.get({ query }),
  };
}
