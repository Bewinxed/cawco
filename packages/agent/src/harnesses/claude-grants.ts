/**
 * What Claude Code would save for an "Always allow", off the suggestions it
 * sends with an ask ("If presenting the user an option 'always allow' or
 * similar, then this full set of suggestions should be returned", sdk.d.ts
 * 0.3.337 `CanUseTool`), and whether that stops the same call asking again.
 * Read in its CLI and run on 2.1.337.
 */
import { relative } from "node:path";
import type {
  CanUseTool,
  PermissionMode,
} from "@anthropic-ai/claude-agent-sdk";
import type { StandingGrant } from "@cawco/core/standing-grants";
import { unhandled } from "@cawco/core/unhandled";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Option, Schema } from "effect";

type Scope = StandingGrant["scope"];

/** The suggestions the card has words for; a kind, a destination or a mode past these is offered by no button. */
const Destination = Schema.Literals([
  "localSettings",
  "projectSettings",
  "session",
  "userSettings",
]);
const Suggestion = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("addRules"),
    behavior: Schema.Literal("allow"),
    destination: Destination,
    rules: Schema.Array(
      Schema.Struct({
        toolName: Schema.String,
        ruleContent: Schema.optional(Schema.String),
      })
    ),
  }),
  Schema.Struct({
    type: Schema.Literal("addDirectories"),
    destination: Destination,
    directories: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("setMode"),
    destination: Schema.Literal("session"),
    mode: Schema.Literal("acceptEdits"),
  }),
]);
type Suggestion = typeof Suggestion.Type;
const decodeSuggestions = Schema.decodeUnknownOption(Schema.Array(Suggestion));

/** What the CLI says of an ask beside its suggestions; its reason's kind is on the wire (`decision_reason_type`) and handed on by the SDK, which leaves it out of its types. */
type Asked = Parameters<CanUseTool>[2] & {
  readonly decisionReasonType?: unknown;
};

/**
 * Whether the CLI would ask the same call again with its own suggestions
 * saved. A safety check (a write under `.git` or `.claude`) and a person's
 * own `ask` rule come before any allow rule. A folder it adds lets a write
 * through only in Accept edits: the ask for a command that writes
 * (`touch`) brings that mode with it, the one for a redirection does not
 * (`echo x >> notes.txt` in `default`; anthropics/claude-code#119904).
 */
const asksAgain = (
  asked: Asked,
  suggestions: readonly Suggestion[],
  mode: PermissionMode | undefined
): boolean =>
  asked.suppressAlwaysAllowRule === true ||
  asked.matchedAskRule !== undefined ||
  asked.decisionReasonType === "safetyCheck" ||
  (suggestions.some((one) => one.type === "addDirectories") &&
    mode !== "acceptEdits" &&
    !suggestions.some((one) => one.type === "setMode"));

/** Where a session's CLI runs: a delegate's clone is a checkout of its own, whose settings go with it. */
interface Ran {
  readonly cwd: string;
  readonly workspace?: string | undefined;
}

/**
 * How far a rule in `destination` reaches. `session` is what the CLI holds in
 * its process, gone with it (a session resumed asked again). A worktree's
 * local settings are its main checkout's `.claude/settings.local.json`, so
 * they hold for the project.
 */
const reachOf = (
  destination: typeof Destination.Type,
  { workspace }: Ran
): Scope => {
  switch (destination) {
    case "session":
      return "restart";
    case "localSettings":
    case "projectSettings":
      return workspace !== undefined && workspaceIdKindOf(workspace) === "clone"
        ? "workspace"
        : "project";
    case "userSettings":
      return "everywhere";
    default:
      return unhandled("read", destination);
  }
};

const grantsOf = (one: Suggestion, ran: Ran): StandingGrant[] => {
  switch (one.type) {
    case "addRules":
      return one.rules.map(({ toolName, ruleContent }) => ({
        kind: "rule",
        rule: ruleContent ? `${toolName}(${ruleContent})` : toolName,
        scope: reachOf(one.destination, ran),
      }));
    case "addDirectories":
      // Its own folder is one it works in already: adding it gives nothing.
      return one.directories
        .filter((path) => relative(ran.cwd, path).startsWith(".."))
        .map((path) => ({
          kind: "folder",
          path,
          scope: reachOf(one.destination, ran),
        }));
    case "setMode":
      return [{ kind: "edits", scope: "session" }];
    default:
      return unhandled("read", one);
  }
};

/**
 * The grants an ask's suggestions save, each said on its card, with the
 * suggestions themselves; nothing where the CLI offers none, where one has no
 * words, or where the same call would ask again ({@link asksAgain}).
 */
export const claudeOffer = (
  asked: Asked,
  mode: PermissionMode | undefined,
  ran: Ran
): { grants: StandingGrant[]; suggestions: unknown[] } | undefined => {
  const read = decodeSuggestions(asked.suggestions ?? []);
  if (
    !asked.suggestions ||
    Option.isNone(read) ||
    asksAgain(asked, read.value, mode)
  ) {
    return;
  }
  const grants = read.value.flatMap((one) => grantsOf(one, ran));
  return grants.length > 0
    ? { grants, suggestions: asked.suggestions }
    : undefined;
};
