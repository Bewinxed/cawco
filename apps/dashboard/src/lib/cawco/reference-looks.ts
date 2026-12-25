/**
 * How each reference kind looks, one entry per kind and nowhere else: the
 * one place the chosen design of each kind's chip is applied (the artifact panel's surface brief, A
 * pin's, a card's and an artifact's chip). Nothing of a chip's behaviour
 * (what it names, its peek, its press) reads anything here, and nothing of
 * its look is written anywhere but here.
 *
 * Until that design is chosen, every kind below is today's shared inline
 * chip (ui/chip `inline`): its label, and how it stands after it; a task, a commit and a file wear their finder row's mark
 * before it, as their chip in the composer does. The owner asked for a design that tells
 * the kinds apart; it replaces these entries.
 */
import type { ChangedHow, ChangedThing } from "@cawco/core/changed-things";
import type {
  ReferenceMark,
  SessionMarkState,
} from "@cawco/core/reference-faces";
import type { Component } from "svelte";
import {
  IconAdd,
  IconAsk,
  IconBlocks,
  IconBolt,
  IconCalendar,
  IconFileCode,
  IconImage,
  IconParagraph,
  IconSentence,
  IconShapes,
  IconTaskList,
  IconTerminal,
  IconToolEdit,
  IconTrash,
  IconTypeSize,
} from "#lib/icons.js";
import { ARTIFACT_GLYPH } from "./artifact-glyph";
import type { ThingKind } from "./reference-things.svelte";

/** A kind's look on the shared inline chip. */
export interface ReferenceLook {
  /** Its mark before its label ({@link markLook}); null: no mark. */
  mark: ReferenceMark | null;
}

/** Today's shared look: the inline chip as it is, no mark. */
const SHARED: ReferenceLook = { mark: null };

/** The shared look with the mark its kind's finder row wears (find/find-rows.ts). */
const marked = (mark: ReferenceMark): ReferenceLook => ({ mark });

export const REFERENCE_LOOKS: Record<ThingKind, ReferenceLook> = {
  task: marked({ of: "task" }),
  todo: SHARED,
  plan: SHARED,
  step: SHARED,
  routine: SHARED,
  project: SHARED,
  machine: SHARED,
  workspace: SHARED,
  commit: marked({ of: "commit" }),
  file: marked({ of: "file" }),
};

/** Each kind of thing an update changes, as its chip's mark; the whole artifact wears its kind's ({@link ARTIFACT_GLYPH}). */
const THING_GLYPH: Record<Exclude<ChangedThing, "whole">, Component> = {
  component: IconBlocks,
  heading: IconTypeSize,
  sentence: IconSentence,
  paragraph: IconParagraph,
  picture: IconImage,
  card: IconAsk,
  shape: IconShapes,
};

/** What an update did to a thing, as its chip's status: a plus, a pen, a bin, the first and the last in a diff's own inks. */
export const HOW_GLYPH: Record<
  ChangedHow,
  { class: string; glyph: Component<{ class?: string }> }
> = {
  new: { class: "text-success", glyph: IconAdd },
  updated: { class: "text-tx-2", glyph: IconToolEdit },
  gone: { class: "text-danger", glyph: IconTrash },
};

/** A mark drawn as a glyph. */
export interface GlyphLook {
  agent?: undefined;
  glyph: Component<{ class?: string }>;
}

/** A mark as ReferenceFace draws it: a glyph, or a session's harness's live mark. */
export type MarkLook =
  | GlyphLook
  | {
      /** Its harness (null: the neutral mark) and what its mark plays. */
      agent: { agent: string | null; state: SessionMarkState };
      glyph?: undefined;
    };

/**
 * Each mark a reference's chip wears before its words (core
 * reference-faces.ts `ReferenceMark`): a session's harness's live mark, an
 * artifact's kind's glyph (an artifact's chip, a pin's), a decision page's
 * glyph (a card's), a changed thing's kind's, a task's, a
 * commit's, a file's and a routine's finder row mark, and an event's. The dashboard's chips
 * and a page of another origin draw each by this one map.
 */
export function markLook(
  mark: Exclude<ReferenceMark, { of: "session" }>
): GlyphLook;
export function markLook(mark: ReferenceMark): MarkLook;
export function markLook(mark: ReferenceMark): MarkLook {
  switch (mark.of) {
    case "session":
      return { agent: { agent: mark.agent, state: mark.state } };
    case "artifact":
      return { glyph: ARTIFACT_GLYPH[mark.kind] };
    case "decision":
      // A card is a question put to the person: the question mark (the owner's pin on a decision's chip).
      return { glyph: IconAsk };
    case "change":
      return {
        glyph:
          mark.thing === null || mark.thing === "whole"
            ? ARTIFACT_GLYPH[mark.kind]
            : THING_GLYPH[mark.thing],
      };
    case "task":
      return { glyph: IconTaskList };
    case "commit":
      return { glyph: IconTerminal };
    case "file":
      return { glyph: IconFileCode };
    case "routine":
      return { glyph: IconCalendar };
    case "event":
      return { glyph: IconBolt };
    default:
      return mark satisfies never;
  }
}
