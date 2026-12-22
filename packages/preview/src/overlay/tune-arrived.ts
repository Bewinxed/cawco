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
 * - the page's dev server said so ({@link ServerUpdates.brought}): an update
 *   Vite stamped after the file was written has landed, and it names the
 *   file, made the page fetch it again, or names the sheet the written rule
 *   stands in (a file other sheets `@import` is no module of its own).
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
