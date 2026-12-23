/**
 * What the fleet says of a session kept on its own plan (core `isOnePlan`):
 * a ChatGPT plan, or Antigravity on a Google sign-in. CawCo puts it on no
 * other plan of its provider: a new session goes on the pinned plan alone,
 * and one its plan's removal or sign-out left on no account goes back on
 * that plan alone. Said by the hub. ChatGPT's offer to continue on the
 * person's OpenAI API key is `chatgptPlanWords`.
 */

/** What names a provider's one plan, and the terms that keep a session on it. */
interface PlanNames {
  /** The plan, as a line names it ("ChatGPT plan"). */
  readonly plan: string;
  /** The provider, as a routing and its sessions are named ("ChatGPT"). */
  readonly product: string;
  /** Why CawCo leaves a session on its plan, said once wherever the rule shows. */
  readonly terms: string;
}

/** Each one-plan provider's names (core `routesOnePlan`), by its id. */
const PLANS: Readonly<Record<string, PlanNames>> = {
  "openai-codex": {
    plan: "ChatGPT plan",
    product: "ChatGPT",
    terms: "OpenAI’s terms keep sessions on one plan",
  },
  antigravity: {
    plan: "Google plan",
    product: "Antigravity",
    terms: "Google’s terms keep sessions on one plan",
  },
};

/** A provider with no one plan of its own: none reaches these words (core `routesOnePlan`). */
const ANY_PLAN: PlanNames = {
  plan: "plan",
  product: "This provider",
  terms: "Its terms keep sessions on one plan",
};

/** The words of `provider`'s one plan. */
export const onePlanWords = (provider: string) => {
  const { plan, product, terms } = PLANS[provider] ?? ANY_PLAN;
  return {
    /** Why a session stays on its plan, a clause of its own. */
    terms,
    /** Another plan of its provider, as a held session's line lists it (core `HeldReason` `plan`), and a refused start's reason. */
    otherPlan: (name: string) => `${name} is another ${plan}. ${terms}.`,

    // ── Left on no account by its plan's removal or sign-out (hub `strandedStall`) ─
    /** Its plan was removed: it goes on no other. */
    removed: (from: string) => `Stopped: ${from} was removed`,
    /** Its plan was signed out on `machine` (`forWhat`: " for Codex" when Codex alone was): it goes back on that plan once it is signed in there again. */
    signedOut: (from: string, machine: string, forWhat = "") =>
      `Stopped: ${from} was signed out${forWhat} on ${machine}`,
    /** Why its launch is refused meanwhile (hub launch-accounts.ts `backOnPlan`), `machine` null when its plan was removed (`forWhat`: " for Codex" of a Codex session, else ""). */
    leftRefusal: (from: string, machine: string | null, forWhat = "") =>
      machine === null
        ? `${from} was removed. ${terms}.`
        : `${from} was signed out${forWhat} on ${machine}. ${terms}.`,
    /** Why it launches on its plan again, for the hub's log. */
    backOnPlan: (from: string) => `it resumes on ${from}, its ${plan}`,

    // ── New sessions (hub placement.ts `refusalOf`) ────────────────────────────
    /** A new session its project or task doesn't allow on its pinned plan. */
    pinNotAllowed: (pin: string) =>
      `This project or task doesn’t allow ${pin}, the pinned ${plan}.`,
    /** A new session where its pinned plan isn't signed in (`forWhat`: " for Codex" of a Codex session, else ""). */
    pinNotHere: (pin: string, machine: string, forWhat = "") =>
      `${pin}, the pinned ${plan}, isn’t signed in${forWhat} on ${machine}.`,
    /** A new session no account but plans other than its pinned one could take (`plans`: their names). */
    onlyOtherPlans: (plans: readonly string[]) =>
      `No pinned ${plan} is available. ${plans.join(", ")} ${plans.length === 1 ? "isn’t" : "aren’t"} pinned.`,

    // ── Configure › Accounts ─────────────────────────────────────────────────
    /** A routing save that asks for any strategy but Pinned. */
    pinnedOnly: `${product} allows Pinned only. ${terms}.`,
  } as const;
};
