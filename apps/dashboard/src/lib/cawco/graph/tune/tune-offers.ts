/**
 * How the Controls face and the marks draw a value whose edit goes to the
 * agent rather than written by Tune (the rework's `agent` offer, plan v3
 * sections 2 and 3.7), while its look is being picked: three looks of one
 * offer, and the agent's run after the press. The face draws today's
 * refusal where no offers are given.
 */
import { tuneFaceWords } from "@cawco/core/words/tune";
import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
import type { FieldKey } from "./tune-session.svelte";

/**
 * How an agent offer differs from a write. `mark`: the agent's ghost on
 * the control, one Keep for both. `named`: a line under the control says
 * who makes the change, one Keep for both. `own`: no mark at rest; a
 * change waits under its own Ask the agent beside Keep.
 */
export type TuneOfferLook = "mark" | "named" | "own";

/** The agent's run on one value, from the press until the page reads the element. */
export type TuneAgentRun =
  | { kind: "sent" }
  | { kind: "working" }
  | { kind: "checked"; to: string }
  | { kind: "missed"; now: string; to: string };

/** What the face reads of the agent offers on the chosen element. */
export interface TuneOffers {
  /** Changes waiting for the agent, on every element. */
  asking: number;
  look: TuneOfferLook;
  /** Whether the field's value goes to the agent at the element's scope. */
  offerOf: (key: FieldKey) => "write" | "agent";
  /** Hand the same change to the agent again, after its edit missed. */
  onagain: (key: FieldKey) => void;
  /** Hand every change waiting for the agent over (the `own` look's press). */
  onsend: () => void;
  /** The agent's run on the field; null before any press. */
  runOf: (key: FieldKey) => TuneAgentRun | null;
}

/** The run as the face says it; before any run, who makes the change. */
export const agentSaid = (run: TuneAgentRun | null): string => {
  const words = tuneFaceWords.agent;
  if (!run) {
    return words.makes;
  }
  if (run.kind === "sent") {
    return words.sent;
  }
  if (run.kind === "working") {
    return words.working;
  }
  return run.kind === "checked"
    ? words.checked(run.to)
    : words.missed(run.now, run.to);
};

/** The live mark each step of a run plays (LiveDot). */
export const AGENT_GLYPH = {
  sent: "sending",
  working: "working",
  checked: "done",
  missed: "failed",
} as const satisfies Record<TuneAgentRun["kind"], GlyphStatus>;
