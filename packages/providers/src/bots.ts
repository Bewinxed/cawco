/**
 * What is a bot, on every service, and which of its events are its own
 * words: the one rule that keeps a bot's comments and reviews from the
 * session responsible for their item (hub event-routes.ts).
 */
import type { ExternalActor } from "./provider";

/**
 * The logins a service keeps for a bot, for an answer that names someone by
 * login alone (gitea-mcp's): a GitHub App's `dependabot[bot]`; the user of a
 * GitLab project's or group's access token, `project_123_bot_4ffca233d8298ea1`
 * (docs.gitlab.com/user/project/settings/project_access_tokens, "Bot users
 * for projects"); and the user Gitea and Forgejo run their Actions as,
 * `gitea-actions` (go-gitea/gitea models/user/user_system.go).
 */
const BOT_LOGIN =
  /\[bot\]$|^(?:project|group)_\d+_bot(?:_|$)|^(?:gitea|forgejo)-actions$/iu;

/** Whether someone is a person or a bot: what the service says of them (`said`), else the login a service keeps for a bot. */
export const personOrBot = (
  login: string,
  said: boolean | null | undefined
): "bot" | "person" => (said || BOT_LOGIN.test(login) ? "bot" : "person");

/** The events whose author is who wrote them; any other event's author is whoever opened its item. */
const WORDS: ReadonlySet<string> = new Set([
  "comment.created",
  "discussion_comment.created",
  "review.submitted",
]);

/** Whether an event of `kind` is a bot's own words. */
export const botWrote = (
  kind: string,
  author: Pick<ExternalActor, "kind"> | null | undefined
): boolean => WORDS.has(kind) && author?.kind === "bot";
