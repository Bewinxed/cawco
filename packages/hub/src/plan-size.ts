import {
  type Account,
  type AccountReading,
  CLAUDE_PROVIDER,
} from "@cawco/core/accounts";

/**
 * How large an account's plan is beside a Pro plan's, by its window's group:
 * what stands in for the tokens one percent of the window takes
 * (forecast.ts `perPercent`) where no turn has measured it. A measured
 * figure always goes before this.
 */

/** A plan's size in one Pro plan's. */
interface PlanSize {
  session: number;
  weekly: number;
}

const ONE: PlanSize = { session: 1, weekly: 1 };

/**
 * Claude's plans, as their published limits have them (claude.com/pricing,
 * "Models and usage", read 2026-12-17: every 5 hours "1x | 5x | No 5-hour
 * limit", every week "1x | 5x | 10x" for Pro, Max and Ultra), by the
 * `subscriptionType` Claude Code reports. A Team seat is a Standard one, 1.25x
 * Pro's 5 hours (support.claude.com/en/articles/9266767): Claude Code says
 * nothing of a Premium seat's 6.25x, and no page gives either's week, taken
 * here as its 5 hours. An Enterprise seat's size is published nowhere.
 */
const CLAUDE_PLANS: Readonly<Record<string, PlanSize>> = {
  pro: ONE,
  max: { session: 5, weekly: 5 },
  team: { session: 1.25, weekly: 1.25 },
};

/** Ultra, which Claude Code also reports as `max`. */
const ULTRA: PlanSize = { session: 5, weekly: 10 };

/**
 * The size of `account`'s plan for a window of `group`. An Ultra account is
 * told from a Max one by having no 5-hour window, as a verified one has
 * none; one not verified yet reads as Max, half its week. Any plan with no
 * published size, or of another provider, counts as one Pro plan, so
 * accounts of one such provider count the same.
 */
export const planSize = (
  account: Pick<Account, "provider">,
  reading: Pick<AccountReading, "subscription" | "windowKinds"> | undefined,
  group: string
): number => {
  if (account.provider !== CLAUDE_PROVIDER) {
    return 1;
  }
  const plan = reading?.subscription?.toLowerCase() ?? "";
  const kinds = reading?.windowKinds ?? null;
  const size =
    plan === "max" && kinds !== null && !kinds.includes("session")
      ? ULTRA
      : (CLAUDE_PLANS[plan] ?? ONE);
  return group === "session" ? size.session : size.weekly;
};
