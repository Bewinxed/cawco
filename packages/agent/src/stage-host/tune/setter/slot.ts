/**
 * Whether a package's component puts the class it is given on the element it
 * draws; and, where it is given that element (Radix's `Slot`, a Base UI
 * part's `render`), beside the element's own.
 *
 * The component itself says: it is drawn once, to text, given two classes,
 * and once more given an element of two of its own, by the project's
 * installed React, as the project's class merger is called rather than read
 * (merger.ts). Its code can't be read for it: it clones the element with
 * props another function merges. One that needs more than that to draw (a
 * dialog's part, outside its dialog) is not known to.
 */

import { createRequire } from "node:module";
import { join } from "node:path";
import { Effect } from "effect";
import { packageValue } from "./evaluate";
import { TuneProject } from "./project";
import { describeExport, type PackageExport } from "./tables";

/** React as the component runs it, and its drawing to text, as far as this calls them. */
interface React {
  createElement: (type: unknown, props: object, child?: unknown) => unknown;
}
interface ReactServer {
  renderToStaticMarkup: (element: unknown) => string;
}

/** Classes that set the same thing on both sides, which a merge would drop one of, each with one it wouldn't. */
const GIVEN = "px-4 cawco-given";
const OWN = "px-2 cawco-own";
const CLASSES = /^<i\b[^>]*\sclass="([^"]*)"/u;
const SPACES = /\s+/u;
/** The classes of the outermost element of a component's text. */
const ROOT = /^<[\w-]+\b[^>]*\sclass="([^"]*)"/u;

/** Whether `html` is the element given, with every class of its own and of those the component was given, and no other. */
const holdsBoth = (html: string): boolean => {
  const classes = new Set(html.match(CLASSES)?.[1]?.split(SPACES));
  const both = `${GIVEN} ${OWN}`.split(" ");
  return classes.size === both.length && both.every((one) => classes.has(one));
};

/** Whether `component` draws the element it is given with both classes, given it as its child or as its `render`. */
function joinsIn(
  { createElement }: React,
  { renderToStaticMarkup }: ReactServer,
  component: unknown
): boolean {
  const element = createElement("i", { className: OWN });
  return [
    () => createElement(component, { className: GIVEN }, element),
    () => createElement(component, { className: GIVEN, render: element }),
  ].some((made) => {
    try {
      return holdsBoth(renderToStaticMarkup(made()));
    } catch {
      return false;
    }
  });
}

/** Whether `component` puts the classes it is given on the element it draws of its own, the outermost. */
function takesIn(
  { createElement }: React,
  { renderToStaticMarkup }: ReactServer,
  component: unknown
): boolean {
  try {
    const made = createElement(component, { className: GIVEN });
    const classes = renderToStaticMarkup(made).match(ROOT)?.[1]?.split(SPACES);
    return GIVEN.split(" ").every((one) => classes?.includes(one));
  } catch {
    return false;
  }
}

/** What a component does with a class it is given: whether it puts it on an element it is given to draw, beside that one's own and with none of its own (`joins`); and on the outermost it draws itself (`takes`). */
interface Drawn {
  joins: boolean;
  takes: boolean;
}

/** What each component said, by its export: an installed package's stays as it is while the process that loaded it runs. */
const said = new Map<string, Drawn>();

/** What component `of` does with a class it is given, as it draws; neither where it can't be drawn alone. */
export const drawnWith = Effect.fnUntraced(function* (
  of: PackageExport
): Effect.fn.Return<Drawn, never, TuneProject> {
  const key = `${of.file} ${describeExport(of)}`;
  const had = said.get(key);
  if (had !== undefined) {
    return had;
  }
  const { root } = yield* TuneProject;
  const component = yield* packageValue(of);
  const drawn = yield* Effect.try((): Drawn => {
    const server = createRequire(join(root, "package.json"))(
      "react-dom/server"
    ) as ReactServer;
    // The component's own React: another copy's hooks answer nothing to it.
    const react = createRequire(of.file)("react") as React;
    return {
      joins: joinsIn(react, server, component),
      takes: takesIn(react, server, component),
    };
  }).pipe(Effect.orElseSucceed(() => ({ joins: false, takes: false })));
  said.set(key, drawn);
  return drawn;
});
