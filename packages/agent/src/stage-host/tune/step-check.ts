/**
 * Whether a plan can write a step: the one rule the trace offers a step by
 * and the keep writes it by (tune/trace.ts, tune/write.ts), so nothing is
 * offered that a keep refuses.
 *
 * A step is written only where its token is on the property's scale as the
 * host reads it now, and its text is the class that reads that token or the
 * token's own `var()`. A step the plan names itself off the scale (the
 * value a Remove falls back to, written as a class) is written where that
 * class sets the property. A value typed by hand is written where it is the
 * property's, and, as a class, where Tailwind makes the class.
 */

import { resolve } from "node:path";
import {
  isColorProperty,
  isManualStep,
  longhandOf,
  manualValueOf,
  planKeyOf,
  plannedText,
  planWritesCssValue,
  SCALE_OF,
  type TunePlan,
  type TunePlanned,
  type TuneScale,
  validManualValue,
} from "@cawco/core/stage-tune";
import { COMPONENT_FILE, STYLESHEET } from "@cawco/core/tune-files";
import { tuneWords as words } from "@cawco/core/words/tune";
import type { CssParse } from "./css-source";
import { declaredIn } from "./reading";
import { type Step, stepCss, stepsOf } from "./scale";
import {
  givesLonghand,
  isCustomProperty,
  isSubstituted,
  longhandsOf,
  movedBeside,
} from "./shorthand";
import { readsStep, type Tailwind, writtenBy } from "./tailwind";

/** Whether a written change may span lines in `file`: a stylesheet's rule under a band, a component's style block. */
const takesLines = (file: string): boolean =>
  STYLESHEET.test(file) || COMPONENT_FILE.test(file);
const SPACES = /\s+/u;
const IMPORTANT_TAIL = /\s*!\s*important\s*$/iu;

/** A step's text as its plan writes it, or why it can't be written. */
export type StepCheck =
  | { key: string; made: string }
  | { code: string; key: string | null; said: string };

/** Step `token` of `scale` as the project lists it now: the manifest's list, the theme's namespaces, or the family's custom properties; undefined off the scale. */
const onScale = (
  root: string,
  scale: TuneScale,
  token: string,
  tw: Tailwind | null
): Step | undefined =>
  stepsOf(root, scale, token, tw, [token]).find((one) => one.token === token);

/** The classes a step's text writes: its own, and a line style's a width needs beside it. */
const classesOf = (text: string): string[] =>
  text.split(SPACES).filter(Boolean);

/** Whether Tailwind makes every class a step's text writes. */
const allMade = (tw: Tailwind | null, text: string): boolean =>
  tw !== null && classesOf(text).every((one) => writtenBy(tw, one) !== null);

/** Whether a step's text writes `step` and nothing else: its CSS ({@link stepCss}), or classes Tailwind makes of which one reads its token. */
function writesStep(text: string, step: Step, tw: Tailwind | null): boolean {
  const { token } = step;
  if (text === stepCss(step)) {
    return true;
  }
  if (!tw) {
    return false;
  }
  const classes = classesOf(text);
  // A class reads the token as its design system says (tailwind.ts `readsStep`): by name, by an `@theme inline` value, an inlined shadow, a v3 theme key.
  return (
    classes.length > 0 &&
    allMade(tw, text) &&
    classes.some((one) => readsStep(tw, one, token))
  );
}

/** Whether the classes of `key` set every side of `plan`'s property, as the step a plan names itself must. */
const setsProperty = (
  plan: TunePlan,
  key: string,
  tw: Tailwind | null
): boolean => {
  const written = tw
    ? classesOf(key).flatMap((one) => writtenBy(tw, one) ?? [])
    : [];
  return (
    allMade(tw, key) &&
    plan.sides.every((side) =>
      written.some((one) =>
        givesLonghand(one.property, longhandOf(plan.property, side), plan.flow)
      )
    )
  );
};

/** Why a step off the scale can't be written as `key`; null where it can. */
function offScaleProblem(
  plan: TunePlan,
  step: string,
  key: string,
  tw: Tailwind | null
): { code: string; said: string } | null {
  if (!planWritesCssValue(plan) && Object.hasOwn(plan.keys, step)) {
    return setsProperty(plan, key, tw)
      ? null
      : { code: "no-class", said: words.noClass(key) };
  }
  const raw = manualValueOf(step);
  if (raw === null || validManualValue(plan.property, raw) === null) {
    return {
      code: "not-a-value",
      said: words.notAValue(raw ?? step, plan.property),
    };
  }
  return planWritesCssValue(plan) || allMade(tw, key)
    ? null
    : { code: "no-class", said: words.noClass(key) };
}

/** A value of the property's own kind, read in place of a step's `var()` when the write's declaration is read by its grammar: the step's token is on the property's scale, so it stands for one such value. */
const probeOf = (plan: TunePlan): string =>
  isColorProperty(plan.property) ? "#010203" : "1px";

/**
 * Why a write in or beside a declaration (`at`'s `declared`, one of the
 * places `plan` writes) can't be kept: every longhand of every declaration
 * it touches is read before and after, and one it wasn't offered for moves;
 * or the value it lands in can't be read part by part. Null where only what
 * it was offered moves, and for a write that lands in no declaration (a
 * class).
 */
function movesUnoffered(
  plan: TunePlan,
  at: TunePlanned,
  made: string,
  key: string,
  css: CssParse
): { code: string; said: string } | null {
  const inside = at.declared;
  if (!inside) {
    return null;
  }
  // A variable is what a write at it is for (`--card-pad`), whole; else the sides' longhands.
  const offered = isCustomProperty(inside.name)
    ? [inside.name]
    : plan.sides.map((side) => longhandOf(plan.property, side));
  const value = inside.text.replace(IMPORTANT_TAIL, "");
  const code = `${inside.name}: ${value.trim()}`;
  const from = at.start - inside.start;
  const to = at.end - inside.start;
  if (at.end > at.start) {
    // Into the declaration's value: its longhands read before and after.
    if (from < 0 || to > value.length) {
      return { code: "unread-value", said: words.unreadValue(code) };
    }
    // A step that is a `var()` alone is one value of its property's, whatever else a `var()` may be.
    const step = isSubstituted(key)
      ? made.replaceAll(key, probeOf(plan))
      : made;
    const after = `${value.slice(0, from)}${step}${value.slice(to)}`;
    const moved = movedBeside(inside.name, value, after, offered, plan.flow);
    if (moved === null) {
      return { code: "unread-value", said: words.unreadValue(code) };
    }
    return moved.length > 0
      ? { code: "moves", said: words.movesBeside(code, moved) }
      : null;
  }
  // Beside it, or a rule after it: each declaration written sets only what was offered.
  const names = (declaredIn(css, made) ?? []).map(({ name }) => name);
  if (names.length === 0) {
    return { code: "unread-value", said: words.unreadValue(made.trim()) };
  }
  const want = new Set(offered);
  const moved = [
    ...new Set(
      names.flatMap((name) =>
        longhandsOf(name, plan.flow).filter((one) => !want.has(one))
      )
    ),
  ];
  return moved.length > 0
    ? { code: "moves", said: words.movesBeside(made.trim(), moved) }
    : null;
}

/** Step `step` as `plan` writes it, or why it is no text of the plan's or its text doesn't give it. */
function stepMade(
  root: string,
  plan: TunePlan,
  step: string,
  tw: Tailwind | null
): StepCheck {
  const made = plannedText(plan, step);
  const key = planKeyOf(plan, step);
  if (made === null || key === null) {
    return isManualStep(step)
      ? {
          code: "not-a-value",
          key,
          said: words.notAValue(manualValueOf(step) ?? step, plan.property),
        }
      : { code: "off-step", key, said: words.offStep(step, plan.property) };
  }
  if (!made.includes(key)) {
    return {
      code: "unreadable",
      key,
      said: words.unreadable(plan.file, "its plan isn't the host's"),
    };
  }
  if (made.includes("\n") && !takesLines(resolve(root, plan.file))) {
    return { code: "one-line", key, said: words.oneLine(plan.file) };
  }
  if (isManualStep(step)) {
    const problem = offScaleProblem(plan, step, key, tw);
    return problem ? { ...problem, key } : { key, made };
  }
  const onStep = onScale(root, SCALE_OF[plan.property], step, tw);
  if (onStep === undefined) {
    return {
      code: "off-step",
      key,
      said: words.offStep(step, plan.property),
    };
  }
  return writesStep(key, onStep, tw)
    ? { key, made }
    : { code: "not-the-step", key, said: words.notTheStep(key, step) };
}

/**
 * Step `step` as `plan` writes it, or why it can't be written, each cause
 * named: the plan has no place for the step; the text spans lines in a file
 * that takes one-line changes only; the step is off the scale, or its text
 * doesn't give it; a value typed by hand isn't the property's, or names no
 * class Tailwind makes; written in a declaration, or beside it, it moves
 * more than the plan is for.
 */
export function stepCheck(
  host: { css: CssParse; root: string },
  plan: TunePlan,
  step: string,
  tw: Tailwind | null
): StepCheck {
  const said = stepMade(host.root, plan, step, tw);
  if ("code" in said) {
    return said;
  }
  for (const at of [plan, ...(plan.also ?? [])]) {
    const made = at.write.replaceAll("{step}", said.key);
    const moves = movesUnoffered(plan, at, made, said.key, host.css);
    if (moves) {
      return { ...moves, key: said.key };
    }
  }
  return said;
}
