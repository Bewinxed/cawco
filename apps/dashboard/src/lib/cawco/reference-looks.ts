/**
 * How each reference kind looks, one entry per kind and nowhere else: the
 * one place the chosen design of each kind's chip is applied (the artifact panel's surface brief, A
 * pin's, a card's and an artifact's chip). Nothing of a chip's behaviour
 * (what it names, its peek, its press) reads anything here, and nothing of
 * its look is written anywhere but here.
 *
 * Until that design is chosen, every kind below is today's shared inline
 * chip (ui/chip `inline`): its label, and its state after the label in the
 * muted ink; a task, a commit and a file wear their finder row's mark
 * before it, as their chip in the composer does. The owner asked for a design that tells
 * the kinds apart; it replaces these entries.
 */
import type {
  ReferenceMark,
  SessionMarkState,
} from "@cawco/core/reference-faces";
import type { Component } from "svelte";
import {
  IconAsk,
  IconBolt,
  IconCalendar,
  IconFileCode,
  IconLandCommit,
  IconPen,
  IconRefresh,
  IconTaskList,
  IconTerminal,
} from "#lib/icons.js";
import { ARTIFACT_GLYPH } from "./artifact-glyph";
import type { ThingKind } from "./reference-things.svelte";
import { reviewCalls } from "./review-calls.svelte";

/** A kind's look on the shared inline chip. */
export interface ReferenceLook {
  /** Its mark before its label ({@link markLook}); null: no mark. */
  mark: ReferenceMark | null;
  /** The classes its state words take after its label. */
  state: string;
}

/** Today's shared look: the inline chip as it is, no mark, the state in the muted ink. */
const SHARED: ReferenceLook = { mark: null, state: "text-tx-2" };

/** The shared look with the mark its kind's finder row wears (find/find-rows.ts). */
const marked = (mark: ReferenceMark): ReferenceLook => ({
  ...SHARED,
  mark,
});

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
 * glyph (a card's), the change glyph, a task's, a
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
        glyph: reviewCalls.changeGlyph === "edit" ? IconPen : IconRefresh,
      };
    case "task":
      return { glyph: IconTaskList };
    case "commit":
      return {
        glyph:
          reviewCalls.commitGlyph === "commit" ? IconLandCommit : IconTerminal,
      };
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
