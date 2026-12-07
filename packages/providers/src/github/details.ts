/**
 * A pull request's reviewers and checks, read now (a result chip's card,
 * core linked.ts): who was asked to review it and who has, and how the
 * checks on its head stand, its check runs and its commit statuses told
 * together. One read each, within the caller's deadline.
 */
import type { Octokit } from "@octokit/rest";
import { Effect } from "effect";
import type { ChecksState, MirroredRef, PullDetails } from "../provider";
import { type ProviderFailure, refusedWith, request } from "../read-stop";
import { refusalWords } from "./answer";

/** Check runs' conclusions that fail their checks. */
const FAILED: ReadonlySet<string> = new Set([
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "startup_failure",
]);

/** The checks on a head, its runs and its commit statuses told together. */
const checksOf = (
  runs: readonly { conclusion: string | null; status: string }[],
  status: { state: string; total_count: number }
): ChecksState | null => {
  if (
    runs.some((run) => FAILED.has(run.conclusion ?? "")) ||
    (status.total_count > 0 &&
      (status.state === "failure" || status.state === "error"))
  ) {
    return "failing";
  }
  if (
    runs.some((run) => run.status !== "completed") ||
    (status.total_count > 0 && status.state === "pending")
  ) {
    return "running";
  }
  return runs.length > 0 || status.total_count > 0 ? "passing" : null;
};

/** A pull request's reviewers and checks, GitHub's refusal in its words. */
export const githubPullDetails = (
  octokit: Octokit,
  item: MirroredRef,
  requestMs: number
): Effect.Effect<PullDetails, ProviderFailure> => {
  const [owner = "", repo = ""] = item.container.split("/");
  const ask = <A>(run: (signal: AbortSignal) => Promise<A>) =>
    request("GitHub", requestMs, run, (error) => {
      const said = refusalWords(error, `read ${item.ref}`, item.container);
      return refusedWith(said.words, said.code, said.resumeAt);
    });
  const pull_number = Number(item.key);
  return Effect.gen(function* () {
    const { data: pull } = yield* ask((signal) =>
      octokit.rest.pulls.get({ owner, repo, pull_number, request: { signal } })
    );
    const [reviews, runs, status] = yield* Effect.all(
      [
        ask((signal) =>
          octokit.rest.pulls.listReviews({
            owner,
            repo,
            pull_number,
            request: { signal },
          })
        ),
        ask((signal) =>
          octokit.rest.checks.listForRef({
            owner,
            repo,
            ref: pull.head.sha,
            request: { signal },
          })
        ),
        ask((signal) =>
          octokit.rest.repos.getCombinedStatusForRef({
            owner,
            repo,
            ref: pull.head.sha,
            request: { signal },
          })
        ),
      ],
      { concurrency: "unbounded" }
    );
    const reviewers = [
      ...(pull.requested_reviewers ?? []).map((user) => user.login),
      ...reviews.data.flatMap((review) =>
        review.user ? [review.user.login] : []
      ),
    ];
    return {
      reviewers: [...new Set(reviewers)],
      checks: checksOf(runs.data.check_runs, status.data),
    };
  });
};
