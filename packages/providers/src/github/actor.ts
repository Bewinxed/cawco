/**
 * Someone GitHub names, as an outside item carries them, and whether GitHub
 * vouches for them on the repository.
 */
import { Schema } from "effect";
import { personOrBot } from "../bots";
import type { ExternalActor, OutsideActor } from "../provider";

/**
 * The standings GitHub gives a person the repository let in: "Author is the
 * owner of the repository", "a member of the organization that owns the
 * repository", "has been invited to collaborate on the repository"
 * (docs.github.com, CommentAuthorAssociation). Anyone else's issue waits
 * for a person, as claude-code-action runs only for "users with write
 * access to the repository" (its docs/security.md).
 */
const VOUCHED: ReadonlySet<string> = new Set([
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
]);

/** Someone as GitHub's REST answers name them. */
export const RawUserSchema = Schema.Struct({
  avatar_url: Schema.optional(Schema.NullOr(Schema.String)),
  html_url: Schema.optional(Schema.NullOr(Schema.String)),
  login: Schema.optional(Schema.NullOr(Schema.String)),
  type: Schema.optional(Schema.NullOr(Schema.String)),
});
export type RawUser = (typeof RawUserSchema)["Type"];

/** Someone GitHub names, as an external item carries them; null when it names no one. */
export const githubActorOf = (
  user: RawUser | null | undefined
): ExternalActor | null =>
  user?.login
    ? {
        source: "github",
        login: user.login,
        name: null,
        avatarUrl: user.avatar_url ?? null,
        url: user.html_url ?? null,
        kind: personOrBot(user.login, user.type === "Bot"),
        memberId: null,
      }
    : null;

/** Who someone is to the repository, in words, when GitHub does not vouch for them; null when it does. */
export const unvouchedOf = (name: string, standing = "NONE"): string | null =>
  VOUCHED.has(standing)
    ? null
    : `${name}, no owner, member or collaborator of the repository (GitHub says “${standing}”)`;

/** Someone GitHub names with their standing on the repository; null when it names no one. A standing GitHub leaves out says nothing of them. */
export const outsideActorOf = (
  user: RawUser | null | undefined,
  standing: string | null | undefined
): OutsideActor | null => {
  const actor = githubActorOf(user);
  return actor
    ? {
        ...actor,
        unvouched: standing ? unvouchedOf(actor.login, standing) : null,
      }
    : null;
};
