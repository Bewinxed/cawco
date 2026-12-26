/**
 * What GitHub's REST objects leave out of a close (docs.github.com/en/graphql/reference/objects#closedevent):
 * the pull request or commit that closed an issue, and who closed a pull
 * request unmerged, or merged it where only a list was read. One GraphQL
 * read per close, as it is found; one GitHub refuses or does not answer
 * leaves the event as REST said it.
 */
import type { Octokit } from "@octokit/rest";
import { Effect, Schema } from "effect";
import type { SourceEvent } from "../provider";
import { refusedWith, request } from "../read-stop";
import { outsideActorOf } from "./actor";
import { isRecord, refusalWords } from "./answer";

/** The last close of an issue or a pull request; a merge is one too. */
const CLOSE_QUERY = `query CawcoClose($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issueOrPullRequest(number: $number) {
      ... on Issue { timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) { nodes { ...close } } }
      ... on PullRequest { timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) { nodes { ...close } } }
    }
  }
}
fragment close on ClosedEvent {
  actor { __typename login avatarUrl url }
  closer {
    __typename
    ... on PullRequest { title url }
    ... on Commit { messageHeadline url }
  }
}`;

const CloseSchema = Schema.Struct({
  actor: Schema.NullOr(
    Schema.Struct({
      __typename: Schema.String,
      avatarUrl: Schema.String,
      login: Schema.String,
      url: Schema.String,
    })
  ),
  closer: Schema.NullOr(
    Schema.Struct({
      __typename: Schema.String,
      messageHeadline: Schema.optional(Schema.String),
      title: Schema.optional(Schema.String),
      url: Schema.optional(Schema.String),
    })
  ),
});
type Close = (typeof CloseSchema)["Type"];

const CloseAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      issueOrPullRequest: Schema.NullOr(
        Schema.Struct({
          timelineItems: Schema.Struct({
            nodes: Schema.Array(Schema.NullOr(CloseSchema)),
          }),
        })
      ),
    })
  ),
});

/** What closed the issue, as its event's data carries it; nothing when a person closed it by hand. */
const closerOf = ({ closer }: Close) => {
  if (closer?.__typename === "PullRequest") {
    return { closingPullRequest: { title: closer.title, url: closer.url } };
  }
  return closer?.__typename === "Commit"
    ? { closingCommit: { title: closer.messageHeadline, url: closer.url } }
    : undefined;
};

/** `event` with what its close says. */
const closedBy = (event: SourceEvent, close: Close): SourceEvent => {
  const { actor } = close;
  const closer = closerOf(close);
  return {
    ...event,
    actor:
      event.actor ??
      outsideActorOf(
        actor && {
          avatar_url: actor.avatarUrl,
          html_url: actor.url,
          login: actor.login,
          type: actor.__typename,
        },
        undefined
      ),
    ...(closer
      ? { data: { ...(isRecord(event.data) ? event.data : {}), ...closer } }
      : {}),
  };
};

/** Whether REST left something of the event's close unsaid: an issue's closer always, a pull request's when it named no one. */
const unsaid = (event: SourceEvent): boolean =>
  event.kind === "issue.closed" ||
  ((event.kind === "pr.closed" || event.kind === "pr.merged") &&
    event.actor === null);

/** `events` of the repository `container`, each close among them with who made it and what closed it, where GitHub says. */
export const withCloses = (
  octokit: Octokit,
  container: string,
  events: readonly SourceEvent[],
  requestMs: number
): Effect.Effect<SourceEvent[]> => {
  const [owner = "", name = ""] = container.split("/");
  return Effect.forEach(events, (event) =>
    event.number !== undefined && unsaid(event)
      ? request(
          "GitHub",
          requestMs,
          (signal) =>
            octokit.graphql<unknown>(CLOSE_QUERY, {
              owner,
              name,
              number: event.number,
              request: { redirect: "error", signal },
            }),
          (error) =>
            refusedWith(refusalWords(error, "read the close", container).words)
        ).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(CloseAnswerSchema)),
          Effect.map((answer) => {
            const close =
              answer.repository?.issueOrPullRequest?.timelineItems.nodes[0];
            return close ? closedBy(event, close) : event;
          }),
          Effect.orElseSucceed(() => event)
        )
      : Effect.succeed(event)
  );
};
