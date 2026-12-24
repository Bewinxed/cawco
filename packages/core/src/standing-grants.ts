/**
 * What an "Always allow" saves, as its card says it: every rule the harness
 * keeps for this very call, and how far each reaches. The session's adapter
 * reads it off the harness's own offer (Claude Code's
 * `permission_suggestions`, the patterns OpenCode's ask would save, Codex's
 * decisions for a session), and says nothing where the harness offers no
 * rule, where its rule would not stop the same call asking again, or where
 * the card has no words for a part of it: with no grants, the card offers
 * Approve and Deny alone. CawCo keeps no rule of its own.
 */
import { z } from "zod";

/**
 * How far a grant reaches: `restart`, what the harness holds in its process;
 * `session`, the conversation, a restart included; `workspace`, the clone a
 * delegate works in; `project`, every session of that agent in the project;
 * `account`, the same on the one account; `everywhere`, all of them.
 */
const GRANT_SCOPE = z.enum([
  "restart",
  "session",
  "workspace",
  "project",
  "account",
  "everywhere",
]);
export type GrantScope = z.infer<typeof GRANT_SCOPE>;

export const STANDING_GRANT = z.discriminatedUnion("kind", [
  /** The very command the card shows, and no other. */
  z.object({ kind: z.literal("command"), scope: GRANT_SCOPE }),
  /** A rule as its harness writes it: `Bash(git status *)`. */
  z.object({
    kind: z.literal("rule"),
    rule: z.string(),
    scope: GRANT_SCOPE,
  }),
  /** Edits to one file. */
  z.object({
    kind: z.literal("file"),
    path: z.string(),
    scope: GRANT_SCOPE,
  }),
  /** What the harness may reach in one folder. */
  z.object({
    kind: z.literal("folder"),
    path: z.string(),
    scope: GRANT_SCOPE,
  }),
  /** Every file edit: the session goes into Accept edits. */
  z.object({ kind: z.literal("edits"), scope: GRANT_SCOPE }),
]);
export type StandingGrant = z.infer<typeof STANDING_GRANT>;
