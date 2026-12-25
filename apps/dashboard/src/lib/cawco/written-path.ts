/**
 * The file a written link's destination names by its path (`[the plan](deal/plan.md)`,
 * `[link](/home/me/app/src/server.ts#L12)`): agents write a file's link as
 * they write its path, and the browser would read it against the page's own
 * address. Null for what is a link: another scheme's or host's address, a
 * place in the page, and a page of the app's own.
 */
import type { RouteId } from "$app/types";

type First<Path> = Path extends `${infer Head}/${string}` ? Head : Path;
/** The first segment of every route the app has, off SvelteKit's own list of them. */
type Section = RouteId extends infer Id
  ? Id extends `/(app)/${infer Rest}`
    ? First<Rest>
    : Id extends `/${infer Rest}`
      ? First<Rest>
      : never
  : never;

/** The app's own addresses, by their first segment: a route added without a line here is a type error. */
const SECTIONS: Record<
  Exclude<Section, "" | "(app)" | "[...missing]">,
  true
> = {
  api: true,
  artifact: true,
  config: true,
  dev: true,
  oauth: true,
  prefs: true,
  preview: true,
  project: true,
  session: true,
  usage: true,
};

/** An address with a scheme or a host, a place in the page, or the app's home. */
const ADDRESS = /^(?:[a-z][a-z0-9+.-]*:|\/\/|[#?]|\/?$)/iu;
/** What ends an address's first segment. */
const SEGMENT_END = /[/?#]/u;
/** What follows a path: a query, a fragment, a line and column. */
const AFTER_PATH = /(?:[?#].*|:\d+(?::\d+)?)$/u;

export const writtenPath = (href: string): string | null => {
  if (
    ADDRESS.test(href) ||
    (href.startsWith("/") &&
      Object.hasOwn(SECTIONS, href.slice(1).split(SEGMENT_END, 1)[0] ?? ""))
  ) {
    return null;
  }
  const path = href.replace(AFTER_PATH, "");
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
