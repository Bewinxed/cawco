/**
 * The limits as the meters name them, read once for both: the sidebar's
 * (Runway) and the phone home's strip (UsageMeter). Claude's accounts each
 * by one name, the plans beside them, and what stands where there is
 * nothing to draw: still on its way, the one thing to do about it, or why a
 * provider is missing.
 */
import { LogoClaude as ClaudeIcon, LogoAntigravity } from "@cawco/icons/marks";
import type { Component } from "svelte";
import OpenCodeLogo from "../OpenCodeLogo.svelte";
import { usageStore } from "../stores/usage.svelte";
import { claudeGap } from "../usage";
import { usage } from "./forecast.svelte";
import { type RingAccount, shownNames } from "./rings";

const claude = $derived(usage.claude);
const openCode = $derived(usage.openCode);
const antigravity = $derived(usage.antigravity);

/**
 * The plans beside Claude's accounts, by provider, each a cell of the Go
 * plan's recipe led by its provider's mark: opencode Go's plan, then each
 * Antigravity model group, named by its scope. `said`: its name read out.
 */
interface PlanCell {
  mark: Component<{ class?: string }>;
  name: string;
  ring: RingAccount;
  said: string;
}
const planGroups = $derived<{ id: string; plans: PlanCell[] }[]>([
  ...(openCode
    ? [
        {
          id: "opencode",
          plans: [
            {
              ring: openCode,
              name: "opencode Go",
              said: "opencode Go",
              mark: OpenCodeLogo,
            },
          ],
        },
      ]
    : []),
  ...(antigravity.length > 0
    ? [
        {
          id: "antigravity",
          plans: antigravity.map((ring) => ({
            ring,
            name: ring.name,
            said: `${ring.name} on Antigravity`,
            mark: LogoAntigravity,
          })),
        },
      ]
    : []),
]);
const plans = $derived(planGroups.flatMap((group) => group.plans));
const shown = $derived(Boolean(claude || plans.length > 0));

/** Every account by the one name the strip and the popover show it by. */
const names = $derived(shownNames(claude?.accounts ?? [], openCode));
const nameOf = (ring: RingAccount): string => {
  const name = names.get(ring.id);
  return name ? `${name.local}${name.domain}` : ring.name;
};

/** Why there is nothing to draw: a normal state, never a fake 0%. */
const limitsRead = $derived(usageStore.usageLimitsRead && usage.read);
const empty = $derived(
  limitsRead ? "Sign in to see limits" : "Reading limits…"
);

/**
 * No limit can be shown once everything is read: the strip says so in one
 * line (`short`), and its popover says why and the one action that fixes
 * it, in the Usage page's words (usage.ts `claudeGap`).
 */
const gap = $derived(
  !shown && usageStore.usageLimitsRead && usage.read
    ? claudeGap(usageStore.claudeLimits)
    : null
);

/** The hub's word for a key or login the provider turned away. */
const KEY_REFUSED = /^HTTP 40[13]\b/u;

/**
 * What the list says of a provider with nothing to draw: no machine is
 * signed in to it, or every read failed before any succeeded. Nothing
 * before the first read (an absence not known yet is not claimed).
 * `failed`: it is signed in and its reading failed, rather than a provider
 * nobody here uses, or one nothing has run on yet.
 */
function noteOf(
  name: string,
  has: boolean,
  readings: { error?: string | null }[]
): { failed: boolean; text: string } | null {
  if (!usageStore.usageLimitsRead || has) {
    return null;
  }
  const error =
    readings.length === 0
      ? "not signed in"
      : readings.find((reading) => reading.error)?.error;
  if (!error) {
    return null;
  }
  if (error === "not signed in") {
    return {
      failed: false,
      text: `Sign in to ${name} on a machine to see its limits.`,
    };
  }
  if (error === "no reading yet") {
    return {
      failed: false,
      text: `${name}'s limits appear once a session runs.`,
    };
  }
  return {
    failed: true,
    text: KEY_REFUSED.test(error)
      ? `${name} turned the key away. Sign in again on a machine.`
      : `${name}'s limits could not be read: ${error}`,
  };
}
const notes = $derived(
  [
    {
      id: "Claude",
      mark: ClaudeIcon,
      note: noteOf(
        "Claude",
        Boolean(claude),
        Object.values(usageStore.claudeLimits)
      ),
    },
    {
      id: "opencode",
      mark: OpenCodeLogo,
      note: noteOf(
        "opencode Go",
        Boolean(openCode),
        Object.values(usageStore.openCodeGoLimits)
      ),
    },
    {
      id: "antigravity",
      mark: LogoAntigravity,
      note: noteOf(
        "Antigravity",
        antigravity.length > 0,
        Object.values(usageStore.agyLimits)
      ),
    },
  ].flatMap(({ id, mark, note }) =>
    note && !(gap && id === "Claude") ? [{ id, mark, ...note }] : []
  )
);

export const limits = {
  /** The line that stands where there is nothing to draw. */
  get empty() {
    return gap?.short ?? empty;
  },
  /** Why Claude has none, and whether a sign-in fixes it; null while any account or plan is drawn, or the first read is out. */
  get gap() {
    return gap;
  },
  nameOf,
  get names() {
    return names;
  },
  /** The providers with nothing to draw, each with why. */
  get notes() {
    return notes;
  },
  /** The plans by provider, each provider's together. */
  get planGroups() {
    return planGroups;
  },
  get plans() {
    return plans;
  },
  /** Every reading the limits are drawn from has landed once. */
  get read() {
    return limitsRead;
  },
  /** Any account or plan has limits to draw. */
  get shown() {
    return shown;
  },
};
