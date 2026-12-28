/**
 * What the person is told where the repository at an origin's address may be
 * another than it was (core origin-trust.ts), and what they say of it.
 */
import { repoLeaf } from "../protocol";

export const originTrustWords = {
  /** By the repository's own name: the row has room for no more, and the line under it names it whole. */
  title: (repo: string, id: string | null) =>
    `${repoLeaf(repo)} ${id === null ? "has another history" : "is another repository"} now`,
  /** What holds until they answer. */
  body: (repo: string) =>
    `New work starts from the last commit trusted at ${repo} until you say it's still your project.`,
  confirm: "It's still my project",
  confirming: "Trusting it…",
  /** {@link originTrustWords.confirm} to a screen reader, which reads it away from the notice. */
  confirmLabel: (repo: string) => `${repo} is still my project`,
  /** Pressed on a notice that is over. */
  notAsked: "That repository is trusted already.",
  /** Pressed after it changed once more. */
  changedAgain:
    "The repository changed again since you were told. Look at it, then answer the new notice.",
} as const;
