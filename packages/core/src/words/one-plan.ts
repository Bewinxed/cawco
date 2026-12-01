/**
 * What the fleet says of a session kept on its own plan (core `isOnePlan`):
 * a ChatGPT plan, or Antigravity on a Google sign-in. CawCo puts it on no
 * other plan of its provider: a new session goes on the pinned plan alone,
 * and one its plan's removal or sign-out left on no account goes back on
 * that plan alone. Said by the hub. ChatGPT's offer to continue on the
 * person's OpenAI API key is `chatgptPlanWords`.
 */

import { configurePage } from "./configure";

/** What names a provider's one plan, and the terms that keep a session on it. */
interface PlanNames {
  /** The plan, as a line names it ("ChatGPT plan"). */
  readonly plan: string;
  /** The provider, as a routing and its sessions are named ("ChatGPT"). */
  readonly product: string;
  /** Why CawCo leaves a session on its plan, said once wherever the rule shows. */
  readonly terms: string;
  /** The way on for a session left on no account, after "or". */
  readonly wayOn: string;
}

/** Each one-plan provider's names (core `routesOnePlan`), by its id. */
const PLANS: Readonly<Record<string, PlanNames>> = {
  "openai-codex": {
    plan: "ChatGPT plan",
    product: "ChatGPT",
    terms: "OpenAI’s terms keep a ChatGPT session on its own plan",
    wayOn: "continue it on your API key or on another agent or model",
  },
  antigravity: {
    plan: "Google plan",
    product: "Antigravity",
    terms: "Google’s terms keep an Antigravity session on its own Google plan",
    wayOn: "continue it on another agent or model",
  },
};

/** A provider with no one plan of its own: none reaches these words (core `routesOnePlan`). */
const ANY_PLAN: PlanNames = {
  plan: "plan",
  product: "its provider’s",
  terms: "its plan’s terms keep a session on its own plan",
  wayOn: "continue it on another agent or model",
};

const sentence = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** The words of `provider`'s one plan. */
export const onePlanWords = (provider: string) => {
  const { plan, product, terms, wayOn } = PLANS[provider] ?? ANY_PLAN;
  return {
    /** Another plan of its provider, as a held session's line lists it (core `HeldReason` `plan`), and a refused start's reason. */
    otherPlan: (name: string) => `${name} is another ${plan}: ${terms}`,

    // ── Left on no account by its plan's removal or sign-out (hub `strandedStall`) ─
    /** Its plan was removed: it goes on no other. */
    removed: (from: string) => `Stopped: ${from} was removed`,
    /** Its plan was signed out on `machine` (`forWhat`: " for Codex" when Codex alone was): it goes back on it once signed in there again. */
    signedOut: (from: string, machine: string, forWhat = "") =>
      `Stopped: ${from} was signed out${forWhat} on ${machine}; continues once ${from} is signed in${forWhat} there again`,
    /** Why its launch is refused meanwhile (hub launch-accounts.ts `backOnPlan`), `machine` null when its plan was removed (`forWhat`: " for Codex" of a Codex session, else ""). */
    leftRefusal: (from: string, machine: string | null, forWhat = "") =>
      machine === null
        ? `${from} was removed, and ${terms}, so nothing started. ${sentence(wayOn)}.`
        : `${from} was signed out${forWhat} on ${machine}, and ${terms}, so nothing started. Sign ${from} in${forWhat} on ${machine} in ${configurePage("accounts")}, or ${wayOn}.`,
    /** Why it launches on its plan again, for the hub's log. */
    backOnPlan: (from: string) =>
      `it goes back on ${from}, the ${plan} it was left by`,

    // ── New sessions (hub placement.ts `refusalOf`) ────────────────────────────
    /** A new session its project or task doesn't allow on its pinned plan. */
    pinNotAllowed: (pin: string) =>
      `${pin} is the pinned ${plan}, and this project or task doesn’t allow it, so nothing started. Pick an account for the session that it allows.`,
    /** A new session where its pinned plan isn't signed in (`forWhat`: " for Codex" of a Codex session, else ""). */
    pinNotHere: (pin: string, machine: string, forWhat = "") =>
      `${pin} isn’t signed in${forWhat} on ${machine}, and new ${product} sessions run on the pinned plan alone, so nothing started. Sign ${pin} in${forWhat} on ${machine} in ${configurePage("accounts")}, or pick an account for the session.`,
    /** A new session no account but plans other than its pinned one could take (`plans`: their names). */
    onlyOtherPlans: (plans: readonly string[]) =>
      `${plans.join(", ")} ${plans.length === 1 ? `is another ${plan}` : `are other ${plan}s`}, and new ${product} sessions run on the pinned ${plan} alone, so nothing started. Pin one in ${configurePage("accounts")}, or pick an account for the session.`,

    // ── Configure › Accounts ─────────────────────────────────────────────────
    /** A routing save that asks for any strategy but Pinned. */
    pinnedOnly: `${product} routes Pinned only: ${terms}, so CawCo spreads no sessions across plans. Choose Pinned.`,
  } as const;
};
