/**
 * Commits as `git log` prints them for the hub: one format and its one
 * reader, for whatever asks who made them (commit-makers.ts), a file's
 * older copies among them (file-history.ts).
 */
import { agentAuthorIn, CO_AUTHOR_TRAILER } from "@cawco/core/commit-makers";
import { SESSION_TRAILER } from "@cawco/core/references";
import { shellQuote } from "@cawco/core/shell-quote";

/** One commit read by {@link COMMIT_FORMAT}. */
export interface CommitRead {
  /** The agent its co-author lines name; absent with none. */
  agent?: string;
  /** Its author time, epoch seconds: what a rebase and a rewritten history keep. */
  at: number;
  /** Its author time as git writes it, ISO 8601 with the author's offset. */
  authored: string;
  email: string;
  /** Its `Agent-Logs-Url` trailers, in order. */
  links: string[];
  /** Its committer time, epoch seconds: when it got the id it has. */
  madeAt: number;
  name: string;
  /** What it touched, when the log was asked for names; none for a merge. */
  paths: string[];
  sha: string;
  subject: string;
}

const RECORD = "\x1e";
const FIELD = "\x1f";
/** Between one field's several trailer values. */
const VALUES = "\x1d";

const trailers = (key: string): string =>
  `%(trailers:key=${key},valueonly,separator=%x1d)`;

/** `git log`'s format argument for {@link readCommits}, quoted for sh. The names of `--name-only` come after it. */
export const COMMIT_FORMAT = shellQuote(
  `--format=%x1e${["%H", "%aI", "%at", "%ct", "%an", "%ae", trailers(SESSION_TRAILER), trailers(CO_AUTHOR_TRAILER), "%s", ""].join("%x1f")}`
);

/** Every commit in `stdout`, in its order; what stands before the first is not one. */
export const readCommits = (stdout: string): CommitRead[] =>
  stdout
    .split(RECORD)
    .slice(1)
    .map((record): CommitRead => {
      const [
        sha = "",
        authored = "",
        at = "",
        madeAt = "",
        name = "",
        email = "",
        links = "",
        coAuthors = "",
        subject = "",
        paths = "",
      ] = record.split(FIELD);
      const agent = agentAuthorIn(coAuthors.split(VALUES));
      return {
        sha,
        authored,
        at: Number(at),
        madeAt: Number(madeAt),
        name,
        email,
        links: links.split(VALUES).filter(Boolean),
        subject,
        paths: paths.split("\n").filter(Boolean),
        ...(agent ? { agent } : {}),
      };
    });
