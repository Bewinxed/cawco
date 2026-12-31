/**
 * The host's confirmation of the places a Tune trace names in a script, an
 * HTML, a Vue or an Astro file, before anything is traced or written at
 * them: the page
 * reads a place off a stamp or off React's fibers (preview overlay
 * react-place.ts), and only a place where the file has that element's own
 * tag opening at that line and column is used (Tune plan v3 §3.3).
 *
 * - The element's own place must open its tag (`<button` for a `button`),
 *   or a name its file binds that can hold that tag at the use it is drawn
 *   from (`<Comp` of `const Comp = asChild ? Slot : "button"`, every shadcn
 *   Button's; {@link OpensAs}), or the trace is refused: a place a step away
 *   (another column, the element's component's call) would write someone
 *   else's class. An element a library draws (its place in a package's file, or none on
 *   disk) is no one's to write there: it is kept as the page read it, and
 *   the trace starts at its nearest project use site (setter core
 *   `placeOf`), so it needs one.
 * - An ancestor's place that a value inherits from must open a host tag, by
 *   its own name or by such a one. One
 *   a library draws is kept as the page read it, as the element's own is:
 *   what it sets is traced from its nearest project use site, or is the
 *   agent's, and the element's other values are traced as they are.
 * - The tag of each component round an element (core `TuneWrap`) is
 *   confirmed as a use site is; where one isn't, none is told, as where
 *   the page can't say.
 * - Each use site must open a component's tag at exactly its place (`<Button`,
 *   `<UI.Box`, or a renamed import's `<TogglePrimitive`). The chain ends at
 *   the first in the project that does not: the next one out is another
 *   component's use, never this one's. A package's own is passed over, as
 *   no scope writes there.
 *
 * Each file is named from the root; an absolute one inside the root (React
 * 18's `_debugSource`, a source map's `file:`) is named from it here.
 *
 * A place the page read off React's fibers (the ask's `runtime`) in a file
 * edited since the page loaded is refused as one that opens no tag: React
 * keeps a reused fiber's first stack, and a server component's edit sends
 * the page no hot update, so the place may name the old code's line.
 */
import { statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  stampKey,
  type TuneAsk,
  type TuneCall,
  type TuneHolder,
  type TuneStamp,
  type TuneWrap,
} from "@cawco/core/stage-tune";
import { tuneWords as words } from "@cawco/core/words/tune";
import { HTML_FILE } from "@cawco/preview/html-places";
import { StoryRefusal } from "./story-file";
import { isOtherwiseEncoded } from "./tune/generated";
import { sourceText } from "./tune/text";

/** A file whose places this confirms by a script's or a stamp's name: a JSX lane's (the scripts it is written in), Vue's and Astro's. */
const SCRIPT_OR_SFC = /\.(?:[cm]?[jt]sx?|vue|astro)$/u;
/** Whether this confirms a file's places: those, and an HTML file's or a server template's (the preview proxy's stamp, PortBay's `data-pb-loc` among them, agent served-stamp.ts). */
const confirmable = (file: string): boolean =>
  SCRIPT_OR_SFC.test(file) || HTML_FILE.test(file);
const isVue = (file: string): boolean => file.endsWith(".vue");
/** A tag's name as written where it opens: a component's, a member's (`UI.Box`), a namespaced one. */
const OPENING = /^<([\w$.:-]+)/u;
/** A host element's tag: lower case first, as JSX tells it from a component's. */
const HOST_TAG = /^[a-z]/u;

/** The text at a place's line from its column, and the file from the root; null where the file is outside it or unread; refused where it isn't UTF-8. */
function textAt(
  root: string,
  place: TuneStamp
): { file: string; text: string } | null {
  const abs = isAbsolute(place.file) ? place.file : join(root, place.file);
  if (!abs.startsWith(`${root}${sep}`)) {
    return null;
  }
  let code: string;
  try {
    code = sourceText(abs);
  } catch {
    return null;
  }
  const file = relative(root, abs).split(sep).join("/");
  if (isOtherwiseEncoded(abs, code)) {
    // Its columns aren't the page's, which was read in the encoding it is in.
    throw new StoryRefusal({ message: words.encoding(file) });
  }
  const line = code.split("\n")[place.line - 1];
  return line === undefined
    ? null
    : { file, text: line.slice(place.column - 1) };
}

/** Whether a place is a library's: in a package's file, or outside the project. */
function library(root: string, place: TuneStamp): boolean {
  const abs = isAbsolute(place.file) ? place.file : join(root, place.file);
  return (
    !abs.startsWith(`${root}${sep}`) || abs.includes(`${sep}node_modules${sep}`)
  );
}

/** The tag that opens at `place`, and its file from the root; null where none does. */
function openedAt(
  root: string,
  place: TuneStamp
): { file: string; tag: string } | null {
  const at = textAt(root, place);
  const tag = at?.text.match(OPENING)?.[1];
  return at && tag ? { file: at.file, tag } : null;
}

/** An ask's run-time places, and when its page loaded. */
interface Read {
  loaded: number | null;
  runtime: ReadonlySet<string>;
}

/** Whether a place read at run time is in a file edited since its page loaded. */
function old(root: string, read: Read, place: TuneStamp): boolean {
  if (read.loaded === null || !read.runtime.has(stampKey(place))) {
    return false;
  }
  try {
    const abs = isAbsolute(place.file) ? place.file : join(root, place.file);
    return statSync(abs).mtimeMs > read.loaded;
  } catch {
    return false;
  }
}

/** `place` as confirmed opening a tag `fits` takes: named from the root; null where none does. */
function confirmed<T extends TuneStamp>(
  root: string,
  place: T,
  fits: (tag: string) => boolean
): T | null {
  if (!confirmable(place.file)) {
    // Svelte's place, its compiler's own: confirmed by Svelte's lane (setter core `placeOf`).
    return place;
  }
  const opened = openedAt(root, place);
  return opened && fits(opened.tag) ? { ...place, file: opened.file } : null;
}

/** The elements the tag at a place of the project's opens by a name its file binds, drawn from the use sites `calls`, as the class it gives is read (tune/trace.ts `elementsOpened`); none where the file can't say. */
export type OpensAs = (
  one: Pick<TuneAsk, "calls" | "stamp">
) => Promise<readonly string[]>;

/** `place` as confirmed opening an element `fits` takes ({@link confirmed}), by the tag's own name, or by what the name can hold at the use it is drawn from. */
async function confirmedElement(
  root: string,
  { calls, stamp }: Pick<TuneAsk, "calls" | "stamp">,
  fits: (tag: string) => boolean,
  opensAs: OpensAs
): Promise<TuneStamp | null> {
  const own = confirmed(root, stamp, fits);
  const named = own ?? confirmed(root, stamp, usesComponent);
  if (own || !named) {
    return own;
  }
  return (await opensAs({ calls, stamp: named })).some(fits) ? named : null;
}

/** Whether a tag as written is the element `tag` (a host tag's case is the DOM's to change). */
const isTag =
  (tag: string) =>
  (written: string): boolean =>
    written.toLowerCase() === tag.toLowerCase();

/**
 * Whether a tag as written is a use of a component: one opening at exactly
 * the place React gave. Its name needn't be React's: an import renames it
 * (`Toggle as TogglePrimitive`), and a `memo` or `forwardRef` names it
 * otherwise; a host tag there is no use.
 */
const usesComponent = (written: string): boolean => !HOST_TAG.test(written);

/** Whether a tag as written in a Vue file may be a component's use: any, since one is written in lower case too (`<base-card>`, `<router-link>`), and what it calls is the trace's to resolve (tune/setter/walk.ts `useSiteOf`). */
const mayUseVue = (): boolean => true;

/** A use site confirmed; null where none opens there. */
function placedCall(root: string, read: Read, call: TuneCall): TuneCall | null {
  if (vueUnplaced(call)) {
    // A Vue use site the page names by its file alone: no tag there is told from the others (tune/vue-uses.ts), which the trace says.
    return call;
  }
  return old(root, read, call)
    ? null
    : confirmed(root, call, isVue(call.file) ? mayUseVue : usesComponent);
}

/** The use sites an element stands in, innermost first, as far as each in the project is confirmed. */
function confirmedCalls(
  root: string,
  read: Read,
  calls: TuneCall[]
): TuneCall[] {
  const out: TuneCall[] = [];
  for (const call of calls) {
    const placed = placedCall(root, read, call);
    if (placed) {
      out.push(placed);
    } else if (!library(root, call)) {
      break;
    }
  }
  return out;
}

/** The components round an element (core `TuneWrap`), each one's tag with its use sites confirmed; undefined, as where the page can't tell, where one isn't. */
function confirmedWraps(
  root: string,
  read: Read,
  wraps: TuneWrap[] | undefined
): TuneWrap[] | undefined {
  const out: TuneWrap[] = [];
  for (const one of wraps ?? []) {
    const stamp = old(root, read, one.stamp)
      ? null
      : confirmed(root, one.stamp, usesComponent);
    if (!stamp) {
      return;
    }
    out.push({ ...one, calls: confirmedCalls(root, read, one.calls), stamp });
  }
  return wraps && out;
}

/** A Vue use site the page read off its component instance and the host found no one tag for: its file, and line 0 (tune/vue-uses.ts). */
export const vueUnplaced = (call: TuneCall): boolean =>
  call.line === 0 && isVue(call.file);

async function confirmedHolder(
  root: string,
  read: Read,
  holder: TuneHolder,
  opensAs: OpensAs
): Promise<TuneHolder> {
  if (old(root, read, holder.stamp)) {
    throw new StoryRefusal({ message: words.placeOld(holder.stamp.file) });
  }
  const calls = confirmedCalls(root, read, holder.calls);
  const stamp = library(root, holder.stamp)
    ? holder.stamp
    : await confirmedElement(
        root,
        { calls, stamp: holder.stamp },
        (tag) => HOST_TAG.test(tag),
        opensAs
      );
  if (!stamp) {
    throw new StoryRefusal({
      message: `${holder.stamp.file}:${holder.stamp.line}:${holder.stamp.column} opens no element there, so the value ${holder.name} passes on isn't traced from it.`,
    });
  }
  const wraps = confirmedWraps(root, read, holder.wraps);
  return { ...holder, stamp, calls, wraps };
}

/** `ask` with each place it names confirmed in its file under `root`; refused where the element's own isn't. */
export async function confirmedAsk(
  root: string,
  ask: TuneAsk,
  opensAs: OpensAs
): Promise<TuneAsk> {
  const read: Read = {
    loaded: ask.loaded ?? null,
    runtime: new Set(ask.runtime ?? []),
  };
  if (old(root, read, ask.stamp)) {
    throw new StoryRefusal({ message: words.placeOld(ask.stamp.file) });
  }
  const calls = confirmedCalls(root, read, ask.calls);
  const use = ask.calls.find((call) => !library(root, call));
  if (use && library(root, ask.stamp) && old(root, read, use)) {
    // A library's element is written at its nearest use site: one the file has moved since is no place to write.
    throw new StoryRefusal({ message: words.placeOld(use.file) });
  }
  const drawn =
    library(root, ask.stamp) &&
    calls.some((call) => !library(root, call)) &&
    ask.stamp;
  const stamp =
    drawn ||
    (await confirmedElement(
      root,
      { calls, stamp: ask.stamp },
      isTag(ask.tag),
      opensAs
    ));
  if (!stamp) {
    const place = `${ask.stamp.file}:${ask.stamp.line}:${ask.stamp.column}`;
    const opened = confirmable(ask.stamp.file)
      ? openedAt(root, ask.stamp)?.tag
      : undefined;
    // A host tag there that isn't this one's: the place the page found is an element's it stands in (a page's script made this one).
    throw new StoryRefusal({
      message:
        opened && HOST_TAG.test(opened)
          ? words.notWrittenThere(ask.tag, place, opened)
          : `${place} doesn't open a <${ask.tag}> there, so Tune won't trace or write at it.`,
    });
  }
  const held = async (one: TuneHolder | null | undefined) =>
    one ? await confirmedHolder(root, read, one, opensAs) : null;
  return {
    ...ask,
    stamp,
    calls,
    wraps: confirmedWraps(root, read, ask.wraps),
    winners: await Promise.all(
      ask.winners.map(async (winner) => ({
        ...winner,
        chain: await Promise.all(
          winner.chain.map(async (link) => ({
            ...link,
            holder: await held(link.holder),
            bearer: await held(link.bearer),
          }))
        ),
      }))
    ),
  };
}
