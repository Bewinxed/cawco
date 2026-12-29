/**
 * The rules a chosen element's values come from, followed through a change
 * of the page's sheets. A read names each by its place in the build of the
 * sheets it was made of (tune-cascade.ts `Entry.number`), and a build made
 * after a rule went in above it has another rule at that place. So each is
 * found again by what it is: the sheet it stands in, the rules and group
 * rules round it, its selector, and what it declares. Where several are
 * alike in all of that (a selector written twice), it is the one at its
 * place among as many, else the one that still gives its value. One found
 * by none of these is lost, and what is drawn of it says so.
 *
 * A CSS Module's class may be served under another name after each edit
 * (Vite's default hashes the module's text): a rule of one is told by the
 * names its file writes, which the host says (core `TuneAsk.modules`).
 */

import type { TuneTraced } from "@cawco/core/stage-tune";
import type { Built, Declaration, Root } from "./tune-cascade";
import type { Link, Setter } from "./tune-cascade-read";

/** By the sheet each stands in, a page's CSS Modules' classes: as they are served, and as their file writes them. */
export type ServedNames = NonNullable<TuneTraced["modules"]>;

/** A class name in a selector, escaped as CSS writes it. */
const CLASS = /\.((?:\\.|[\w-])+)/gu;
const ESCAPE = /\\/gu;
/** What an address names a file's version by. */
const VERSION = /[?#].*$/u;

/** `text` with each class `to` names in place of itself. */
const renamed = (
  text: string,
  to: (name: string) => string | undefined
): string =>
  text.replace(CLASS, (whole, name: string) => {
    const other = to(name.replace(ESCAPE, ""));
    return other === undefined ? whole : `.${CSS.escape(other)}`;
  });

/** Selector `text`, written of modules served as `was`, as those served as `now` have it; as it stands where a class of it is served no more. */
export const servedNow = (
  text: string,
  was: ServedNames,
  now: ServedNames
): string =>
  renamed(text, (name) => {
    const sheet = Object.keys(was).find((one) => was[one]?.[name]);
    const local = sheet === undefined ? undefined : was[sheet]?.[name];
    return Object.entries((sheet && now[sheet]) || {}).find(
      ([, own]) => own === local
    )?.[0];
  });

/** Whether `built` is the build `one` was read of. */
const isOf = (built: Built, one: Declaration): boolean =>
  built.declarations[one.id - 1] === one;

/** The rules one chosen element's values were read from. */
export class RulesRead {
  private builds: ReadonlyMap<Root, Built>;
  /** Every module class this element was ever told of, as served, by the one its file writes. */
  private readonly locals = new Map<string, string>();

  constructor(builds: ReadonlyMap<Root, Built>, modules: ServedNames = {}) {
    this.builds = builds;
    this.learn(modules);
  }

  /** What the page's CSS Modules serve their classes as, told anew. */
  learn(modules: ServedNames): void {
    for (const names of Object.values(modules)) {
      for (const [served, local] of Object.entries(names)) {
        this.locals.set(served, local);
      }
    }
  }

  /** The rules of `links` as the page's sheets have them now, by the builds that stand for its roots: each found again is put in its place, one that isn't stays as it was read ({@link isLost}). */
  follow(links: Iterable<Link>, now: ReadonlyMap<Root, Built>): void {
    for (const link of links) {
      link.setter = this.setterNow(link.setter, now);
      if (link.handed) {
        link.handed = this.setterNow(link.handed, now) ?? link.handed;
      }
    }
    this.builds = now;
  }

  /** Whether a rule stands in none of the builds it was last followed to. */
  isLost(setter: Setter | null): boolean {
    return (
      setter?.kind === "rule" &&
      ![...this.builds.values()].some((one) => isOf(one, setter.declaration))
    );
  }

  private setterNow<T extends Setter | null>(
    setter: T,
    now: ReadonlyMap<Root, Built>
  ): T {
    if (setter?.kind !== "rule") {
      return setter;
    }
    const { declaration } = setter;
    const builds = [...now.values()];
    if (builds.some((one) => isOf(one, declaration))) {
      return setter;
    }
    const [root, before] =
      [...this.builds].find(([, one]) => isOf(one, declaration)) ?? [];
    const own = root && now.get(root);
    for (const built of own ? [own] : builds) {
      const found = this.found(declaration, built, before ?? null);
      if (found) {
        return { ...setter, declaration: found };
      }
    }
    return setter;
  }

  /** `was`, of build `before`, as `built` has it; null where none is it, or which is can't be told. */
  private found(
    was: Declaration,
    built: Built,
    before: Built | null
  ): Declaration | null {
    const alike = this.alike(was, built);
    const stood = before ? this.alike(was, before) : [was];
    if (alike.length === stood.length) {
      return alike[stood.indexOf(was)] ?? null;
    }
    const [only, more] = alike.filter((one) => one.value === was.value);
    return only && !more ? only : null;
  }

  /** The declarations of `built` that are what `one` is, in the page's order. */
  private alike(one: Declaration, built: Built): Declaration[] {
    const own = this.identity(one);
    return built.declarations.filter(
      (each) =>
        each.name === one.name &&
        each.declared === one.declared &&
        each.important === one.important &&
        this.identity(each) === own
    );
  }

  /** Where a declaration stands, by what is written round it. */
  private identity({ entry }: Declaration): string {
    const { kind, nested, path, selector, sheet } = entry;
    const own = (text: string) =>
      renamed(text, (name) => this.locals.get(name));
    return JSON.stringify([
      kind,
      sheet?.startsWith("http") ? sheet.replace(VERSION, "") : sheet,
      path.map(own),
      nested.map(own),
      own(selector),
    ]);
  }
}
