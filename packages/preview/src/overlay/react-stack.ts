/**
 * Where a React 19 element is written. React 19 dropped `_debugSource`
 * (https://github.com/facebook/react/pull/28265); a dev element carries
 * `_debugStack` instead, an Error captured where the element was created
 * (ReactInternalTypes.js). Read as React DevTools reads it
 * (react-devtools-shared backend/shared/DevToolsOwnerStack.js
 * `formatOwnerStack`), its first frame in the app's code is the JSX site, in
 * the bundled module the browser ran; that module's source map gives the
 * file, line and column the person wrote.
 */
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";

/** A place in a file the person wrote: from the project's root, line and column 1-based. */
export interface StackPlace {
  column: number;
  file: string;
  line: number;
}

/** A frame of a stack: its script's address, line and column, 1-based as every engine prints them. */
interface Frame {
  column: number;
  line: number;
  url: string;
}

/** A stack line's place, at its end: V8's `at f (url:1:2)` and `at url:1:2`, Firefox's and Safari's `f@url:1:2`. */
const FRAME_AT = /((?:https?|file):\/\/[^\s()]+):(\d+):(\d+)\)?\s*$/u;

/** A frame in a dependency (React itself among them, under Vite's `node_modules/.vite/deps/`). */
const DEPENDENCY = /\/node_modules\//u;

/** React's own message on the Error it captures (DevTools `formatOwnerStack`). */
const TOP_FRAME = "Error: react-stack-top-frame\n";

/** The frame React calls into the app's code through; every frame below it is React's. Its name before React 19.2 is the second. */
const BOTTOM_FRAMES = ["react_stack_bottom_frame", "react-stack-bottom-frame"];

/** Vite's client's own path, past the base it is served under. */
const VITE_CLIENT = /@vite\/client$/u;

/** A webpack source's path before the project's files (`webpack://<app>/./src/…`). */
const WEBPACK_ROOT = /^\/+(?:\.\/)?/u;

/** A Turbopack source's path before the project's files (`turbopack:///[project]/src/…`). */
const TURBOPACK_ROOT = /^\/+(?:\[project\]\/)?/u;

/** A module's source map comment, its last line. */
const MAP_COMMENT = /\/\/[#@] ?sourceMappingURL=([^\s'"]+)\s*$/u;

/**
 * The stack's text between the JSX frame and React's bottom frame, as
 * DevTools cuts it; empty where React called no app code on the way (an
 * element made outside a render, or after React stopped capturing stacks).
 */
function ownerStack(error: Error | string): string {
  let stack: string;
  if (typeof error === "string") {
    stack = error;
  } else {
    // A page's own formatter (source-map-support's) would print another shape.
    const engine = Error as { prepareStackTrace?: unknown };
    const prepare = engine.prepareStackTrace;
    engine.prepareStackTrace = undefined;
    stack = error.stack ?? "";
    engine.prepareStackTrace = prepare;
  }
  if (stack.startsWith(TOP_FRAME)) {
    stack = stack.slice(TOP_FRAME.length);
  }
  // The JSX runtime's own frame.
  const jsx = stack.indexOf("\n");
  stack = jsx === -1 ? "" : stack.slice(jsx + 1);
  const bottom = BOTTOM_FRAMES.map((name) => stack.indexOf(name)).find(
    (at) => at !== -1
  );
  return bottom === undefined
    ? ""
    : stack.slice(0, stack.lastIndexOf("\n", bottom) + 1);
}

/** The first frame of `stack` in the app's code: past every dependency's. */
function appFrame(stack: Error | string): Frame | null {
  for (const line of ownerStack(stack).split("\n")) {
    const at = line.match(FRAME_AT);
    if (at && !DEPENDENCY.test(at[1])) {
      return { url: at[1], line: Number(at[2]), column: Number(at[3]) };
    }
  }
  return null;
}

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
 * A source map's source as a file from the project's root, the form a
 * Svelte element's dev source takes: a dev server's address by its path
 * (Vite's `/@fs/` outside the root as the absolute path), webpack's and
 * Turbopack's own schemes past their project prefix, `file:` as its path.
 */
function projectFile(source: string): string {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return source;
  }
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

/** A module that names no source map: served as it was written. */
const PLAIN = Symbol("plain");

/** `url`'s module's source map, inline or linked; {@link PLAIN} when it names none; none when it or its map does not load. */
async function mapOf(url: string): Promise<TraceMap | typeof PLAIN | null> {
  const script = await fetch(url);
  if (!script.ok) {
    return null;
  }
  const comment = (await script.text()).match(MAP_COMMENT);
  if (!comment) {
    return PLAIN;
  }
  const at = new URL(comment[1], url);
  // A `data:` map is fetched too: the platform decodes its base64 and UTF-8.
  const map = await fetch(at);
  if (!map.ok) {
    return null;
  }
  return new TraceMap(
    await map.text(),
    at.protocol === "data:" ? url : at.href
  );
}

/** A module's map while it loads. */
const LOADING = Symbol("loading");

/**
 * Places of React 19 elements' stacks, read from each module's source map,
 * fetched once per module address and kept. A place whose map still loads
 * is `"pending"`, and `mapped` runs once maps arrived, for whatever showed
 * it to read it again.
 */
export function reactStackPlaces(mapped: () => void) {
  const maps = new Map<
    string,
    TraceMap | typeof PLAIN | typeof LOADING | null
  >();
  const frames = new WeakMap<Error, Frame | null>();
  let told = false;

  const arrived = () => {
    if (told) {
      return;
    }
    told = true;
    // The maps one look asked for arrive together: one read again for them all.
    setTimeout(() => {
      told = false;
      mapped();
    });
  };

  const frameOf = (stack: Error | string): Frame | null => {
    if (typeof stack === "string") {
      return appFrame(stack);
    }
    // An Error's stack is formatted as it is first read: once per element.
    let frame = frames.get(stack);
    if (frame === undefined) {
      frame = appFrame(stack);
      frames.set(stack, frame);
    }
    return frame;
  };

  /**
   * Where `stack` (a fiber's `_debugStack`) was written; null where it
   * holds no frame of the app's code, `"pending"` while its module's map
   * loads.
   */
  return (stack: unknown): StackPlace | "pending" | null => {
    if (!(stack instanceof Error || typeof stack === "string")) {
      return null;
    }
    const frame = frameOf(stack);
    if (!frame) {
      return null;
    }
    const map = maps.get(frame.url);
    if (map === undefined) {
      maps.set(frame.url, LOADING);
      mapOf(frame.url)
        .catch(() => null)
        .then((loaded) => {
          maps.set(frame.url, loaded);
          arrived();
        });
      return "pending";
    }
    if (map === LOADING) {
      return "pending";
    }
    if (map === null) {
      return null;
    }
    if (map === PLAIN) {
      return {
        file: projectFile(frame.url),
        line: frame.line,
        column: frame.column,
      };
    }
    const written = originalPositionFor(map, {
      line: frame.line,
      column: frame.column - 1,
    });
    return written.source === null
      ? null
      : {
          file: projectFile(written.source),
          line: written.line,
          column: written.column + 1,
        };
  };
}
