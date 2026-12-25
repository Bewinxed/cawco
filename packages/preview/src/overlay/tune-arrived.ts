/**
 * Whether a keep's write has reached the page, told apart from every other
 * change the page makes. Sheets and updates come for much that is no write
 * of the keep's (another file edited, a part that mounts), and on a loaded
 * machine the write's own come seconds behind them: a write that doesn't
 * show has missed only on a page that has it. Two things say the page does:
 *
 * - its text stands there ({@link textStands}): the classes it puts on an
 *   element and none of those it takes off, or, in the rule or the
 *   element's own style it writes, what it declares there, or no longer
 *   what it takes away;
 * - for a write in a rule, the page's dev server said so
 *   ({@link ServerUpdates.brought}): an update Vite stamped after the file was
 *   written has landed, and it names the file, made the page fetch it again,
 *   or names the sheet the written rule stands in (a file other sheets
 *   `@import` is no module of its own). A sheet that landed is every
 *   element's. A component's module that landed has run, and its elements are
 *   drawn again after, seconds after on a starved machine, so for a class or
 *   an element's own style that word says nothing: two correct keeps of 2,311
 *   were put back on it at a load of 150 to 340, the element still in its old
 *   class.
 *
 * A class is written once its rule is in the page's sheets too
 * ({@link ruled}): a build that makes its stylesheet apart from its modules
 * (a Tailwind CLI's) puts the class on the element first.
 */

import type { Built } from "./tune-cascade";
import { classKey } from "./tune-cascade-names";

/** What a change's write puts on the page: by it the page is known to have the write. */
export interface Written {
  /** The classes it puts on the element, and those it takes off; null for a write of a declaration. */
  classes: { added: string[]; removed: string[] } | null;
  /** What it declares, as it writes it (`["--text-base", "18px"]`); a value of none is a declaration taken away. */
  declares: [name: string, value: string][];
  /** The files it is in, from the toolchain root. */
  files: string[];
  /** The rule it declares in, by its whole selector (empty where the page has none to name); null for the element's own style. */
  rule: string | null;
  /** The file of the sheet that rule stands in (tune-cascade.ts `Entry.sheet`). */
  sheet: string | null;
}

const textsIn = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((one) => typeof one === "string")
    ? value
    : null;
const textOrNone = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

/** What a check saved before a reload says its write puts on the page, read back; null for any other shape. */
export function writtenFrom(value: unknown): Written | null {
  const { classes, declares, files, rule, sheet } = (value ?? {}) as Partial<
    Record<keyof Written, unknown>
  >;
  const { added, removed } = (classes ?? {}) as Record<string, unknown>;
  const names = { added: textsIn(added), removed: textsIn(removed) };
  const from = textsIn(files);
  const pairs = Array.isArray(declares) ? declares.map(textsIn) : null;
  if (!(
    from &&
    pairs?.every((pair) => pair?.length === 2) &&
    textOrNone(rule) &&
    textOrNone(sheet)
  )) {
    return null;
  }
  return {
    classes:
      names.added && names.removed
        ? { added: names.added, removed: names.removed }
        : null,
    declares: pairs as [string, string][],
    files: from,
    rule,
    sheet,
  };
}

/** `value` as a style writes `name`'s back: what the page's own declarations are compared with. */
const asWritten = (name: string, value: string): string => {
  const { style } = document.createElement("div");
  style.setProperty(name, value);
  return style.getPropertyValue(name);
};

/** Whether `style` declares every one of `declares`, and none of those taken away. */
const declaresAll = (
  style: CSSStyleDeclaration | undefined,
  declares: Written["declares"]
): boolean =>
  declares.length > 0 &&
  declares.every(
    ([name, value]) =>
      (style?.getPropertyValue(name) ?? "") === asWritten(name, value)
  );

/** Whether an element is still given the class a write takes out, or all of those it puts there: neither, and a state of its own gives it other ones now. Always so for a write that takes none out. */
export const givenEither = (
  { added, removed }: NonNullable<Written["classes"]>,
  el: Element
): boolean =>
  removed.length === 0 ||
  removed.some((name) => el.classList.contains(name)) ||
  added.every((name) => el.classList.contains(name));

/** Whether the page's sheets, as `built` read them, hold a rule for every class a write adds. */
export const ruled = ({ classes }: Written, built: Built): boolean =>
  (classes?.added ?? []).every((name) => built.keys.has(classKey(name)));

/** Whether a write's text stands on `on`, the element it writes on with its own style as the page set it (null where the element read is another), or in the page's sheets as `built` read them. */
export function textStands(
  { classes, declares, rule }: Written,
  on: { el: Element; style: CSSStyleDeclaration | undefined } | null,
  built: Built
): boolean {
  if (classes) {
    return (
      on !== null &&
      classes.added.every((name) => on.el.classList.contains(name)) &&
      !classes.removed.some((name) => on.el.classList.contains(name))
    );
  }
  if (rule === null) {
    return on !== null && declaresAll(on.style, declares);
  }
  const rules = new Set(
    built.declarations
      .filter(({ entry }) => entry.whole === rule)
      .map(({ entry }) => entry.rule)
  );
  const taken = declares.every(([, value]) => value === "");
  // A declaration taken away may take its rule with it, where it was the rule's only one.
  return taken && rule !== ""
    ? [...rules].every((one) => declaresAll(one?.style, declares))
    : [...rules].some((one) => declaresAll(one?.style, declares));
}

/** One update a dev server sent this page. */
interface Update {
  /** When it reached the page, epoch ms by the page's clock. */
  begun: number;
  landed: boolean;
  /** Each module it names or made the page fetch again, by its path, with the server's stamp for it (epoch ms by the server's clock). */
  modules: { path: string; stamp: number }[];
}

/** The most updates kept: a check asks after those of the last seconds. */
const UPDATES_MOST = 64;
/** Where Vite serves a file outside its root from: its whole path follows. */
const OUTSIDE_ROOT = /^\/@fs(?=\/)/u;
/** What a file's name begins with before its first folder: the steps out of the toolchain root, or a whole path's slash. */
const BEFORE_FOLDERS = /^(?:\.{0,2}\/)+/u;

/** Whether module path `path`, from the server's root, is `file`'s, from the toolchain's (or its whole path): one ends in the other. */
const sameFile = (path: string, file: string): boolean => {
  const served = path.replace(OUTSIDE_ROOT, "");
  const named = `/${file.replace(BEFORE_FOLDERS, "")}`;
  return served.endsWith(named) || named.endsWith(served);
};

/** A module's address as Vite names it, its path alone. */
const pathOf = (address: string): string =>
  decodeURI(new URL(address, location.origin).pathname);

/** The modules a Vite update's payload names; none for any other shape. */
const modulesIn = (payload: unknown): Update["modules"] => {
  const updates = (payload as { updates?: unknown } | null)?.updates;
  if (!Array.isArray(updates)) {
    return [];
  }
  return updates.flatMap((one: Record<string, unknown>) => {
    const stamp = Number(one.timestamp);
    return [one.path, one.acceptedPath].flatMap((path) =>
      typeof path === "string" ? [{ path: pathOf(path), stamp }] : []
    );
  });
};

/** The updates Vite's client says it was sent (`vite:beforeUpdate`) and applied (`vite:afterUpdate`), each with every module it brought: several can be on their way at once, and one landing says nothing of another. */
export class ServerUpdates {
  /** When one last landed, epoch ms by the page's clock; 0 before any has. */
  landedAt = 0;
  private readonly sent = new Map<unknown, Update>();
  /** What the page fetches while an update is on its way: a changed file that names no boundary of its own (a script a component imports) is fetched again under the update's stamp. */
  private fetches: PerformanceObserver | null = null;
  private readonly fetched: Update["modules"] = [];

  /** An update's payload is in, its modules not yet fetched. */
  begun(payload: unknown): void {
    this.sent.set(payload, {
      begun: Date.now(),
      landed: false,
      modules: modulesIn(payload),
    });
    for (const [old] of this.sent) {
      if (this.sent.size <= UPDATES_MOST) {
        break;
      }
      this.sent.delete(old);
    }
    if (!this.fetches) {
      this.fetches = new PerformanceObserver((list) =>
        this.keep(list.getEntries())
      );
      this.fetches.observe({ type: "resource" });
    }
  }

  /** That payload's modules are fetched and run. */
  landed(payload: unknown): void {
    this.keep(this.fetches?.takeRecords() ?? []);
    const update = this.sent.get(payload);
    if (update) {
      const stamps = new Set(update.modules.map(({ stamp }) => stamp));
      update.modules.push(
        ...this.fetched.filter(({ stamp }) => stamps.has(stamp))
      );
      update.landed = true;
    }
    this.landedAt = Date.now();
    if ([...this.sent.values()].every((one) => one.landed)) {
      this.fetches?.disconnect();
      this.fetches = null;
      this.fetched.length = 0;
    }
  }

  /** Whether an update that reached the page since `since` is still on its way. */
  due(since: number): boolean {
    return [...this.sent.values()].some(
      (one) => !one.landed && one.begun >= since
    );
  }

  /** Whether an update the server stamped at `at` or after (its own clock) has landed, and a file written then is on the page with it, or is on its way; null for none. */
  arrival(at: number): "due" | "landed" | null {
    const since = [...this.sent.values()].filter(({ modules }) =>
      modules.some(({ stamp }) => stamp >= at)
    );
    if (since.some(({ landed }) => landed)) {
      return "landed";
    }
    return since.length > 0 ? "due" : null;
  }

  /** Whether an update that holds `file` as it was written at `at` (the server's clock) has landed: by the file's own name, or by that of the sheet its rule stands in. */
  brought(file: string, at: number, sheet: string | null): boolean {
    return [...this.sent.values()].some(
      ({ landed, modules }) =>
        landed &&
        modules.some(
          ({ path, stamp }) =>
            stamp >= at &&
            (sameFile(path, file) || (sheet !== null && sameFile(path, sheet)))
        )
    );
  }

  private keep(entries: PerformanceEntryList): void {
    for (const { name } of entries) {
      const stamp = Number(new URL(name).searchParams.get("t") ?? Number.NaN);
      if (Number.isFinite(stamp)) {
        this.fetched.push({ path: pathOf(name), stamp });
      }
    }
  }
}
