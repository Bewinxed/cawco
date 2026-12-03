/**
 * A keep, written by the stage host on Save's path (tsk-618, Decisions:
 * "Writing"; click-to-tune-mechanics.md §3): each kept change's plan, made
 * by the trace, spliced into its file at its span, nothing printed back
 * from a syntax tree. Only a step is written: the step's token must be on
 * the property's scale as the host reads it now, and its text must be the
 * class that reads that token (Tailwind compiles it and it reads the
 * token's variable) or the token's own `var()`.
 *
 * A file another writer changed keeps their edit (the 028d4bb1aa re-read):
 * the text the write was made from is read again just before writing, and
 * when it changed the writes are made again on the newer text. A span is
 * found where the trace saw it, else by the whole literal or declaration
 * round it, wherever an edit elsewhere moved it; where that stretch itself
 * changed, the change is refused, unwritten: the line changed since the
 * element was chosen.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import {
  isManualStep,
  manualValueOf,
  planKeyOf,
  plannedText,
  planOf,
  planWritesCssValue,
  SCALE_OF,
  type TuneKeep,
  type TunePlan,
  type TuneRefusal,
  type TuneScale,
  type TuneWritten,
  type TuneWrote,
  validManualValue,
} from "@cawco/core/stage-tune";
import { tuneWords as words } from "@cawco/core/words/tune";
import { stepsOf } from "./scale";
import {
  isThemeShadowClass,
  type Tailwind,
  tailwindAt,
  writtenBy,
} from "./tailwind";

/** How many times the writes are made again on a file's newer text before they are refused. */
const WRITE_TRIES = 3;
/** A file a written change may span lines in: a stylesheet's rule under a band, a style block's. */
const MULTILINE = /\.(?:css|svelte)$/u;
const NODE_MODULES = "/node_modules/";
const SPACES = /\s+/u;

/** A refusal of a kept change, with the pin the agent gets in its place: the change's from → to and where, when its plan says them. */
const refused = (
  code: string,
  said: string,
  change?: { plan: TunePlan; to: string }
): TuneRefusal => ({
  code,
  words: said,
  offers: ["pin"],
  pin: change
    ? words.pin(
        change.plan.file,
        change.plan.property,
        change.plan.from,
        change.to,
        said
      )
    : said,
});

/** A checked change as its refusal's pin names it: its plan, and the class or value it was to write. */
const pinned = (one: Checked): { plan: TunePlan; to: string } => ({
  plan: one.plan,
  to: one.plan.keys[one.step] ?? one.step,
});

/** Whether `token` is a step of `scale` as the project lists it now: the manifest's list, the theme's namespaces, or the family's custom properties. */
function onScale(
  root: string,
  scale: TuneScale,
  token: string,
  tw: Tailwind | null
): boolean {
  const steps = stepsOf(root, scale, token, tw, [token]);
  return steps.some((one) => one.token === token);
}

/** Whether a step's text writes `token` and nothing else: its `var()`, or classes Tailwind makes of which one reads it. */
function writesStep(text: string, token: string, tw: Tailwind | null): boolean {
  if (text === `var(${token})`) {
    return true;
  }
  if (!tw) {
    return false;
  }
  const classes = text.split(SPACES).filter(Boolean);
  return (
    classes.length > 0 &&
    classes.every((one) => writtenBy(tw, one) !== null) &&
    classes.some(
      (one) =>
        (writtenBy(tw, one) ?? []).some((each) =>
          each.value.includes(`var(${token}`)
        ) || isThemeShadowClass(tw, one, token)
    )
  );
}

/** Where a plan's span stands in `text` now: where the trace saw it, else where its anchor moved to; null where either changed. */
function spanIn(
  text: string,
  plan: TunePlan
): { end: number; start: number } | null {
  const { anchor } = plan;
  if (
    text.slice(anchor.start, anchor.end) === anchor.text &&
    text.slice(plan.start, plan.end) === plan.text
  ) {
    return { start: plan.start, end: plan.end };
  }
  const at = text.indexOf(anchor.text);
  if (at === -1 || text.indexOf(anchor.text, at + 1) !== -1) {
    return null;
  }
  const shift = at - anchor.start;
  const start = plan.start + shift;
  const end = plan.end + shift;
  return text.slice(start, end) === plan.text ? { start, end } : null;
}

/** One kept change read and checked: its plan and the text its step writes, or why it can't be written. */
interface Checked {
  index: number;
  made: string;
  plan: TunePlan;
  step: string;
}

/** A refused change of a keep, by its place in it. */
type Refusal = TuneWritten["refused"][number];

/** Whether `step` writes a permitted scale token or validated manual value for `plan`. */
function validStepWrite(
  root: string,
  plan: TunePlan,
  step: string,
  key: string,
  tw: Tailwind | null
): boolean {
  if (!isManualStep(step)) {
    return (
      onScale(root, SCALE_OF[plan.property], step, tw) &&
      writesStep(key, step, tw)
    );
  }
  const raw = manualValueOf(step);
  if (raw === null || validManualValue(plan.property, raw) === null) {
    return false;
  }
  return (
    planWritesCssValue(plan) || (tw !== null && writtenBy(tw, key) !== null)
  );
}

/** One kept change read and checked against the host's own reading: its file and what it writes, or why it can't be written. */
async function checked(
  root: string,
  index: number,
  change: TuneKeep["changes"][number]
): Promise<{ abs: string; checked: Checked } | Refusal> {
  const plan = planOf(change.plan);
  if (!plan) {
    return {
      change: index,
      refusal: refused(
        "unreadable",
        words.unreadable("the change", "its plan isn't the host's")
      ),
    };
  }
  const abs = isAbsolute(plan.file) ? plan.file : resolve(root, plan.file);
  if (
    relative(root, abs).startsWith("..") ||
    abs.includes(NODE_MODULES) ||
    !existsSync(abs)
  ) {
    return {
      change: index,
      refusal: refused("outside", words.outside(plan.file)),
    };
  }
  const tw = plan.tailwind
    ? await tailwindAt(root, resolve(root, plan.tailwind)).catch(() => null)
    : null;
  const made = plannedText(plan, change.step);
  const key = planKeyOf(plan, change.step);
  const valid =
    made !== null &&
    key !== null &&
    made.includes(key) &&
    (MULTILINE.test(abs) || !made.includes("\n")) &&
    validStepWrite(root, plan, change.step, key, tw);
  if (!(valid && made !== null)) {
    return {
      change: index,
      refusal: refused("off-step", words.offStep(change.step, plan.property), {
        plan,
        to: key ?? change.step,
      }),
    };
  }
  return { abs, checked: { index, made, plan, step: change.step } };
}

/** A file's changes made on `text`: the new text, what each wrote at its lines, and the changes whose span changed. */
function spliced(
  file: string,
  text: string,
  changes: Checked[]
): { out: string; stale: Checked[]; wrote: TuneWrote[] } {
  const placed: { change: Checked; end: number; start: number }[] = [];
  const stale: Checked[] = [];
  for (const change of changes) {
    const span = spanIn(text, change.plan);
    if (span) {
      placed.push({ change, ...span });
    } else {
      stale.push(change);
    }
  }
  // Later spans first, so each offset still stands when it is written.
  placed.sort((a, b) => b.start - a.start);
  let out = text;
  for (const one of placed) {
    out = out.slice(0, one.start) + one.change.made + out.slice(one.end);
  }
  // Each change's lines in the written text: the earlier changes' lengths moved it.
  const wrote = placed.map((one): TuneWrote => {
    const moved = placed
      .filter((other) => other.start < one.start)
      .reduce(
        (by, other) =>
          by + other.change.made.length - (other.end - other.start),
        0
      );
    const start = one.start + moved;
    const { plan, step, made } = one.change;
    return {
      file,
      lines: {
        from: out.slice(0, start).split("\n").length,
        to: out.slice(0, start + made.length).split("\n").length,
      },
      property: plan.property,
      sides: plan.sides,
      from: plan.from,
      to: planKeyOf(plan, step) ?? made,
      scope: plan.scope,
    };
  });
  return { out: placed.length > 0 ? out : text, stale, wrote };
}

/** A file's changes written, on its text as it stands when it lands (made again on another writer's newer text), or each refused. */
function writtenFile(
  abs: string,
  file: string,
  changes: Checked[]
): { refused: Refusal[]; tuned: TuneWrote[] } {
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    const text = readFileSync(abs, "utf8");
    const { out, stale, wrote } = spliced(file, text, changes);
    if (readFileSync(abs, "utf8") !== text) {
      continue;
    }
    if (out !== text) {
      writeFileSync(abs, out);
    }
    return {
      tuned: wrote,
      refused: stale.map((one) => ({
        change: one.index,
        refusal: refused(
          "changed",
          words.changed(
            `${file}:${text.slice(0, one.plan.start).split("\n").length}`
          ),
          pinned(one)
        ),
      })),
    };
  }
  return {
    tuned: [],
    refused: changes.map((one) => ({
      change: one.index,
      refusal: refused("kept-changing", words.keptChanging(file), pinned(one)),
    })),
  };
}

/** A keep written (core stage-tune `TuneKeep`): each change, or why it was refused. */
export async function tuneWritten(
  root: string,
  keep: TuneKeep
): Promise<TuneWritten> {
  const tuned: TuneWrote[] = [];
  const refusals: Refusal[] = [];
  const byFile = new Map<string, Checked[]>();
  for (const [index, change] of keep.changes.entries()) {
    const read = await checked(root, index, change);
    if ("refusal" in read) {
      refusals.push(read);
      continue;
    }
    byFile.set(read.abs, [...(byFile.get(read.abs) ?? []), read.checked]);
  }
  for (const [abs, changes] of byFile) {
    const done = writtenFile(abs, relative(root, abs), changes);
    tuned.push(...done.tuned);
    refusals.push(...done.refused);
  }
  return { tuned, refused: refusals.sort((a, b) => a.change - b.change) };
}
