/**
 * The checks of a keep the page owes an answer to, kept across its own
 * reload: a page that loads for a write (Astro, a server's templates, a
 * file served as it is) goes on with each check the last one left, once the
 * panel asks for it again (core stage-tune `TUNE_KEPT`).
 */
import { FLOWS } from "@cawco/core/flow";
import {
  type TuneChange,
  type TuneCovers,
  tuneChangeOf,
} from "@cawco/core/stage-tune";
import {
  array,
  boolean,
  custom,
  type InferOutput,
  literal,
  nullable,
  number,
  object,
  optional,
  picklist,
  record,
  safeParse,
  string,
  tuple,
  union,
} from "valibot";

/** Where a page's checks wait out its reload. */
const OWED_KEY = "cawco-tune-kept";

/** A longhand with a value. */
const LONGHAND = tuple([string(), string()]);
const CHANGE = custom<TuneChange>((value) => tuneChangeOf(value) !== null);
const COVERS = object({ from: nullable(number()), to: nullable(number()) });
const BEATEN = object({ by: string(), from: number() });

/** What a change's write puts on the page: by it the page is known to have the write (tune-arrived.ts). */
const WRITTEN = object({
  /** The classes it puts on the element, and those it takes off; null for a write of a declaration. */
  classes: nullable(
    object({ added: array(string()), removed: array(string()) })
  ),
  /** What it declares, as it writes it (`["--text-base", "18px"]`); a value of none is a declaration taken away. */
  declares: array(LONGHAND),
  /** The files it is in, from the toolchain root. */
  files: array(string()),
  /** The rule it declares in, by its whole selector (empty where the page has none to name); null for the element's own style. */
  rule: nullable(string()),
  /** The file of the sheet that rule stands in (tune-cascade.ts `Entry.sheet`). */
  sheet: nullable(string()),
});
export type Written = InferOutput<typeof WRITTEN>;

/** One element a kept change moves: its line, tag and place there, by which it is found again, and what each longhand the change sets computes on it as it was drawn. */
const KEPT_ON = object({
  at: number(),
  /** Where the element a write's classes stand on, or whose own style it declares in, is: how far up from this one (0 itself, more an ancestor that hands it the value). That element's own text says whether the page has the write on this one (tune-arrived.ts `textStands`). None for a write in a rule, which the page's sheets hold. */
  bears: optional(number()),
  /** For a step written in or beside a declaration: what the element computed before the keep for every longhand of that declaration the change wasn't offered for, none of which a keep moves. */
  besides: optional(array(LONGHAND)),
  key: string(),
  /**
   * On a page served as written (agent served-stamp.ts), what the preview's
   * stamp found the element by: its `id`, else its `class` text. A reload
   * may get the page before its server takes the write (Django's reloader
   * looks each second), and the stamp then finds no template line for a
   * class the write changed: the element is found again by the same rule.
   */
  named: optional(object({ by: picklist(["class", "id"]), text: string() })),
  /**
   * For a write in a rule: the selector of that rule, and of every other
   * with its body, that matched when the check was made, and how far up
   * from the element (0 the element itself, more an ancestor it takes the
   * value from). One that matches none of them after the keep left the rule
   * by a state of its own (a band's tone, a frame whose field lost focus as
   * the update drew it anew), so the element is none the write moves.
   */
  stands: optional(object({ rule: string(), up: number() })),
  /** One the change isn't drawn on, though its use may give it the class too (core `TuneTraced.takes`, `alike`): its values are those it has without it, and a keep that moves them moved more than it showed. */
  still: optional(literal(true)),
  /** For a step, or a class taken off, that counts on the element only in a state it was in as it was kept (tune-holds.ts `stateOf`: a sub-menu's trigger while its layer is open): the selector that says so. Out of it, the element is none the write moves. */
  state: optional(string()),
  tag: string(),
  values: array(LONGHAND),
});
export type KeptOn = InferOutput<typeof KEPT_ON>;

/** One change of a keep, as its check reads it. */
const KEPT_CHANGE = object({
  beaten: nullable(BEATEN),
  change: CHANGE,
  covers: COVERS,
  /** Each element the written change wins on. */
  each: array(KEPT_ON),
  /** Those of them the page took out as the check was made, which it holds nothing of. */
  gone: number(),
  /** A later keep wrote the same longhands on one of its elements ({@link partChecks}): what stands there is that one's to answer for. */
  over: optional(literal(true)),
  /** Every longhand it sets, by its logical names too. */
  sets: array(string()),
  /** A write's key among the page's failed writes (tune.ts `failedKey`); none for a place he picked or the agent's change, which nothing puts back. */
  write: optional(string()),
  /** What the write puts on the page; none for the agent's change, whose edit is its own. */
  written: optional(WRITTEN),
});
export type KeptChange = InferOutput<typeof KEPT_CHANGE>;

/** A keep's check, as it waits out the files' arrival. */
const KEPT_CHECK = object({
  ask: number(),
  changes: array(KEPT_CHANGE),
  /** Which way the chosen element's text ran: what a change's logical names are said by. */
  flow: picklist(FLOWS),
  id: string(),
  /** Every change of the keep, those with no check of their own too: a longhand any of them is for is the keep's own. */
  kept: array(CHANGE),
  /** The CSS Modules among the rules it writes in, as they served their classes when its rules were last named (core `TuneTraced.modules`). */
  modules: optional(record(string(), record(string(), string()))),
  /** The toolchain root its elements' lines are named from. */
  root: string(),
  /** The texts the places of its elements are of, as a trace read them: an edit that lands meanwhile moves their lines (core `TuneSinceAsk`). */
  texts: record(string(), string()),
  /** Why a declaration a change gives can't be told to count on an element it moves (tune-holds.ts `undecided`): the check can't say whether the keep shows. */
  undecided: nullable(string()),
});
export type KeptCheck = InferOutput<typeof KEPT_CHECK>;

const OWED = object({
  /** The page was loaded once more for it already, as the one before hadn't its write. */
  again: boolean(),
  /** Who writes its files: Tune's keep, or the agent. */
  by: union([literal("tune"), literal("agent")]),
  check: KEPT_CHECK,
  /** When its write began (core `TuneKeptMessage.since`): with its ask, which keep it is of. */
  since: number(),
});
/** A check with no answer yet. */
export type Owed = InferOutput<typeof OWED>;

/** The page's checks kept for the page that loads in its place; none where the browser keeps nothing for it, and the panel is told the page loaded anew. */
export const keepOwed = (owed: readonly Owed[]): void => {
  try {
    sessionStorage.setItem(OWED_KEY, JSON.stringify(owed));
  } catch {
    // Over what the browser keeps for a page.
  }
};

/** What the page before this one kept ({@link keepOwed}), once, by its asks. */
export const takeOwed = (): Map<number, Owed> => {
  let kept: unknown;
  try {
    kept = JSON.parse(sessionStorage.getItem(OWED_KEY) ?? "[]");
    sessionStorage.removeItem(OWED_KEY);
  } catch {
    return new Map();
  }
  return new Map(
    (Array.isArray(kept) ? kept : []).flatMap((one) => {
      const read = safeParse(OWED, one);
      return read.success ? [[read.output.check.ask, read.output]] : [];
    })
  );
};

/** Whether two changes cover a width between them. */
const meet = (a: TuneCovers, b: TuneCovers): boolean =>
  (a.from ?? 0) < (b.to ?? Number.POSITIVE_INFINITY) &&
  (b.from ?? 0) < (a.to ?? Number.POSITIVE_INFINITY);

/** Which element a check reads, whichever check it is. */
const placeOf = ({ at, key, tag }: KeptOn): string => `${tag}\0${at}\0${key}`;

/**
 * A keep's changes `later`, written while an earlier one's (`before`) are
 * still checked, each held to its own on the elements both read: what the
 * other keep sets there has moved since either check was made, and is the
 * other's to answer for. A change `later` writes over is read no more.
 */
export const partChecks = (
  before: readonly KeptChange[],
  later: readonly KeptChange[]
): void => {
  for (const was of before) {
    for (const now of later) {
      const there = new Map(now.each.map((one) => [placeOf(one), one]));
      for (const one of was.each) {
        const same = there.get(placeOf(one));
        if (!same) {
          continue;
        }
        one.besides = one.besides?.filter(([name]) => !now.sets.includes(name));
        same.besides = same.besides?.filter(
          ([name]) => !was.sets.includes(name)
        );
        if (
          meet(was.covers, now.covers) &&
          one.values.some(([name]) => now.sets.includes(name))
        ) {
          was.over = true;
        }
      }
    }
  }
};

/* A document that loaded as a keep wrote --------------------------------- */

/** When a keep's files were written, by the browser's clock (core `TuneWrittenMessage`). */
export interface WriteSpan {
  since: number;
  until: number;
}

/** How long past its load a document may go before its dev server's updates reach it: its socket opens after its modules have run, 270 ms after one's sheet came in Chromium on a busy machine. */
const HEARD_BY_MS = 1000;

/**
 * Whether the document in `view` loaded as `span`'s files were written. It
 * may have fetched one as it was, and a dev server tells an update only to
 * the pages whose socket is open (Vite 8's `ws.send`; vitejs/vite#21349):
 * nothing brings this one the write but another load.
 */
export const loadedThrough = (
  { performance }: Window,
  { since, until }: WriteSpan
): boolean => {
  const [load] = performance.getEntriesByType(
    "navigation"
  ) as PerformanceNavigationTiming[];
  const loaded = load?.loadEventEnd
    ? performance.timeOrigin + load.loadEventEnd
    : Number.POSITIVE_INFINITY;
  return performance.timeOrigin < until && loaded + HEARD_BY_MS > since;
};

/** `then` once the document in `view` has loaded, its load's own handlers run. */
export const whenLoaded = (view: Window, then: () => void): void => {
  if (view.document.readyState === "complete") {
    setTimeout(then);
  } else {
    view.addEventListener("load", () => setTimeout(then), { once: true });
  }
};
