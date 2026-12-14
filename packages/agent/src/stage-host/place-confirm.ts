/**
 * The host's confirmation of the places a Tune trace names in a script file
 * (React's lane), before anything is traced or written at them: the page
 * reads a place off a stamp or off React's fibers (preview overlay
 * react-place.ts), and only a place where the file has that element's own
 * tag opening at that line and column is used (Tune plan v3 §3.3).
 *
 * - The element's own place must open its tag (`<button` for a `button`),
 *   or the trace is refused: a place a step away (another column, the
 *   element's component's call) would write someone else's class.
 * - An ancestor's place that a value inherits from must open a host tag.
 * - Each use site must open its component's tag (`<Button`, or `<UI.Box`
 *   for `Box`); one that does not is left out, so no scope writes there.
 *
 * Each file is named from the root; an absolute one inside the root (React
 * 18's `_debugSource`, a source map's `file:`) is named from it here.
 */
import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import type {
  TuneAsk,
  TuneCall,
  TuneHolder,
  TuneStamp,
} from "@cawco/core/stage-tune";
import { StoryRefusal } from "./story-file";

/** A file whose places this confirms: React's (JSX and the scripts it is written in). */
const SCRIPT = /\.[cm]?[jt]sx?$/u;
/** A tag's name as written where it opens: a component's, a member's (`UI.Box`), a namespaced one. */
const OPENING = /^<([\w$.:-]+)/u;
/** A host element's tag: lower case first, as JSX tells it from a component's. */
const HOST_TAG = /^[a-z]/u;

/** The text at a place's line from its column, and the file from the root; null where the file is outside it or unread. */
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
    code = readFileSync(abs, "utf8");
  } catch {
    return null;
  }
  const line = code.split("\n")[place.line - 1];
  return line === undefined
    ? null
    : {
        file: relative(root, abs).split(sep).join("/"),
        text: line.slice(place.column - 1),
      };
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

/** `place` as confirmed opening a tag `fits` takes: named from the root; null where none does. */
function confirmed<T extends TuneStamp>(
  root: string,
  place: T,
  fits: (tag: string) => boolean
): T | null {
  if (!SCRIPT.test(place.file)) {
    // Another lane's place (Svelte's compiler, Vue's): confirmed by its own.
    return place;
  }
  const opened = openedAt(root, place);
  return opened && fits(opened.tag) ? { ...place, file: opened.file } : null;
}

/** Whether a tag as written is the element `tag` (a host tag's case is the DOM's to change). */
const isTag =
  (tag: string) =>
  (written: string): boolean =>
    written.toLowerCase() === tag.toLowerCase();

/** Whether a tag as written uses `component`: by its name, or as a member (`UI.Box`). */
const usesComponent =
  (component: string) =>
  (written: string): boolean =>
    written === component || written.endsWith(`.${component}`);

const confirmedCalls = (root: string, calls: TuneCall[]): TuneCall[] =>
  calls.flatMap(
    (call) => confirmed(root, call, usesComponent(call.component)) ?? []
  );

function confirmedHolder(root: string, holder: TuneHolder): TuneHolder {
  const stamp = confirmed(root, holder.stamp, (tag) => HOST_TAG.test(tag));
  if (!stamp) {
    throw new StoryRefusal({
      message: `${holder.stamp.file}:${holder.stamp.line}:${holder.stamp.column} opens no element there, so the value ${holder.name} passes on isn't traced from it.`,
    });
  }
  return { ...holder, stamp, calls: confirmedCalls(root, holder.calls) };
}

/** `ask` with each place it names confirmed in its file under `root`; refused where the element's own isn't. */
export function confirmedAsk(root: string, ask: TuneAsk): TuneAsk {
  const stamp = confirmed(root, ask.stamp, isTag(ask.tag));
  if (!stamp) {
    throw new StoryRefusal({
      message: `${ask.stamp.file}:${ask.stamp.line}:${ask.stamp.column} doesn't open a <${ask.tag}> there, so Tune won't trace or write at it.`,
    });
  }
  return {
    ...ask,
    stamp,
    calls: confirmedCalls(root, ask.calls),
    winners: ask.winners.map((winner) => ({
      ...winner,
      chain: winner.chain.map((link) => ({
        ...link,
        holder: link.holder ? confirmedHolder(root, link.holder) : null,
      })),
    })),
  };
}
