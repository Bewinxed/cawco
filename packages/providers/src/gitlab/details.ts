/**
 * A merge request's reviewers and pipeline, read now (a result chip's
 * card, core linked.ts): who reviews it, and how its head pipeline stands.
 * One read, within the caller's deadline.
 */
import { Effect, Option, Schema } from "effect";
import type { ChecksState, MirroredRef, PullDetails } from "../provider";
import type { ProviderFailure } from "../read-stop";
import { type GitLabClient, gitlabAsk } from "./client";

/** The part of a merge request its card reads. */
const DetailsSchema = Schema.Struct({
  reviewers: Schema.optional(
    Schema.Array(Schema.Struct({ username: Schema.String }))
  ),
  head_pipeline: Schema.optional(
    Schema.NullOr(Schema.Struct({ status: Schema.String }))
  ),
});

/** A pipeline's status, as its checks stand. */
const checksOf = (status: string | undefined): ChecksState | null => {
  switch (status) {
    case "success":
      return "passing";
    case "failed":
    case "canceled":
      return "failing";
    case "created":
    case "waiting_for_resource":
    case "preparing":
    case "pending":
    case "running":
    case "scheduled":
      return "running";
    case undefined:
      return null;
    default:
      return null;
  }
};

/** A merge request's reviewers and pipeline, GitLab's refusal in its words. */
export const gitlabPullDetails = (
  client: GitLabClient,
  item: MirroredRef,
  requestMs: number
): Effect.Effect<PullDetails, ProviderFailure> =>
  gitlabAsk(requestMs, `read ${item.ref}`, item.container, () =>
    client.api.MergeRequests.show(item.container, Number(item.key)).then(
      (answer): unknown => answer
    )
  ).pipe(
    Effect.map((answer) =>
      Option.match(Schema.decodeUnknownOption(DetailsSchema)(answer), {
        onNone: () => ({ reviewers: [], checks: null }),
        onSome: (read) => ({
          reviewers: (read.reviewers ?? []).map((one) => one.username),
          checks: checksOf(read.head_pipeline?.status),
        }),
      })
    )
  );
