/**
 * How a merge request's head pipeline stands, read now (agent
 * forges/forge.ts `forgeRead`) in one read, within the caller's deadline.
 * Its approvals are not read, so it says no review decision.
 */
import { Effect, Option, Schema } from "effect";
import type { ChecksState, MirroredRef, PullDetails } from "../provider";
import type { ProviderFailure } from "../read-stop";
import { type GitLabClient, gitlabAsk } from "./client";

/** The part of a merge request read here. */
const DetailsSchema = Schema.Struct({
  head_pipeline: Schema.optional(
    Schema.NullOr(Schema.Struct({ status: Schema.String }))
  ),
});

/** A pipeline's status, as its checks stand; null for one that was never to run (`skipped`, `manual`), or none. */
const checksOf = (status: string | undefined): ChecksState | null => {
  switch (status) {
    case "success":
      return "green";
    case "failed":
    case "canceled":
      return "red";
    case "created":
    case "waiting_for_resource":
    case "preparing":
    case "pending":
    case "running":
    case "scheduled":
      return "pending";
    case undefined:
      return null;
    default:
      return null;
  }
};

/** A merge request's pipeline, GitLab's refusal in its words. */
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
    Effect.map((answer) => ({
      checks: checksOf(
        Option.getOrUndefined(Schema.decodeUnknownOption(DetailsSchema)(answer))
          ?.head_pipeline?.status
      ),
      review: null,
    }))
  );
