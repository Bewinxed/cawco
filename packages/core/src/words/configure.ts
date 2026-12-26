/**
 * Configure's one definition and its words, for the dashboard and the native
 * app alike: the rail's groups and sections (each section's label, its one
 * purpose line, whether the rail counts its rows, the rule its badge follows,
 * its Solar glyph and its hue token), and the words the Configure frame says
 * around any section (its commit row, its ⋯ menus, a row that is gone).
 *
 * The dashboard imports this module; `bun run words` writes it into the
 * app as `Words.Configure` (CawCoCore/Words.generated.swift), and
 * `words:check` fails the typecheck chain when that file is stale. So a word
 * is changed here or nowhere. A word that takes values is an arrow function
 * whose body is one expression in the subset the generator translates
 * (scripts/words-swift.ts): template literals, `?:`, comparisons, `??`,
 * `.length`, `.join(…)` and the helpers in ./helpers.
 */
import { fleetClaudeLabel } from "../claude-dirs";
import { commonWords } from "./common";

/** The rail's groups, in its order. */
export const CONFIG_GROUPS = [
  "Automation",
  "Agents",
  "Tools",
  "Memory",
  "Hub",
] as const;

type ConfigGroup = (typeof CONFIG_GROUPS)[number];

export type ConfigSlug =
  | "helpers"
  | "rules"
  | "hooks"
  | "delegate-types"
  | "decides"
  | "subagents"
  | "cli-tools"
  | "mcp"
  | "connections"
  | "skills"
  | "memory"
  | "accounts"
  | "models"
  | "spend"
  | "triggers"
  | "phone"
  | "devices"
  | "previews"
  | "browsers"
  | "updates"
  | "feedback";

/**
 * What stands beside a section's name besides its count:
 * - `fleet-faults`: the fleet faults whose scope the section owns, on a
 *   machine or at the hub;
 * - `account-faults`: accounts a machine signed in as somebody else, or
 *   signed in nowhere, once their setup is done;
 * - `updates-waiting`: machines whose update waits on the operator.
 */
type ConfigBadgeRule = "fleet-faults" | "account-faults" | "updates-waiting";

/** One entry of the Configure rail: where it lives and what it is for. */
export interface ConfigSectionDefinition {
  /** The rule the badge beside its name follows. */
  badge: ConfigBadgeRule;
  /** It lists rows the rail counts beside its name; a setting has no count. */
  counted: boolean;
  group: ConfigGroup;
  /** Its hue, as a token: `mark-6` (`--color-label-cyan`, `Palette.named`). */
  hue: string;
  /** Its glyph, as Solar names it (`~icons/solar/<icon>`, the app's `Glyph` raw value). */
  icon: string;
  label: string;
  /**
   * The one line under the section's title; null where the section's own
   * rows say what it is (Accounts: its provider groups), so none is drawn.
   */
  purpose: string | null;
  slug: ConfigSlug;
}

/** Every section, in the rail's order. */
export const CONFIG_SECTIONS: readonly ConfigSectionDefinition[] = [
  {
    slug: "rules",
    group: "Automation",
    label: "Rules",
    purpose: "What CawCo answers when a session says something",
    counted: true,
    badge: "fleet-faults",
    icon: "shield-check-bold-duotone",
    hue: "mark-2",
  },
  {
    slug: "hooks",
    group: "Automation",
    label: "Hooks",
    purpose: "Scripts each machine runs at a session's lifecycle events",
    counted: true,
    badge: "fleet-faults",
    icon: "routing-2-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "delegate-types",
    group: "Agents",
    label: "Delegate types",
    purpose: "Presets a session's delegate call picks from",
    counted: true,
    badge: "fleet-faults",
    icon: "users-group-rounded-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "decides",
    group: "Agents",
    label: "Decision rules",
    purpose: "Who settles each kind of choice an agent can't make alone",
    counted: false,
    badge: "fleet-faults",
    icon: "scale-bold-duotone",
    hue: "mark-2",
  },
  {
    slug: "helpers",
    group: "Agents",
    label: "Helpers & step lists",
    purpose: "Who a session gives work to, and where it keeps its steps",
    counted: false,
    badge: "fleet-faults",
    icon: "tuning-2-bold-duotone",
    hue: "mark-1",
  },
  {
    slug: "subagents",
    group: "Agents",
    label: "Subagents",
    purpose: `Agent files written to ${fleetClaudeLabel("agents")} on every machine`,
    counted: true,
    badge: "fleet-faults",
    icon: "branching-paths-down-bold-duotone",
    hue: "mark-1",
  },
  {
    slug: "cli-tools",
    group: "Tools",
    label: "Command-line tools",
    purpose: "CLIs each machine must have",
    counted: true,
    badge: "fleet-faults",
    icon: "code-square-bold-duotone",
    hue: "mark-2",
  },
  {
    slug: "mcp",
    group: "Tools",
    label: "MCP servers",
    purpose: "Servers written to every machine",
    counted: true,
    badge: "fleet-faults",
    icon: "plug-circle-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "connections",
    group: "Tools",
    label: "Connections",
    purpose: "Outside services the hub signs in to, one row per account",
    counted: false,
    badge: "fleet-faults",
    icon: "link-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "skills",
    group: "Tools",
    label: "Skills & plugins",
    purpose: "Skills, plugins and marketplaces",
    counted: true,
    badge: "fleet-faults",
    icon: "bolt-bold-duotone",
    hue: "mark-1",
  },
  {
    slug: "memory",
    group: "Memory",
    label: "Memory files",
    purpose: "CLAUDE.md and the model documents",
    counted: true,
    badge: "fleet-faults",
    icon: "book-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "accounts",
    group: "Hub",
    label: "Accounts",
    purpose: null,
    counted: true,
    badge: "account-faults",
    icon: "users-group-rounded-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "models",
    group: "Hub",
    label: "Models CawCo uses",
    purpose:
      "Jev's route (OpenRouter or a TypeSafe key), fleet watch, and the default image provider",
    counted: false,
    badge: "fleet-faults",
    icon: "cpu-bold-duotone",
    hue: "mark-1",
  },
  {
    slug: "spend",
    group: "Hub",
    label: "Spend",
    purpose: "Project budgets",
    counted: false,
    badge: "fleet-faults",
    icon: "dollar-bold-duotone",
    hue: "mark-1",
  },
  {
    slug: "triggers",
    group: "Hub",
    label: "Caw's triggers",
    purpose: "Projects use these unless they set their own in Caw settings",
    counted: false,
    badge: "fleet-faults",
    icon: "inbox-in-bold-duotone",
    hue: "mark-3",
  },
  {
    slug: "phone",
    group: "Hub",
    label: "Phone",
    purpose: "Pushes to the CawCo app when something needs you",
    counted: false,
    badge: "fleet-faults",
    icon: "smartphone-bold-duotone",
    hue: "mark-2",
  },
  {
    slug: "devices",
    group: "Hub",
    label: "Devices",
    purpose:
      "Which browsers, apps and machines may run your fleet, and what Find shows on them",
    counted: false,
    badge: "fleet-faults",
    icon: "lock-keyhole-minimalistic-bold-duotone",
    hue: "mark-1",
  },
  {
    slug: "previews",
    group: "Hub",
    label: "Previews",
    purpose:
      "How a session's previews are reached, each on an origin of its own",
    counted: false,
    badge: "fleet-faults",
    icon: "square-top-down-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "browsers",
    group: "Hub",
    label: "Browsers",
    purpose:
      "Who can use your browser sign-ins, and the stream relay a take-over reaches you through",
    counted: false,
    badge: "fleet-faults",
    icon: "global-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "updates",
    group: "Hub",
    label: "Updates",
    purpose: "The builds your machines run, and when they install them",
    counted: false,
    badge: "updates-waiting",
    icon: "download-bold-duotone",
    hue: "mark-4",
  },
  {
    slug: "feedback",
    group: "Hub",
    label: "Feedback to CawCo",
    purpose: "Whether agents report trouble with CawCo's tools",
    counted: false,
    badge: "fleet-faults",
    icon: "bug-bold-duotone",
    hue: "mark-2",
  },
];

/** What the Configure frame says around any section. */
export const configureWords = {
  /** The place, as the sidebar and a page's title name it. */
  title: "Configure",
  /**
   * A Configure page named in a sentence ("Configure › Accounts"), with
   * its arrow: everything that points the person at a page names it
   * through here (configurePage, by its slug, on the web and the machines).
   */
  page: (label: string) => `Configure › ${label}`,
  /** A page's document title: "Configure Accounts". */
  documentTitle: (title: string) => `Configure ${title}`,
  /** A rail row whose editor holds edits not saved yet. */
  unsaved: "Unsaved changes",
  /** The badge's words, for the pointer and a screen reader. */
  badgeWaiting: (count: number) => `${count} waiting on you`,
  badgeFailing: (count: number) =>
    `${count} failing on a machine or at the hub`,
  /** The badge's figure as a screen reader hears it after the count. */
  badgeWaitingSaid: "waiting",
  badgeFailingSaid: "failing",
  /** Skeleton rows standing in until the rows are read. */
  loading: "Loading",
  /** Why every Save and Delete is disabled while the hub is down. */
  hubDown: "Can't save while the hub is unreachable",
  /** The commit row. */
  cancel: "Cancel",
  saved: "Saved",
  saving: "Saving…",
  deleting: "Deleting…",
  /** The editor header's ⋯ (Delete, on a narrow page), and a row's (commonWords.moreFor names it). */
  more: "More",
  /** An editor whose row is not in the list. */
  gone: (what: string) => `That ${what} is gone`,
  goneLine: "It was deleted, or the link is from another hub.",
  backTo: (section: string) => `Back to ${section}`,
  /** The toast after a delete, which goes through at once: Undo for as long as the hub keeps it. */
  undo: "Undo",
  /** A row's refused action, said under it, offers it again. */
  tryAgain: commonWords.tryAgain,
  deleted: (what: string) => `Deleted ${what}`,
  removed: (what: string) => `Removed ${what}`,
  unlinked: (what: string) => `Unlinked ${what}`,
  /** A write refused because the row changed since the page read it; the latest now shows in its place. */
  changedSince: (what: string) =>
    `${what} changed elsewhere since this page read it. The latest is shown now`,
  /** An Undo the hub answered without the item it was asked for: said as the clause of a refused Undo. */
  restoredNothing: "The hub answered without the item",
};

/** A Configure page as a sentence names it, by its slug: `configurePage("accounts")` is "Configure › Accounts". */
export const configurePage = (slug: ConfigSlug): string =>
  configureWords.page(
    CONFIG_SECTIONS.find((section) => section.slug === slug)?.label ?? slug
  );
