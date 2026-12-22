/**
 * Someone GitLab names, as an outside item carries them, and whether GitLab
 * vouches for them on the project: their effective role there, read from
 * "List all members of a project … including inherited members, invited
 * users, and permissions through ancestor groups" for one user
 * (`GET /projects/:id/members/all/:user_id`, docs.gitlab.com/api/project_members;
 * "only their membership with the highest `access_level` is returned").
 *
 * GitLab vouches for someone with the Developer role or above (access level
 * 30: "Push code to non-protected branches, create merge requests, and run
 * CI/CD pipelines", docs.gitlab.com/user/permissions): write access, as
 * claude-code-action runs only for "users with write access to the
 * repository" (its docs/security.md). A Guest, Planner, Reporter or
 * Security Manager ("without code push access"), and anyone who is no
 * member, is someone GitLab does not vouch for.
 *
 * Whether they are a bot is GitLab's word too (a user's `bot`: an access
 * token's user, a service account), which only its answer about one user
 * carries (`GET /users/:id`, docs.gitlab.com/api/users): a note, an issue
 * and a webhook name their author without it.
 */
import { Effect, Schema } from "effect";
import { personOrBot } from "../bots";
import type { ExternalActor, OutsideActor, SourceEvent } from "../provider";
import type { ProviderFailure } from "../read-stop";
import { type GitLabClient, gitlabAsk, isNotFound } from "./client";

/** Someone as GitLab's REST answers and its webhooks name them. */
export const GitLabUserSchema = Schema.Struct({
  avatar_url: Schema.optional(Schema.NullOr(Schema.String)),
  bot: Schema.optional(Schema.NullOr(Schema.Boolean)),
  id: Schema.Number,
  name: Schema.optional(Schema.NullOr(Schema.String)),
  username: Schema.String,
  web_url: Schema.optional(Schema.NullOr(Schema.String)),
});
export type GitLabUser = (typeof GitLabUserSchema)["Type"];

/** Someone GitLab names, as an external item carries them, by the host their page is on. */
export const gitlabActorOf = (
  user: GitLabUser | null | undefined,
  host: string
): ExternalActor | null =>
  user
    ? {
        source: "gitlab",
        login: user.username,
        name: user.name ?? null,
        avatarUrl: user.avatar_url ?? null,
        url: user.web_url ?? `https://${host}/${user.username}`,
        kind: personOrBot(user.username, user.bot),
        memberId: null,
      }
    : null;

/** GitLab's roles by access level, as @gitbeaker/core's `AccessLevel` names them. */
const ROLES: Readonly<Record<number, string>> = {
  0: "No access",
  5: "Minimal access",
  10: "Guest",
  15: "Planner",
  20: "Reporter",
  25: "Security Manager",
  30: "Developer",
  40: "Maintainer",
  50: "Owner",
};

/** The least access level GitLab vouches for: Developer. */
const VOUCHED_LEVEL = 30;

/** Who someone is to the project, in words, when GitLab does not vouch for them; null when it does. */
const unvouchedOf = (login: string, level: number | null): string | null => {
  if (level !== null && level >= VOUCHED_LEVEL) {
    return null;
  }
  const role =
    level === null ? "not a member" : (ROLES[level] ?? `level ${level}`);
  return `${login}, no write access (${role})`;
};

const MemberSchema = Schema.Struct({ access_level: Schema.Number });
const BotSchema = Schema.Struct({ bot: Schema.optional(Schema.Boolean) });

/** What GitLab says of an author of words: their access level on the project (null: no member), and whether they are a bot. */
interface Standing {
  bot: boolean;
  level: number | null;
}

/** GitLab's answer about user `id`, read by `run`; null when it answers there is none. */
const askedOf = <A>(
  requestMs: number,
  what: string,
  path: string,
  run: () => Promise<A>
): Effect.Effect<A | null, ProviderFailure> =>
  gitlabAsk(requestMs, what, path, () =>
    run().catch((error: unknown) => {
      if (isNotFound(error)) {
        return null;
      }
      throw error;
    })
  );

/** Someone's standing on project `path`, `login` as GitLab names them. */
const standingOf = (
  client: GitLabClient,
  path: string,
  { id, login }: { id: number; login: string },
  requestMs: number
): Effect.Effect<Standing, ProviderFailure> =>
  Effect.gen(function* () {
    const level = yield* askedOf(
      requestMs,
      `read ${login}'s role`,
      path,
      async () => {
        const member = await client.api.ProjectMembers.show(path, id, {
          includeInherited: true,
        });
        return Schema.decodeUnknownSync(MemberSchema)(member).access_level;
      }
    );
    const bot = yield* askedOf(
      requestMs,
      `read whether ${login} is a bot`,
      path,
      async () => {
        const user = await client.api.Users.show(id);
        return Schema.decodeUnknownSync(BotSchema)(user).bot ?? false;
      }
    ).pipe(
      // A token GitLab lets read the project and no user: the login says it.
      Effect.catchTag("ProviderRefused", (refused) =>
        refused.kind === "scope" ? Effect.succeed(null) : Effect.fail(refused)
      )
    );
    return { bot: bot ?? false, level };
  });

/** The events that carry their author's own words: whose standing is read. */
const THEIR_WORDS: ReadonlySet<string> = new Set([
  "issue.opened",
  "pr.opened",
  "comment.created",
]);

/**
 * The events with each author of words GitLab names stood beside their
 * standing on project `path`, and named a bot when they are one, read once
 * per author: what the outsider rule (hub outsiders.ts) and the bot rule
 * (bots.ts) read. A read GitLab refuses is the failure, so nothing is
 * stored without its author's standing.
 */
export const vouchedEvents = (
  client: GitLabClient,
  path: string,
  events: readonly SourceEvent[],
  ids: ReadonlyMap<string, number>,
  requestMs: number
): Effect.Effect<SourceEvent[], ProviderFailure> =>
  Effect.gen(function* () {
    const standings = new Map<number, Standing>();
    const out: SourceEvent[] = [];
    for (const event of events) {
      const login = event.actor?.login;
      const id = login === undefined ? undefined : ids.get(login);
      if (!(event.actor && THEIR_WORDS.has(event.kind) && id !== undefined)) {
        out.push(event);
        continue;
      }
      const by = event.actor;
      const standing =
        standings.get(id) ??
        (yield* standingOf(client, path, { id, login: by.login }, requestMs));
      standings.set(id, standing);
      const actor: OutsideActor = {
        ...by,
        kind: personOrBot(by.login, standing.bot),
        unvouched: unvouchedOf(by.login, standing.level),
      };
      out.push({ ...event, actor });
    }
    return out;
  });
