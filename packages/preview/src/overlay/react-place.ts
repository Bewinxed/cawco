/**
 * Where a React element is written, read at run time off its fiber: its own
 * place (the opening tag of the host element), its use sites (each
 * component it stands in, where that component is used, innermost first)
 * and the components round it (each between it and the element it stands
 * in, which may have been given it to draw, as Radix's Slot is), on any
 * React and bundler, for an element no stamp places (a project's own dev
 * server, Next 15, a library's root).
 *
 * Read with bippy (`bippy/source`, MIT) and only by its exact reads (Tune
 * plan v3 §1.2, Phase 0 check C4):
 * - React 18 and older: the fiber's `_debugSource`, the place itself.
 * - React 19: the fiber's own `_debugStack`, captured where its element was
 *   created, when React marked it as made inside a render (its bottom
 *   frame; `formatOwnerStack` is empty otherwise, as for a root rendered by
 *   `createRoot().render`), its first frame mapped back to the file:
 *   - a module the page loaded, through its source map, read with bippy's
 *     `getSourceMap` and `getSourceFromSourceMap`. bippy looks a 1-based
 *     stack column up as 0-based and answers the map's 0-based column, so
 *     the column goes in less one and comes out plus one; and a source
 *     named bare (Vite's `Body.tsx`) is resolved against the module's
 *     address, as the source map spec has it. A map of lines alone
 *     (Rsbuild's `cheap-module-source-map` in development) gives every place
 *     column 1: the column is where the line, in the source the map carries,
 *     opens the one tag the element is written with;
 *   - a frame bippy can't fetch (webpack's `webpack-internal:` eval
 *     modules, a server component's replayed `about://React/Server/…`)
 *     through Next's own dev endpoint, `/__nextjs_original-stack-frames`.
 * bippy's other reads (an owned child's frame, the owner stack by a
 * component's name) answer somewhere near the place, never at it, and are
 * not used.
 *
 * A React 19 fiber kept across a hot update of the component that wrote
 * it still holds the stack of the old code ({@link stale}), of whichever
 * element stood at its index then. The element it was last rendered from
 * holds the new one's, and stands in the props of the fiber round it
 * ({@link elementOf}): it is read there. One a component returns itself is
 * kept nowhere: its line is the one it had, told by where the old code
 * wrote it, once that is followed to where the file has it now
 * ({@link reactPlaceReader} `follow`), and none till then. A use site keeps
 * its old one, which the host refuses as its file has changed.
 *
 * React 19 captures a stack for the first 10,000 elements made in a second
 * and gives every one after the same empty one (react-jsx-dev-runtime
 * `recentlyCreatedOwnerStacks`): the last rows of a long table, or of a
 * short one drawn twice in a second by two files' updates. One a tag of the
 * same component's was given is placed by that tag, whose own place is
 * known: React keeps what a tag is given in the order its code lists it
 * ({@link handedIn}), and the host, which reads the code, says which tag
 * that is, or that it can't, as of what a function the component calls
 * made. One no tag was given, the component's own root, is placed by
 * another like it ({@link likeOf}), where the component makes its type at
 * one place in its code ({@link madeOnce}) and every root of it React kept
 * says that one. Else its place isn't known, and a use site without one
 * ends what is known of the way out: the next is another component's.
 *
 * WebKit keeps no frame of a function that returns a call, as ES2015 has it
 * run one in that function's place: `return <Comp />` leaves a stack that
 * says no place, though that it was made in a render, which the one stack
 * React gives past its 10,000 doesn't ({@link returnedStack}); and `rows.map((row) => <Row />)` one that says where the
 * `map` is called. The host, which reads the code, says which tag that is
 * ({@link Unlined}), by the component that ran or the call.
 *
 * Each module's map is fetched once and kept until that module's hot
 * update; a read waits at most {@link PLACE_DEADLINE_MS} for its maps and
 * Next's answers, and is no place past it (a later read finds the map kept).
 * A place read here is the page's word only: the host confirms the file has
 * the tag opening there before anything writes at it (stage-host
 * place-confirm.ts).
 */

import type { TuneMayBe, TuneUnlined } from "@cawco/core/stage-tune";
import {
  formatOwnerStack,
  getSourceFromSourceMap,
  getSourceMap,
  parseStack,
  type SourceMap,
  type StackFrame,
} from "bippy/source";
import { z } from "zod";

/** A place in a file the person wrote: from the project's root (or absolute where a map names it so), line and column 1-based. */
interface ReactPlace {
  column: number;
  file: string;
  line: number;
}

/** Where a component an element stands in is used: the place of its tag, and its name. */
interface ReactUse extends ReactPlace {
  /** The component that uses it, by name; empty for a root's. */
  by: string;
  component: string;
  /** Read off an element last rendered, so it is a place of the code the page runs now, whenever the page loaded. */
  current: boolean;
}

/** A component an element stands in whose use site nothing says by the code that stands. */
interface ReactUnsaid {
  /** The component that uses it, by name: no use site another writes is its. */
  by: string;
  component: string;
  /** How many components stand between the element and it. */
  depth: number;
}

/** A component round an element, by the tag that uses it, and the use sites above that one, innermost first. */
interface ReactWrap {
  place: ReactUse;
  uses: ReactUse[];
}

/** An element's places as read now: its own (none where React keeps none), and the use sites above it, innermost first, as far out as each has a place: the next one out is another component's. */
interface ReactPlaces {
  /** The innermost component it stands in, by name, whether or not a place is known. */
  component?: string;
  /** Whether `own` is a place of the code the page runs now ({@link ReactUse.current}). */
  current: boolean;
  own: ReactPlace | null;
  /** The use sites past the first that has no place. */
  past: ReactUse[];
  /** One with no place, and one of code hot-updated since, which `uses` names by its old place. */
  unsaid: ReactUnsaid[];
  uses: ReactUse[];
  /** The components round it, innermost first; null where the place of one isn't known. */
  wraps: ReactWrap[] | null;
}

/**
 * How long a read waits for the maps and Next's answers it needs, set by
 * Tune's rework (Phase 4): past it a place is not used for a write. C4's
 * scaffolds answered cold in 0–21 ms; a large app's first chunk map takes
 * longer to fetch and decode.
 */
// @limit external: Tune plan v3 Phase 4's deadline on a run-time place
const PLACE_DEADLINE_MS = 4000;

/** What React keeps on a fiber of a dev build that this reads. */
interface Fiber {
  _debugOwner?: Fiber | ServerComponent | null;
  /** React 18 and before: where its element is written. */
  _debugSource?: {
    columnNumber?: number;
    fileName: string;
    lineNumber: number;
  };
  /** React 19: an Error captured where its element was created. */
  _debugStack?: unknown;
  /** When it was last rendered from anew, in a build that times it. */
  actualStartTime?: number;
  /** Its other copy: React renders into one while the other stands on screen. */
  alternate?: Fiber | null;
  child?: Fiber | null;
  /** The type of the element the fiber was made for; a hot update leaves it, and moves `type` on. */
  elementType?: unknown;
  /** Its place among the children its parent was given. */
  index: number;
  /** The props it was last rendered with: its element's own object. */
  memoizedProps?: unknown;
  return?: Fiber | null;
  sibling?: Fiber | null;
  /** On a root's own fiber, the root, with the fiber that stands of the two. */
  stateNode?: unknown;
  tag: number;
  type?: unknown;
}

/** An element as a component's render makes it, as far as this reads it. */
interface Made {
  _debugStack?: unknown;
  $$typeof?: symbol;
  props?: unknown;
}

/** A server component in a fiber's owners (React's `ReactComponentInfo`): its name, its own owner, and where its element was created. */
interface ServerComponent {
  debugStack?: unknown;
  name?: string;
  owner?: Fiber | ServerComponent | null;
}

const isFiber = (owner: Fiber | ServerComponent): owner is Fiber =>
  typeof (owner as Fiber).tag === "number";

/** React's tag of a `memo` of a plain function, whose fiber's `type` is the function inside. */
const SIMPLE_MEMO = 15;

/**
 * Whether a component's code was hot-updated since its fiber was made: React
 * moves a kept fiber's `type` on to the new code (`resolveTypeForHotReloading`
 * in `createWorkInProgress`) and leaves its `elementType`, which stands for
 * the same code until then (a `memo`'s by the function inside, a `lazy`'s by
 * what it loaded).
 */
const swapped = (fiber: Fiber): boolean => {
  const made = loaded(fiber.elementType);
  const code =
    fiber.tag === SIMPLE_MEMO
      ? (made as { type?: unknown } | undefined)?.type
      : made;
  return code !== undefined && code !== null && code !== fiber.type;
};

/** React's tags of the fibers that run a component's code: a function's, a class's, a `forwardRef`'s, a `memo`'s. */
const COMPONENTS: ReadonlySet<number> = new Set([0, 1, 11, 14, SIMPLE_MEMO]);
/** React's tags of the fibers an element stands in: a root, a portal, and a host element's, a hoisted and a page's own (`<html>`) among them. */
const HOLDERS: ReadonlySet<number> = new Set([3, 4, 5, 26, 27]);

/** The components round `fiber`'s element: those between it and the element it stands in, innermost first. */
function roundOf(fiber: Fiber): Fiber[] {
  const out: Fiber[] = [];
  for (let at = fiber.return; at && !HOLDERS.has(at.tag); at = at.return) {
    if (COMPONENTS.has(at.tag)) {
      out.push(at);
    }
  }
  return out;
}

/** React's mark of a `lazy` type: a client component a server component renders is one. */
const LAZY = Symbol.for("react.lazy");

/**
 * A type as React renders it: a `lazy` one by what it loaded, as React
 * resolves it (`resolveLazy`), which a fiber that rendered has; null where
 * it can't be read.
 */
function loaded(type: unknown): unknown {
  const lazy = type as {
    $$typeof?: symbol;
    _init?: (payload: unknown) => unknown;
    _payload?: unknown;
  } | null;
  if (lazy?.$$typeof !== LAZY || typeof lazy._init !== "function") {
    return type;
  }
  try {
    return lazy._init(lazy._payload);
  } catch {
    return null;
  }
}

/** Whether either of a fiber's two copies (the one on screen and the one React works on) was hot-updated: an element may hold either. */
const eitherSwapped = (fiber: Fiber): boolean =>
  swapped(fiber) || (!!fiber.alternate && swapped(fiber.alternate));

/**
 * Whether a React 19 fiber's stack may predate its file as it stands: React
 * keeps the stack captured when the fiber was made (`createFiberFromElement`)
 * and doesn't take a kept fiber's new element's, so once the component whose
 * render wrote it is hot-updated, the stack names a line of the old code.
 * React 18 sets `_debugSource` from each render's element.
 */
const stale = (fiber: Fiber): boolean => {
  const owner = fiber._debugOwner;
  return (
    fiber._debugSource === undefined &&
    !!owner &&
    isFiber(owner) &&
    eitherSwapped(owner)
  );
};

/** What React keeps on host element `el` under a name that begins with `name`. */
const keptOn = (el: Element, name: string): unknown => {
  const key = Object.keys(el).find((each) => each.startsWith(name));
  return key ? (el as unknown as Record<string, unknown>)[key] : undefined;
};

/** The fiber React keeps on a host element it rendered. */
const fiberOf = (el: Element): Fiber | undefined =>
  keptOn(el, "__reactFiber$") as Fiber | undefined;

/** Whether two fibers are one, by either of its copies. */
const isSame = (a: Fiber, b: Fiber): boolean => a === b || a.alternate === b;

const hasChild = (parent: Fiber, child: Fiber): boolean => {
  for (let at = parent.child; at; at = at.sibling) {
    if (at === child) {
      return true;
    }
  }
  return false;
};

/**
 * The fibers that stand on screen from `el`'s own out to its root. React
 * keeps two copies of each and points at either, so which stands is told by
 * what it holds: the element's, the props it was last drawn with; each one
 * out, the one before it among its children.
 */
function standingFrom(el: Element): Fiber[] {
  const fiber = fiberOf(el);
  const props = keptOn(el, "__reactProps$");
  const out: Fiber[] = [];
  let at = [fiber, fiber?.alternate].find(
    (one) => one?.memoizedProps === props
  );
  while (at) {
    const inner = at;
    out.push(inner);
    at = [inner.return, inner.return?.alternate].find(
      (one) => one && hasChild(one, inner)
    );
  }
  return out;
}

/** The element `fiber` was last rendered from, where the fiber round it (`parent`) was given it: in its children, or, for a fragment or a list, as them. Null where it was given none that has the fiber's own props. */
function elementOf(fiber: Fiber, parent: Fiber | undefined): Made | null {
  const given = parent?.memoizedProps as
    (Made & { children?: unknown }) | unknown[] | null | undefined;
  const children =
    Array.isArray(given) || given?.$$typeof ? given : given?.children;
  const one = (Array.isArray(children) ? children[fiber.index] : children) as
    Made | null | undefined;
  return one && one.props === fiber.memoizedProps ? one : null;
}

/** React's tag of a fragment's fiber, and of the one it stands a list of elements in. */
const FRAGMENT = 7;

/**
 * How the tag that made fiber `by` was given the element `one` was last
 * rendered from ({@link Handed}): it holds that element's own props, the
 * very object. React freezes the list of what a tag's code lists inside it,
 * and stands a list given among them, or in place of them, in a fragment.
 * Null where `by` wasn't given it as it stands.
 */
function handedIn(by: Fiber, one: Fiber): Handed | null {
  const own = one.memoizedProps;
  const is = (made: unknown): boolean =>
    !!own && (made as Made | null | undefined)?.props === own;
  const round = one.return;
  const list =
    round?.tag === FRAGMENT && Array.isArray(round.memoizedProps)
      ? round.index
      : null;
  for (const [prop, given] of Object.entries(by.memoizedProps ?? {})) {
    if (is(given)) {
      return { index: null, listed: false, prop, size: null };
    }
    if (!Array.isArray(given)) {
      continue;
    }
    if (is(given[one.index])) {
      return Object.isFrozen(given)
        ? { index: one.index, listed: false, prop, size: given.length }
        : { index: null, listed: true, prop, size: null };
    }
    const among: unknown = list === null ? null : given[list];
    if (Array.isArray(among) && is(among[one.index])) {
      return { index: list, listed: true, prop, size: given.length };
    }
  }
  return null;
}

/** A frame as a dev server's stack names it: its script's address, line and column, 1-based. */
interface Frame {
  /** Set where it is the call a callback was handed to, whose own frame the browser kept none of ({@link TAIL_CALLS}). */
  callback?: true;
  column: number;
  line: number;
  url: string;
}

/** The schemes Next's dev endpoint answers for: webpack's eval modules and React's server replays. */
const NEXT_FRAME = /^(?:webpack-internal:|about:\/\/React\/|rsc:\/\/React\/)/u;
/** React's address of a replayed server frame, before the server's own file (react-grab's `devirtualizeServerUrl`). */
const SERVER_REPLAY = /^(?:about|rsc):\/\/React\/[^/]+\//u;
const HTTP = /^https?:/u;
/** A source a map names by its own scheme, or from the root. */
const SCHEMED = /^(?:[a-z][\w+.-]*:|\/)/iu;

/** Vite's client's own path, past the base it is served under. */
const VITE_CLIENT = /@vite\/client$/u;
/** A webpack source's path before the project's files (`webpack://<app>/./src/…`). */
const WEBPACK_ROOT = /^\/+(?:\.\/)?/u;
/** A Turbopack source's path before the project's files (`turbopack:///[project]/src/…`). */
const TURBOPACK_ROOT = /^\/+(?:\[project\]\/)?/u;
/** An address with a scheme (`http://`, `file:///`, `webpack://`, `turbopack:///`), not a path (a Windows drive's included). */
const ADDRESS = /^[a-z][\w+.-]*:\/\//iu;
/** Turbopack's name of the project's root before a file in it. */
const TURBOPACK_PROJECT = /^\[project\]\//u;
/** Next's static chunks' path, after the base it is served under. */
const NEXT_STATIC = /^(.*?)\/_next\/static\//u;

/** The text of an Error's stack as the engine prints it: a page's own formatter (source-map-support's) would print another shape. */
const stackText = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return typeof error === "string" ? error : "";
  }
  const engine = Error as { prepareStackTrace?: unknown };
  const prepare = engine.prepareStackTrace;
  engine.prepareStackTrace = undefined;
  try {
    return String(error.stack ?? "");
  } finally {
    engine.prepareStackTrace = prepare;
  }
};

const frameOf = (frame: StackFrame | undefined): Frame | null =>
  frame?.fileName &&
  frame.lineNumber !== undefined &&
  frame.columnNumber !== undefined
    ? {
        url: frame.fileName,
        line: frame.lineNumber,
        column: frame.columnNumber,
      }
    : null;

/** Whether this browser runs a call a function returns in that function's place, with no frame of it (JavaScriptCore alone does): read off a stack of its own. */
const TAIL_CALLS = (() => {
  const thrown = () => new Error("tail").stack ?? "";
  const returnsIt = () => thrown();
  return !returnsIt().includes("returnsIt");
})();
/** A frame of the browser's own code, first in a stack: what it called left no frame. */
const NATIVE_FIRST = /^[^\n]*\[native code\]/u;
/** React's mark of a stack captured inside a render. */
const RENDERED = /react[-_]stack[-_]bottom[-_]frame/u;

/** What a stack says of where an element was created: its frame, and that as text ({@link frameSaid}). */
interface Created {
  frame: Frame | null;
  said: string;
}
/** Each stack's, read once: every look at an element asks for its own and each of its use sites'. */
const created = new WeakMap<object, Created>();

/**
 * Where an element was created: the first frame of its stack past React's
 * own JSX call, where React marked the stack as made inside a render (a
 * fiber's `_debugStack`, a server component's `debugStack`, replayed in the
 * page with the same frames); none otherwise.
 */
function createdAt(stack: unknown): Created {
  const key = typeof stack === "object" ? stack : null;
  const kept = key && created.get(key);
  if (kept) {
    return kept;
  }
  const text = formatOwnerStack(stackText(stack));
  const first = frameOf(parseStack(text).find((one) => one.fileName));
  const frame: Frame | null =
    first && TAIL_CALLS && NATIVE_FIRST.test(text)
      ? { ...first, callback: true }
      : first;
  const read = {
    frame,
    said: frame ? `${frame.url}:${frame.line}:${frame.column}` : "",
  };
  if (key) {
    created.set(key, read);
  }
  return read;
}
const creationFrame = (stack: unknown): Frame | null => createdAt(stack).frame;
/** Where the code a stack was captured in creates its element, as text: the module by its address, its version with it, and the place in it. Empty for a stack that says none. */
const frameSaid = (stack: unknown): string => createdAt(stack).said;

/** Whether `stack` says no place because the component that made the element returned it ({@link TAIL_CALLS}). */
const returnedIt = (stack: unknown): boolean =>
  TAIL_CALLS &&
  RENDERED.test(stackText(stack)) &&
  creationFrame(stack) === null;

/** What a tag was given an element by, as React keeps it (core `TuneUnlined` `within`). */
type Handed = Pick<
  NonNullable<TuneUnlined["within"]>,
  "index" | "listed" | "prop" | "size"
>;
/** What an element was made as: a host element's tag, or a component's name (`tag` null). */
type MadeAs = Pick<TuneUnlined, "name" | "tag">;
/** An element or a component's use with no line kept, as the host is asked where it is written (core stage-tune `TuneUnlined`): by the use sites of the component that made it, by the call whose callback did, or by the tag of the same component's that was given it; a Vue component's, by what its use gives it. */
export type Unlined = Omit<TuneUnlined, "calls"> & { calls: ReactUse[] };
/** Where each of some is written, or each place it may be; null for one that can't be told. */
export type AskUnlined = (
  asked: readonly Unlined[]
) => Promise<readonly Answered[]>;

/**
 * The base a Vite dev server serves the project under (`base`, `/` by
 * default), read off its client's script; `/` on any other server.
 */
function servedBase(): string {
  const client = document.querySelector<HTMLScriptElement>(
    'script[src*="/@vite/client"]'
  );
  return client ? new URL(client.src).pathname.replace(VITE_CLIENT, "") : "/";
}

/**
 * A source map's source as a file from the project's root: a dev server's
 * address by its path (Vite's `/@fs/` outside the root as the absolute
 * path), webpack's and Turbopack's own schemes past their project prefix,
 * `file:` as its path, Turbopack's bare `[project]/` past it.
 */
function projectFile(source: string): string {
  if (!ADDRESS.test(source)) {
    // A path (React 18's `_debugSource`), Turbopack's own name for the project's root before it.
    return source.replace(TURBOPACK_PROJECT, "");
  }
  const url = new URL(source);
  const path = decodeURIComponent(url.pathname);
  switch (url.protocol) {
    case "file:":
      return path;
    case "webpack:":
      return path.replace(WEBPACK_ROOT, "");
    case "turbopack:":
      return path.replace(TURBOPACK_ROOT, "");
    default: {
      if (path.startsWith("/@fs/")) {
        return path.slice("/@fs".length);
      }
      const base = servedBase();
      return path.startsWith(base) ? path.slice(base.length) : path.slice(1);
    }
  }
}

/** The base Next serves the page under (its `basePath`), read off its own chunks' addresses. */
function nextBase(): string {
  for (const script of document.scripts) {
    const at = script.src && new URL(script.src).pathname.match(NEXT_STATIC);
    if (at) {
      return at[1] ?? "";
    }
  }
  return "";
}

/** A module's address without the version Vite's hot updates add (`?t=`): the module it is. */
const moduleOf = (url: string): string => {
  const at = new URL(url);
  at.searchParams.delete("t");
  return at.href;
};

/** A place found, a library's code no map names (`library`), or none. */
type Placed = ReactPlace | "library" | null;
/** A script of a package's: Vite's prebuilt dependencies, a bundler's chunk or module of one. */
const LIBRARY_URL = /node_modules/u;

/** Each module's map, fetched once: by the module, with the address it was fetched at. A hot update loads the module at a new address, which fetches it again. */
const maps = new Map<string, { map: Promise<SourceMap | null>; url: string }>();

const mapOf = (url: string): Promise<SourceMap | null> => {
  const key = moduleOf(url);
  const kept = maps.get(key);
  if (kept?.url === url) {
    return kept.map;
  }
  const map = getSourceMap(url, false).catch(() => null);
  maps.set(key, { url, map });
  return map;
};

/** A map's own parts: itself, or each section of an indexed one. */
type MapPart = Pick<SourceMap, "mappings" | "sources" | "sourcesContent">;
const partsOfMap = (map: SourceMap): MapPart[] =>
  map.sections ? map.sections.map(({ map: part }) => part) : [map];

/** Whether a map names lines alone: no segment of it a column past its line's start (`cheap-module-source-map`, Rsbuild's and webpack's cheap maps in development), so every place it gives stands at column 1. Kept by the map. */
const linesKept = new WeakMap<SourceMap, boolean>();
function namesLinesAlone(map: SourceMap): boolean {
  let alone = linesKept.get(map);
  if (alone === undefined) {
    alone = partsOfMap(map).every(({ mappings }) =>
      mappings.every((line) =>
        line.every((segment) => segment.length < 4 || segment[3] === 0)
      )
    );
    linesKept.set(map, alone);
  }
  return alone;
}

/** A tag's opening in source text, its name as written. */
const OPENINGS = /<([\w$.:-]+)/gu;

/** The source text a map gives for `file`, as its sources name it; null where it carries none. */
const textOf = (map: SourceMap, file: string): string | null => {
  for (const part of partsOfMap(map)) {
    const at = part.sources.indexOf(file);
    if (at >= 0) {
      return part.sourcesContent?.[at] ?? null;
    }
  }
  return null;
};

/** The column (1-based) of the one tag `fits` takes that opens on `line` of `text`; null where none or several do. */
function openingOn(
  text: string,
  line: number,
  fits: (tag: string) => boolean
): number | null {
  const written = text.split("\n")[line - 1] ?? "";
  const found = [...written.matchAll(OPENINGS)].filter(([, tag = ""]) =>
    fits(tag)
  );
  const [only] = found;
  return found.length === 1 && only ? only.index + 1 : null;
}

/** A frame of a module the page loaded, through its map; on a map of lines alone, its column where the line opens one tag the element's (`fits`), else no place. */
async function mapped(
  frame: Frame,
  fits: (tag: string) => boolean
): Promise<Placed> {
  const map = await mapOf(frame.url);
  if (!map) {
    return LIBRARY_URL.test(frame.url) ? "library" : null;
  }
  const source = getSourceFromSourceMap(map, frame.line, frame.column - 1);
  if (!(
    source?.fileName &&
    source.lineNumber !== undefined &&
    source.columnNumber !== undefined
  )) {
    return LIBRARY_URL.test(frame.url) ? "library" : null;
  }
  let column = source.columnNumber + 1;
  if (namesLinesAlone(map)) {
    const text = textOf(map, source.fileName);
    const opening = text ? openingOn(text, source.lineNumber, fits) : null;
    if (opening === null) {
      return null;
    }
    column = opening;
  }
  const base =
    map.sourceMapUrl && !map.sourceMapUrl.startsWith("data:")
      ? map.sourceMapUrl
      : frame.url;
  const file = SCHEMED.test(source.fileName)
    ? source.fileName
    : new URL(source.fileName, base).href;
  return {
    file: projectFile(file),
    line: source.lineNumber,
    column,
  };
}

/** One frame Next's endpoint answers, and who waits on it. */
interface Asked {
  done: (place: Placed) => void;
  frame: Frame;
}

let asking: Asked[] = [];

/** One answer of Next's endpoint, a `PromiseSettledResult`, as far as its place. */
const NextAnswerSchema = z.object({
  status: z.literal("fulfilled"),
  value: z.object({
    originalStackFrame: z.object({
      column1: z.number(),
      file: z.string(),
      ignored: z.boolean().optional(),
      line1: z.number(),
    }),
  }),
});

/** One answer of Next's endpoint: its place, or a library's code, whose map Next leaves out. */
const answerOf = (answer: unknown): Placed => {
  const read = NextAnswerSchema.safeParse(answer);
  if (!read.success) {
    return null;
  }
  const { file, line1, column1, ignored } = read.data.value.originalStackFrame;
  // Next's own code is named from outside the project.
  return ignored || file.startsWith("../")
    ? "library"
    : { file: projectFile(file), line: line1, column: column1 };
};

/**
 * A frame's file as Next's endpoint reads it: a server replay's address
 * (`about://React/Server/<file>?<n>`) as the server's own, its replay count
 * cut and its percent-escapes read once (react-grab's
 * `devirtualizeServerUrl`). Turbopack names a module a hot update moved by a
 * twice-escaped `?id=…` address, which read as it stands maps to the wrong
 * place.
 */
function nextFile(url: string): string {
  if (!SERVER_REPLAY.test(url)) {
    return url;
  }
  const path = url.replace(SERVER_REPLAY, "");
  const count = path.lastIndexOf("?");
  const file = count > 0 ? path.slice(0, count) : path;
  try {
    return decodeURIComponent(file);
  } catch {
    return file;
  }
}

/** The frames asked in one task, sent to Next's endpoint together. */
async function askNext(): Promise<void> {
  const asked = asking;
  asking = [];
  try {
    const response = await fetch(
      `${nextBase()}/__nextjs_original-stack-frames`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          frames: asked.map(({ frame }) => ({
            file: nextFile(frame.url),
            methodName: "<unknown>",
            line1: frame.line,
            column1: frame.column,
            arguments: [],
          })),
          isServer: asked.some(({ frame }) => SERVER_REPLAY.test(frame.url)),
          isEdgeServer: false,
          isAppDirectory: true,
        }),
      }
    );
    const answers: unknown = response.ok ? await response.json() : [];
    for (const [n, { done }] of asked.entries()) {
      done(Array.isArray(answers) ? answerOf(answers[n]) : null);
    }
  } catch {
    for (const { done } of asked) {
      done(null);
    }
  }
}

/** A frame only Next's dev server can map, asked with the others of its task. */
const fromNext = (frame: Frame): Promise<Placed> =>
  new Promise((done) => {
    if (asking.length === 0) {
      queueMicrotask(askNext);
    }
    asking.push({ frame, done });
  });

/** Where an unlined element is written, as the host answers. */
type Answered = ReactPlace | readonly TuneMayBe[] | null;

/** Asks for unlined elements, those of one task together. */
function unlinedTogether(
  ask: () => AskUnlined | null
): (one: Unlined) => Promise<Answered> {
  let waiting: { done: (place: Answered) => void; one: Unlined }[] = [];
  const send = async () => {
    const sent = waiting;
    waiting = [];
    const told = await Promise.resolve(
      ask()?.(sent.map(({ one }) => one))
    ).catch(() => undefined);
    for (const [at, { done }] of sent.entries()) {
      done(told?.[at] ?? null);
    }
  };
  return (one) =>
    new Promise((done) => {
      if (waiting.length === 0) {
        queueMicrotask(send);
      }
      waiting.push({ done, one });
    });
}

/** Where a frame is written: through its module's map, or Next's endpoint; none for any other. */
const placeOfFrame = (
  frame: Frame | null,
  fits: (tag: string) => boolean
): Promise<Placed> => {
  if (!frame) {
    return Promise.resolve(null);
  }
  if (NEXT_FRAME.test(frame.url)) {
    return fromNext(frame);
  }
  return HTTP.test(frame.url) ? mapped(frame, fits) : Promise.resolve(null);
};

/** A host tag as JSX writes it: lower case first. */
const HOST_TAG = /^[a-z]/u;

/** The tags a holder's element is written with: a host element's own (its case the DOM's), any component's for a component's use. */
const writtenAs = (
  holder: Fiber | ServerComponent
): ((tag: string) => boolean) => {
  const type = isFiber(holder) ? holder.type : undefined;
  return typeof type === "string"
    ? (tag) => tag.toLowerCase() === type.toLowerCase()
    : (tag) => !HOST_TAG.test(tag);
};

/** Where the element a fiber's or a server component's `stack` was captured for is written; null where that is no exact place. A React 18 fiber says it itself. */
function placeOf(
  holder: Fiber | ServerComponent,
  frame: Frame | null
): Promise<Placed> {
  const source = isFiber(holder) ? holder._debugSource : undefined;
  if (source) {
    return Promise.resolve({
      file: projectFile(source.fileName),
      line: source.lineNumber,
      column: source.columnNumber ?? 1,
    });
  }
  return placeOfFrame(frame, writtenAs(holder));
}

/** A component's name, as its fiber or server component names it. */
function nameOf(holder: Fiber | ServerComponent): string | undefined {
  if (!isFiber(holder)) {
    return holder.name;
  }
  const type = holder.type as
    | {
        displayName?: string;
        name?: string;
        render?: { name?: string };
        type?: { displayName?: string; name?: string };
      }
    | string
    | undefined;
  if (!type || typeof type === "string") {
    return;
  }
  return (
    type.displayName ||
    type.name ||
    type.type?.displayName ||
    type.type?.name ||
    type.render?.name ||
    undefined
  );
}

/** Whether React rendered `el`. */
export const reactDrew = (el: Element): boolean => fiberOf(el) !== undefined;

/** Why nothing says where React element `el` is written, asked of one with no place: its fiber is kept from code hot-updated since (`changed`), or React kept no stack for it (`unkept`). Null where its own stack does, or a package's code made it, or `el` isn't a dev build's. */
export const reactUntold = (el: Element): "changed" | "unkept" | null => {
  const fiber = fiberOf(el);
  if (
    !fiber ||
    fiber._debugSource !== undefined ||
    fiber._debugStack === undefined
  ) {
    return null;
  }
  const { one, own, round } = ownStack(fiber, standingFrom(el));
  if (own || (one && likeOf(one, round) === "library")) {
    return null;
  }
  return stale(fiber) ? "changed" : "unkept";
};

/** The component a holder's element was made under; none for one made outside any (a root's, `createRoot(…).render(<App />)`). */
const ownerOf = (
  holder: Fiber | ServerComponent
): Fiber | ServerComponent | null =>
  (isFiber(holder) ? holder._debugOwner : holder.owner) ?? null;

/** The components a fiber's element was made under, innermost first. */
function ownersOf(fiber: Fiber): (Fiber | ServerComponent)[] {
  const out: (Fiber | ServerComponent)[] = [];
  for (let owner = ownerOf(fiber); owner; owner = ownerOf(owner)) {
    out.push(owner);
  }
  return out;
}

/** The innermost component a fiber's element was made under that has a name. */
const nameAbove = (fiber: Fiber): string | undefined =>
  ownersOf(fiber)
    .map(nameOf)
    .find((name) => name !== undefined);

/** A stack that says where an element was made, and whether by the code the page runs now ({@link ReactUse.current}). */
interface Told {
  current: boolean;
  stack: unknown;
}

/** The code React runs of a type that renders others: a function's or a class's, a `forwardRef`'s inside it. Null for a host tag's. */
const codeOf = (type: unknown): object | null => {
  const inner =
    typeof type === "function"
      ? type
      : (type as { render?: unknown } | null | undefined)?.render;
  return typeof inner === "function" ? inner : null;
};

/** A call that makes an element, and what of, as a build writes it: `jsxDEV(TableCell,`, `(0, runtime.jsxs)("td",`, `(0, runtime["jsxDEV"])(table["TableCell"],`. */
const MAKING = /(?:jsxDEV|jsxs?|createElement)["'\]]*\)?\(\s*([^,]+),/gu;
/** What a call makes, where it says so by itself: a host tag's name, or a binding's, a member of one included. */
const MADE =
  /^(?:["']([\w:-]+)["']|([\w$]+)(?:\.[\w$]+|\[["'][\w$]+["']\])*)$/u;
/** The last name in it. */
const LAST_NAME = /([\w$:-]+)["'\]]*$/u;

const NOT_WORD = /[^\w$]+/u;

/** How many places of a component's code make an element of each name; null where one may make any: of a binding the code gives its value (`const Comp = asChild ? Slot : "button"`, a prop, a row's own icon). */
const makes = new WeakMap<object, ReadonlyMap<string, number> | null>();
function madeIn(code: object): ReadonlyMap<string, number> | null {
  const kept = makes.get(code);
  if (kept !== undefined) {
    return kept;
  }
  const text = Function.prototype.toString.call(code);
  const names = new Map<string, number>();
  /** Each binding made of, by how many places. */
  const bindings = new Map<string, number>();
  let any = false;
  for (const [, made = ""] of text.matchAll(MAKING)) {
    const said = made.trim();
    const [, host, binding] = said.match(MADE) ?? [];
    const name = said.match(LAST_NAME)?.[1];
    if (!(name && (host || binding))) {
      any = true;
      break;
    }
    names.set(name, (names.get(name) ?? 0) + 1);
    if (binding) {
      bindings.set(binding, (bindings.get(binding) ?? 0) + 1);
    }
  }
  // One the code names anywhere else may be its own to give.
  for (const word of any ? [] : text.split(NOT_WORD)) {
    const left = bindings.get(word);
    if (left !== undefined) {
      bindings.set(word, left - 1);
    }
  }
  const found = any || [...bindings.values()].some(Boolean) ? null : names;
  makes.set(code, found);
  return found;
}

/** Whether a component's `code` makes elements of `one`'s type at one place alone. */
const madeOnce = (code: object, one: Fiber): boolean => {
  const name = typeof one.type === "string" ? one.type : nameOf(one);
  return name !== undefined && madeIn(code)?.get(name) === 1;
};

/** For each component's code, a stack that says where for each type it makes: one the code makes at one place is made there each time. Null for a type two of its roots say two places of: a function it calls makes one of them. */
const toldIn = new WeakMap<object, Map<unknown, Told | null>>();
/** Each root as it stood when its elements were last gone through ({@link gather}). */
const gathered = new WeakMap<object, { fiber: Fiber; at?: number }>();

/** Every element that stands under `top`, a root's own fiber, gone through for {@link toldIn}. */
function gather(top: Fiber): void {
  /** The code of each component on the way to the one looked at, by either of its copies. */
  const running = new Map<Fiber, object>();
  const above: Fiber[] = [];
  for (let at: Fiber | null | undefined = top; at;) {
    noteTold(at, above.at(-1), running);
    if (at.child) {
      above.push(at);
      at = at.child;
      continue;
    }
    while (at && !at.sibling) {
      at = above.pop();
    }
    at = at?.sibling;
  }
}

/** Whether two stacks say one place: by their text where that is one, which costs no reading of it. */
const samePlace = (a: unknown, b: unknown): boolean =>
  stackText(a) === stackText(b) || frameSaid(a) === frameSaid(b);

/** Fiber `at`'s stack kept for its type by `code`, which made it, where none is yet and it says a place, or that the component returned it ({@link returnedIt}); and held to what each other root (`isRoot`) says ({@link toldIn}). */
function holdTold(
  code: object,
  at: Fiber,
  parent: Fiber | undefined,
  isRoot: boolean
): void {
  const known = toldIn.get(code) ?? new Map<unknown, Told | null>();
  const first = known.get(at.type);
  if (first === null || (first && !isRoot)) {
    return;
  }
  const told = stackOf(at, parent) ?? returnedStack(at);
  if (told) {
    const isAlike = !first || samePlace(first.stack, told.stack);
    toldIn.set(code, known.set(at.type, isAlike ? (first ?? told) : null));
  }
}

/** Fiber `at` gone through: what it says of its type's place ({@link holdTold}), and its own code, where it is a component's, for those under it. */
function noteTold(
  at: Fiber,
  parent: Fiber | undefined,
  running: Map<Fiber, object>
): void {
  const owner = at._debugOwner;
  const maker = owner && isFiber(owner) ? owner : null;
  const code = maker ? running.get(maker) : undefined;
  if (maker && code && at.type) {
    holdTold(code, at, parent, !!parent && isSame(parent, maker));
  }
  const own = codeOf(at.type);
  if (own) {
    for (const copy of [at, at.alternate]) {
      if (copy) {
        running.set(copy, own);
      }
    }
  }
}

/** The stack that says where `one`, which stands, was made: its own; or, where that is of code hot-updated since, or React kept none, its element's as last rendered, which the fiber round it (`parent`) was given. Null where neither says. */
const stackOf = (one: Fiber, parent: Fiber | undefined): Told | null => {
  if (!stale(one) && frameSaid(one._debugStack)) {
    return { current: false, stack: one._debugStack };
  }
  const stack = elementOf(one, parent)?._debugStack;
  return frameSaid(stack) ? { current: true, stack } : null;
};

/** The stack of `one` that says its component returned it, by the code the page runs now: those like it are returned there too, though React kept them no stack, whose shared one says neither. Null for any other. */
const returnedStack = (one: Fiber): Told | null =>
  !stale(one) && returnedIt(one._debugStack)
    ? { current: true, stack: one._debugStack }
    : null;

/** The stack that says where the elements like `one` are made, which stands inside `round`: where the component that made it makes its type at one place, another's it made there ({@link toldIn}). Of one a package's component made, `library`. Null where neither is known. */
function likeOf(one: Fiber, round: readonly Fiber[]): Told | "library" | null {
  const owner = one._debugOwner;
  const code = codeOf(
    round.find((each) => each === owner || each.alternate === owner)?.type
  );
  if (!code) {
    return null;
  }
  const root = round.at(-1)?.stateNode as { current?: Fiber } | undefined;
  const top = root?.current;
  if (root && top && !toldIn.get(code)?.has(one.type)) {
    const last = gathered.get(root);
    if (last?.fiber !== top || last.at !== top.actualStartTime) {
      gathered.set(root, { fiber: top, at: top.actualStartTime });
      gather(top);
    }
  }
  const made = toldIn.get(code);
  const like = madeOnce(code, one) ? made?.get(one.type) : undefined;
  if (like) {
    return like;
  }
  return [...(made?.values() ?? [])].some(
    (told) => told && LIBRARY_URL.test(frameSaid(told.stack))
  )
    ? "library"
    : null;
}

/** `holder`'s fiber as it stands on screen (`one`), those round it, innermost first, and the stack that says where its element was made by the code that stands: its own, or its element's as last rendered. `standing` is every fiber from the element's own out ({@link standingFrom}). */
function ownStack(
  holder: Fiber,
  standing: readonly Fiber[]
): { one: Fiber | undefined; own: Told | null; round: readonly Fiber[] } {
  const at = standing.findIndex((each) => isSame(each, holder));
  const one = standing[at];
  const round = standing.slice(at + 1);
  return { one, own: one ? stackOf(one, round[0]) : null, round };
}

/** What a component with no name of its own is called (`memo((props) => …)`), as Svelte's is (tune-choose.ts `callsOf`). */
const NAMELESS = "component";

/** What a holder's read stands at: what was found, or still reading. */
type Read = Placed | "pending";

const isPlaces = (
  one: Answered | "pending" | undefined
): one is readonly TuneMayBe[] => Array.isArray(one);

/** Reads where unlined elements are written, each asked of the host once of all that are asked alike ({@link Unlined}), till `letGo`; `ended` runs once an answer comes. */
function unlinedReader(ended: () => void): {
  /** Each place one may be written at, where the host tells it from no other. */
  among: (one: Unlined) => readonly TuneMayBe[];
  asking: (ask: AskUnlined) => void;
  letGo: () => void;
  read: (one: Unlined) => Read;
} {
  const told = new Map<string, Answered | "pending">();
  /** How many times what was told was let go: an answer asked for before is of the text before. */
  let turn = 0;
  const keys = new WeakMap<Unlined, string>();
  let asked: AskUnlined | null = null;
  const ask = unlinedTogether(() => asked);
  const keyOf = (one: Unlined): string => {
    const key = keys.get(one) ?? JSON.stringify(one);
    keys.set(one, key);
    return key;
  };
  return {
    among: (one) => {
      const kept = told.get(keyOf(one));
      return Array.isArray(kept) ? kept : [];
    },
    asking: (by) => {
      asked = by;
    },
    letGo: () => {
      turn += 1;
      told.clear();
    },
    read: (one) => {
      const key = keyOf(one);
      const kept = told.get(key);
      if (kept !== undefined || !asked) {
        return isPlaces(kept) ? null : (kept ?? null);
      }
      told.set(key, "pending");
      const askedAt = turn;
      ask(one).then((place) => {
        if (turn === askedAt) {
          told.set(key, place);
        }
        ended();
      });
      return "pending";
    },
  };
}

/** `run` once for all the calls of one task: the reads one look started end together, and one read again is for them all. */
function once(run: () => void): () => void {
  let isDue = false;
  return () => {
    if (isDue) {
      return;
    }
    isDue = true;
    setTimeout(() => {
      isDue = false;
      run();
    });
  };
}

/**
 * React elements' places, each holder's (a fiber's or a server
 * component's) read once and kept with it. A place still being read is
 * `"pending"`, and `ended` runs as each read ends, for whatever showed one
 * to read it again. Null for an element React didn't render. `followed` is
 * where the lines of code since replaced stand now, each by the frame that
 * wrote it ({@link frameSaid}); `unlined` reads those with no line.
 */
function placesBy(
  ended: () => void,
  followed: ReadonlyMap<string, ReactPlace>,
  unlined: (one: Unlined) => Read
): (el: Element) => ReactPlaces | "pending" | null {
  const reads = new WeakMap<object, Read>();
  /** Each place found, by the frame that names it. */
  const byFrame = new Map<string, ReactPlace>();
  /** The place of `holder` by `stack`, its element's own. */
  const readOf = (holder: Fiber | ServerComponent, stack: unknown): Read => {
    // A fiber is copied between renders; its element's stack or source is not.
    const key = ((isFiber(holder) ? holder._debugSource : null) ??
      stack ??
      holder) as object;
    const kept = reads.get(key);
    if (kept !== undefined) {
      return kept;
    }
    // Every render makes its elements anew, each with a stack of its own that names the frame the last one's did.
    const frame = creationFrame(stack);
    const said = frameSaid(stack);
    const known = said ? byFrame.get(said) : undefined;
    if (known) {
      reads.set(key, known);
      return known;
    }
    reads.set(key, "pending");
    let settled = false;
    placeOf(holder, frame).then((place) => {
      settled = true;
      reads.set(key, place);
      if (said && place && place !== "library") {
        byFrame.set(said, place);
      }
      ended();
    });
    // Past the deadline it is no place; one that arrives later is the next read's.
    setTimeout(() => {
      if (!settled) {
        reads.set(key, null);
        ended();
      }
    }, PLACE_DEADLINE_MS);
    return "pending";
  };
  /** Where an unlined element is written, asked once of all that are asked alike. What a package's code made is that package's, its file the place. */
  const unlinedRead = (one: Unlined): Read => {
    const { file } = one.at ??
      one.within?.place ??
      one.calls[0] ?? { file: "" };
    return LIBRARY_URL.test(file) ? { column: 0, file, line: 0 } : unlined(one);
  };
  /** The place of `holder`, which the component that made it returned ({@link returnedIt}): by that one's own use sites. */
  const returnedBy = (holder: Fiber, placed: PlacedBy): Read => {
    const used = usesFrom(ownersOf(holder), placed);
    if (used === "pending") {
      return used;
    }
    return used.uses.length > 0
      ? unlinedRead({ at: null, calls: used.uses, ...madeAs(holder) })
      : null;
  };
  /** The place of `holder` by `stack`; where that says the call a callback was handed to ({@link Frame.callback}), of the tag the callback returned. */
  const placeBy = (holder: Fiber, stack: unknown): Read => {
    const at = readOf(holder, stack);
    return at && typeof at !== "string" && creationFrame(stack)?.callback
      ? unlinedRead({ at, calls: [], ...madeAs(holder) })
      : at;
  };
  /** The place of `holder` by the tag that was given it ({@link handedIn}): the nearest round it that its own component made, whose place says the code's. `untold` where that doesn't say; null where there is none, as of the component's own root. */
  const placeHanded = (
    holder: Fiber,
    standing: readonly Fiber[],
    placed: PlacedBy
  ): ReturnType<PlacedBy> | "untold" | null => {
    const at = standing.findIndex((each) => isSame(each, holder));
    const one = standing[at];
    const maker = one?._debugOwner;
    if (!(one && maker && isFiber(maker))) {
      return null;
    }
    const by = standing
      .slice(at + 1)
      .find(
        ({ _debugOwner: owner, tag }) =>
          tag !== FRAGMENT && !!owner && isFiber(owner) && isSame(owner, maker)
      );
    if (!by) {
      return null;
    }
    const handed = handedIn(by, one);
    if (!handed) {
      return "untold";
    }
    const round = placed(by);
    if (typeof round.place === "string") {
      // Still read, or a package's, whose code made this one too.
      return round;
    }
    const place =
      round.told && round.place
        ? unlinedRead({
            at: null,
            calls: [],
            within: { ...handed, ...madeAs(by), place: round.place },
            ...madeAs(one),
          })
        : null;
    return place ? { current: round.current, place, told: true } : "untold";
  };
  /** The place of `holder` by what says it by the code that stands: its own stack or its element's, the tag that was given it, one like it, or the component that returned it; else its old one. One like it says nothing of one a tag was given that the host can't place: another function may have made it. */
  const placeTold = (
    holder: Fiber,
    standing: readonly Fiber[],
    placed: PlacedBy
  ): ReturnType<PlacedBy> => {
    const { one, own, round } = ownStack(holder, standing);
    const handed = own ? null : placeHanded(holder, standing, placed);
    if (handed && handed !== "untold") {
      return handed;
    }
    const like = one && !own ? likeOf(one, round) : null;
    if (like === "library") {
      return { current: false, place: like, told: true };
    }
    const told = own ?? (handed ? null : like);
    // Its own stack says so, or one's like it.
    if (returnedIt(told === null ? holder._debugStack : told.stack)) {
      const place = returnedBy(holder, placed);
      return { current: true, place, told: place !== null };
    }
    return {
      current: told?.current ?? false,
      place: placeBy(holder, told?.stack ?? holder._debugStack),
      told: told !== null,
    };
  };
  /** The places of `el`'s holders: each by what says it by the code that stands; its old one, not `told`, where nothing does. */
  const placedFor = (el: Element) => {
    let standing: Fiber[] | null = null;
    const placed: PlacedBy = (holder) => {
      if (!isFiber(holder)) {
        const place = readOf(holder, holder.debugStack);
        return { current: false, place, told: true };
      }
      if (holder._debugSource) {
        return { current: false, place: readOf(holder, undefined), told: true };
      }
      if (holder._debugStack === undefined) {
        // React 18 of code no dev build made, a package's.
        return { current: false, place: "library", told: true };
      }
      if (!stale(holder) && frameSaid(holder._debugStack)) {
        const place = placeBy(holder, holder._debugStack);
        return { current: false, place, told: true };
      }
      standing ??= standingFrom(el);
      return placeTold(holder, standing, placed);
    };
    return placed;
  };
  return (el) => {
    const fiber = fiberOf(el);
    if (!fiber) {
      return null;
    }
    const placed = placedFor(el);
    const { current, place, told } = placed(fiber);
    const kept = told ? undefined : followed.get(frameSaid(fiber._debugStack));
    const own = told ? place : (kept ?? null);
    const component = nameAbove(fiber);
    const used = usesFrom(ownersOf(fiber), placed);
    const wraps = wrapsOf(fiber, placed);
    if (own === "pending" || used === "pending" || wraps === "pending") {
      return "pending";
    }
    return {
      ...used,
      current: current || kept !== undefined,
      own: own === "library" ? null : own,
      wraps,
      ...(component ? { component } : {}),
    };
  };
}

/** React elements' places as {@link placesBy} reads them, for a reader that asks no one of unlined ones: `arrived` runs once reads end. */
export const reactPlaces = (
  arrived: () => void
): ((el: Element) => ReactPlaces | "pending" | null) =>
  placesBy(once(arrived), new Map(), () => null);

/** What a holder's element is, as an unlined one is asked of: a host element's tag, or a component's name. */
const madeAs = (holder: Fiber): MadeAs =>
  typeof holder.type === "string"
    ? { name: "", tag: holder.type }
    : { name: nameOf(holder) ?? "", tag: null };

/** A component's name as a use site's is said; empty for none. */
const nameIn = (holder: Fiber | ServerComponent | undefined): string =>
  holder ? (nameOf(holder) ?? NAMELESS) : "";

/** Reads a holder's place, by the stack that says it (`told`: by the code that stands). */
type PlacedBy = (holder: Fiber | ServerComponent) => {
  current: boolean;
  place: Read;
  told: boolean;
};

/** The use sites of components `owners`, innermost first, as far out as each has a place ({@link ReactPlaces}). */
function usesFrom(
  owners: readonly (Fiber | ServerComponent)[],
  placed: PlacedBy
): Pick<ReactPlaces, "past" | "unsaid" | "uses"> | "pending" {
  // A use site in code hot-updated since that nothing says the place of now is named by its old one: left out here, it would pass the next one for it.
  const holders = owners.map((owner, at) => ({
    by: nameIn(owners[at + 1]),
    component: nameIn(owner),
    /** Made outside any component, as a root's is: React says no place of it, and none is above it. */
    root: ownerOf(owner) === null,
    ...placed(owner),
  }));
  if (holders.some((one) => one.place === "pending")) {
    return "pending";
  }
  const found = holders.filter(
    (one) => one.place !== "library" && !(one.root && one.place === null)
  );
  const cut = found.findIndex((one) => one.place === null);
  const placedIn = (some: typeof found): ReactUse[] =>
    some.flatMap(({ by, component, current, place }) =>
      place && typeof place !== "string"
        ? [{ ...place, by, component, current }]
        : []
    );
  return {
    past: cut < 0 ? [] : placedIn(found.slice(cut)),
    unsaid: found.flatMap((one, depth) =>
      one.told ? [] : [{ by: one.by, component: one.component, depth }]
    ),
    uses: placedIn(cut < 0 ? found : found.slice(0, cut)),
  };
}

/**
 * The components round `fiber`'s element ({@link roundOf}), each
 * by the tag of the project that uses it. One a package's own code uses is
 * that package's way to draw it, and no tag of the project's. Whether each
 * wrote the element or was given it isn't told: React names one that clones
 * it (Radix's Slot) as the one that made it.
 */
function wrapsOf(
  fiber: Fiber,
  placed: PlacedBy
): ReactPlaces["wraps"] | "pending" {
  const wraps: ReactWrap[] = [];
  for (const at of roundOf(fiber)) {
    const { current, place, told } = placed(at);
    if (place === "pending") {
      return place;
    }
    if (place === "library" || (place && LIBRARY_URL.test(place.file))) {
      continue;
    }
    const above = ownersOf(at);
    if (place === null && above.length === 0) {
      // Made outside any component, as a root's is: React says no place of it.
      continue;
    }
    const used = usesFrom(above, placed);
    if (used === "pending") {
      return used;
    }
    if (!(place && told)) {
      return null;
    }
    wraps.push({
      place: { ...place, by: nameIn(above[0]), component: nameIn(at), current },
      uses: used.uses,
    });
  }
  return wraps;
}

/**
 * React elements' places as a read that waits for them: each holder's read
 * ends within {@link PLACE_DEADLINE_MS}, so every element's does. Null for
 * an element React didn't render.
 */
export const settledReactPlaces = (): ((
  el: Element
) => Promise<ReactPlaces | null>) => reactPlaceReader().settled;

/**
 * React elements' places, read now or waited for, through one kept read:
 * `now` answers at once (`"pending"` while a holder's read is under way),
 * `settled` waits for the element's reads to end. `follow` tells where the
 * line that drew an element React keeps no place of stands now, for it and
 * every other the same code drew; `letGo` forgets those of the files an
 * update replaced again, and what the host said of unlined elements.
 * `arrival` is the end of the next reads under way. `asking` names who is
 * asked of those ({@link Unlined}), and `unlined` asks of one another
 * framework drew, `unlinedAmong` saying each place it may be where none is
 * told.
 */
export function reactPlaceReader(): {
  arrival: () => Promise<void>;
  asking: (ask: AskUnlined) => void;
  follow: (el: Element, place: ReactPlace) => void;
  letGo: (replaced: (file: string) => boolean) => void;
  now: (el: Element) => ReactPlaces | "pending" | null;
  settled: (el: Element) => Promise<ReactPlaces | null>;
  unlined: (one: Unlined) => ReactPlace | "pending" | null;
  unlinedAmong: (one: Unlined) => readonly TuneMayBe[];
} {
  let next: PromiseWithResolvers<void> | null = null;
  const followed = new Map<string, ReactPlace>();
  const ended = once(() => {
    next?.resolve();
    next = null;
  });
  const unlined = unlinedReader(ended);
  const read = placesBy(ended, followed, unlined.read);
  const arrival = () => {
    next ??= Promise.withResolvers<void>();
    return next.promise;
  };
  return {
    arrival,
    asking: unlined.asking,
    follow: (el, place) => {
      const said =
        reactUntold(el) === "changed"
          ? frameSaid(fiberOf(el)?._debugStack)
          : "";
      if (said) {
        followed.set(said, place);
      }
    },
    letGo: (replaced) => {
      for (const [said, { file }] of followed) {
        if (replaced(file)) {
          followed.delete(said);
        }
      }
      unlined.letGo();
    },
    now: read,
    unlined: (one) => {
      const place = unlined.read(one);
      return place === "library" ? null : place;
    },
    unlinedAmong: unlined.among,
    settled: async (el) => {
      let got = read(el);
      while (got === "pending") {
        await arrival();
        got = read(el);
      }
      return got;
    },
  };
}

const SPACES = /\s+/u;

/**
 * The classes `el`'s `className` prop gave, as React last rendered it (its
 * fiber's `memoizedProps`); null where React didn't render it or the prop
 * isn't a string. Never the class list, which code adds to (plan v3 C6 D1).
 */
export function reactClasses(el: Element): string[] | null {
  const props = (keptOn(el, "__reactProps$") ?? fiberOf(el)?.memoizedProps) as
    { className?: unknown } | undefined;
  return typeof props?.className === "string"
    ? props.className.split(SPACES).filter(Boolean)
    : null;
}
