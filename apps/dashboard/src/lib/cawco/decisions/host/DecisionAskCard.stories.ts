/**
 * A decision page's card as one ask card (Component Story Format 3, live
 * components; tsk-676): what waits on the pick and what changed since he
 * left, the question, the recommendation with its doubt, then the options,
 * each an action with what happens next, the one that can't be undone
 * marked. The card and its options are the product's; the page's overlay
 * is page-card-live.svelte's stand-in.
 */
import {
  type DecisionCard,
  decisionOption,
  nextOfOption,
} from "@cawco/core/decisions";
import PageCardLive from "./page-card-live.svelte";

/** 41 invoices stuck half-sent: hold them, or resend them, which can't be undone. */
const STUCK: DecisionCard = {
  id: "stuck-invoices",
  question:
    "41 invoices from last night's batch stopped half-sent: what should happen to them?",
  why: "Resending is safe only if the provider drops a second charge for the same invoice, which I couldn't confirm.",
  doubt:
    "Stripe's idempotency keys may cover it; if their logs show the keys were sent, resending is safe.",
  since:
    "You asked for no double charges. Since then the batch stopped at 41 invoices: each has a payment intent and no receipt.",
  waits: {
    stopped: "The move to the new queue is stopped.",
    goesOn: "Tonight's batch for the other 2,317 customers runs as planned.",
  },
  kind: "behaviour",
  mockup: null,
  multiple: false,
  section: null,
  after: [],
  options: [
    {
      id: "hold",
      keycap: 1,
      label: "Hold them",
      next: "The 41 stay unsent while everything else moves now; you check each by hand against Stripe.",
      recommended: true,
    },
    {
      id: "resend",
      keycap: 2,
      label: "Resend them",
      next: "All 41 go out today and the move finishes; a customer may be charged twice.",
      irreversible: true,
      recommended: false,
    },
  ].map(decisionOption),
};

/**
 * A card from a page written before 2026-12-07, as its program read: each
 * option's line, cost and builds. What it gets and what it costs read as
 * one sentence of what happens next (core `nextOfOption`, the reader every
 * surface uses); its builds is not read.
 */
const OLD_PAGE = [
  {
    id: "seat",
    label: "Per seat",
    line: "Each person on the team pays.",
    cost: "A solo builder with five machines pays once.",
    builds: "Nothing: today's billing.",
    recommended: false,
  },
  {
    id: "machine",
    label: "Per machine",
    line: "Each machine that joins the fleet pays.",
    cost: "A team on one machine pays once.",
    builds: "A machine count in billing and a new price page.",
    recommended: true,
  },
];
const OLD: DecisionCard = {
  id: "shape",
  question: "What does a customer pay for?",
  why: "A machine is what the fleet costs to run.",
  kind: "scope",
  mockup: null,
  multiple: false,
  section: null,
  after: [],
  options: OLD_PAGE.map((option, at) =>
    decisionOption({
      id: option.id,
      keycap: at + 1,
      label: option.label,
      next: nextOfOption(option),
      recommended: option.recommended,
    })
  ),
};

export default {
  title: "Asks/A decision card",
  component: PageCardLive,
  args: { card: STUCK, again: 0 },
  parameters: { viewport: "desk" },
};

/** What waits and what changed, the question, the advice and its doubt, then the options: Resend can't be undone. */
export const CantBeUndone = {};

/** A card stored before the change: its cost read into what happens next, its builds not drawn. */
export const OldStoredCard = { args: { card: OLD } };
