/**
 * GitHub's single-item reads (provider spec §2.3 `Items`): an issue, a pull
 * request and an Actions run through REST, a discussion through GraphQL,
 * each read once within the hub's deadline. The hub reads a task's linked
 * items with it (hub links.ts `readLinks`) and stores what it answers
 * through its door.
 *
 * - A pull request is asked with the ETag its last read kept: a 304 says
 *   nothing new of it, and "does not count against your primary rate
 *   limit" (docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api).
 * - An Actions run's state is `running` until it completes, then `green`
 *   (success, skipped, neutral) or `red`; its workflow's name is its title.
 * - A read GitHub refuses answers its words as the item's problem; one it
 *   does not answer in time says so, and the item is read again later.
 */
import type { Octokit } from "@octokit/rest";
import { Effect, Result, Schema } from "effect";
import { personOrBot } from "../bots";
import type {
  ChecksState,
  Followed,
  FollowMark,
  ItemRead,
  ItemRevision,
  Items,
  MirroredRef,
  MirrorState,
  PullDetails,
  ReviewDecision,
  SourceEvent,
} from "../provider";
import { type ProviderFailure, refusedWith, request } from "../read-stop";
import { followedFrom } from "../reopen";
import { githubActorOf, outsideActorOf, RawUserSchema } from "./actor";
import { answerOf, refusalWords } from "./answer";
import { withCloses } from "./closes";
import { githubSource, issueRevisionOf, pullState, readGitHub } from "./ingest";

/** GitHub's answer to a conditional read of something unchanged. */
const NOT_MODIFIED = 304;

/** An Actions run's conclusions that settle a wait on it: every other completed one is red. */
const GREEN_RUNS: ReadonlySet<string> = new Set([
  "success",
  "skipped",
  "neutral",
]);

/** One discussion by its number (docs.github.com/en/graphql/reference/discussions: `closed`, `labels`, `author`). */
const DISCUSSION_QUERY = `query CawcoDiscussion($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    discussion(number: $number) {
      id
      title
      closed
      updatedAt
      author { __typename login avatarUrl url }
      labels(first: 20) { nodes { name } }
    }
  }
}`;

/**
 * One pull request's review decision (docs.github.com/en/graphql/reference/objects#pullrequest
 * `reviewDecision`, "The current status of this pull request with respect
 * to code review"): GraphQL's alone, REST has no field for it.
 */
const REVIEW_QUERY = `query CawcoReviewDecision($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { reviewDecision }
  }
}`;

/** GitHub's `PullRequestReviewDecision` values. */
const GITHUB_DECISIONS = [
  "APPROVED",
  "CHANGES_REQUESTED",
  "REVIEW_REQUIRED",
] as const;

/** Each of {@link GITHUB_DECISIONS} as the hub keeps it. */
const REVIEW_DECISIONS: Record<
  (typeof GITHUB_DECISIONS)[number],
  ReviewDecision
> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes",
  REVIEW_REQUIRED: "required",
};

/** {@link REVIEW_QUERY}'s answer: a null decision is none asked or given. */
const reviewAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          reviewDecision: Schema.NullOr(Schema.Literals(GITHUB_DECISIONS)),
        })
      ),
    })
  ),
});

/**
 * A request's review decision from {@link REVIEW_QUERY}'s answer; undefined
 * when the answer names no pull request or a decision GitHub added since.
 */
const reviewDecisionOf = (answer: unknown): ReviewDecision | undefined => {
  const read = Schema.decodeUnknownResult(reviewAnswerSchema)(answer);
  if (!Result.isSuccess(read)) {
    return;
  }
  const pull = read.success.repository?.pullRequest;
  if (!pull) {
    return;
  }
  return pull.reviewDecision === null
    ? "none"
    : REVIEW_DECISIONS[pull.reviewDecision];
};

/** A discussion as {@link DISCUSSION_QUERY} answers it. */
interface DiscussionRead {
  repository: {
    discussion: {
      author: {
        __typename: string;
        avatarUrl: string | null;
        login: string;
        url: string | null;
      } | null;
      closed: boolean;
      id: string;
      labels: { nodes: ({ name: string } | null)[] } | null;
      title: string;
      updatedAt: string;
    } | null;
  } | null;
}

/** The names of labels as REST answers them. */
const labelNames = (labels: (string | { name?: string | null })[]): string[] =>
  labels
    .map((one) => (typeof one === "string" ? one : (one.name ?? "")))
    .filter(Boolean);

/** What GitHub said of an item, as its revision takes it. */
interface Said {
  author: ItemRevision["snapshot"]["author"];
  externalId: string;
  labels: string[];
  state: MirrorState;
  stateName?: string;
  title: string;
  updatedAt: string;
}

/** A revision of `item` from what GitHub said of it. */
const revisionOf = (
  item: MirroredRef,
  said: Said,
  etag?: string | null
): ItemRevision => ({
  item,
  version: String(Date.parse(said.updatedAt)),
  snapshot: {
    externalId: said.externalId,
    title: said.title,
    state: said.state,
    stateName: said.stateName ?? "",
    author: said.author,
    labels: said.labels,
  },
  ...(etag === undefined ? {} : { etag }),
});

/** One read's place: the item, its repository, the ETag its last read kept, and the hub's deadline on a request. */
interface ReadAt {
  etag: string | null;
  item: MirroredRef;
  octokit: Octokit;
  owner: string;
  repo: string;
  requestMs: number;
}

/** One request of a read, within the hub's deadline, GitHub's refusal in its words. */
const ask = <A>(at: ReadAt, run: (signal: AbortSignal) => Promise<A>) =>
  request("GitHub", at.requestMs, run, (error) => {
    const said = refusalWords(error, `read ${at.item.ref}`, at.item.container);
    return refusedWith(said.words, said.code, said.resumeAt);
  });

/**
 * An issue, whole (its body, its state's token, who opened it and whether
 * GitHub vouches for them, for the tracker sync); gone when GitHub answers
 * it from another repository (it was transferred) or no issue at all.
 */
const readIssue = Effect.fnUntraced(function* (at: ReadAt) {
  const { data } = yield* ask(at, (signal) =>
    at.octokit.request("GET /repos/{owner}/{repo}/issues/{issue_number}", {
      owner: at.owner,
      repo: at.repo,
      issue_number: Number(at.item.key),
      request: { signal },
    })
  );
  const here = data.repository_url
    .toLowerCase()
    .endsWith(`/${at.owner}/${at.repo}`.toLowerCase());
  const revision = here ? issueRevisionOf(data, at.item) : undefined;
  const read: ItemRead = revision ? { kind: "read", revision } : GONE;
  return read;
});

/** What a conditional read of something unchanged answers: GitHub's 304, read as such. */
const UNCHANGED = "not modified";

const readPull = Effect.fnUntraced(function* (at: ReadAt) {
  const answer = yield* ask(at, (signal) =>
    at.octokit
      .request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
        owner: at.owner,
        repo: at.repo,
        pull_number: Number(at.item.key),
        request: { signal },
        ...(at.etag ? { headers: { "if-none-match": at.etag } } : {}),
      })
      .catch((error: unknown): typeof UNCHANGED => {
        if (at.etag && answerOf(error).status === NOT_MODIFIED) {
          return UNCHANGED;
        }
        throw error;
      })
  );
  if (answer === UNCHANGED) {
    const read: ItemRead = { kind: "unchanged" };
    return read;
  }
  const { data, headers } = answer;
  const read: ItemRead = {
    kind: "read",
    revision: revisionOf(
      at.item,
      {
        externalId: data.node_id,
        title: data.title,
        state: pullState(data),
        author: githubActorOf(data.user),
        labels: labelNames(data.labels),
        updatedAt: data.updated_at,
      },
      typeof headers.etag === "string" ? headers.etag : null
    ),
  };
  return read;
});

const readRun = Effect.fnUntraced(function* (at: ReadAt) {
  const { data: run } = yield* ask(at, (signal) =>
    at.octokit.rest.actions.getWorkflowRun({
      owner: at.owner,
      repo: at.repo,
      run_id: Number(at.item.key),
      request: { signal },
    })
  );
  let state: MirrorState = "running";
  if (run.status === "completed") {
    state = GREEN_RUNS.has(run.conclusion ?? "") ? "green" : "red";
  }
  const read: ItemRead = {
    kind: "read",
    revision: revisionOf(at.item, {
      externalId: run.node_id,
      // Its workflow runs on every branch: which one says what this run is.
      title: [run.name, run.head_branch].filter(Boolean).join(" on "),
      state,
      stateName: run.conclusion ?? run.status ?? "",
      author: null,
      labels: [],
      updatedAt: run.updated_at,
    }),
  };
  return read;
});

const readDiscussion = Effect.fnUntraced(function* (at: ReadAt) {
  const answer = yield* ask(at, (signal) =>
    at.octokit.graphql<DiscussionRead>(DISCUSSION_QUERY, {
      owner: at.owner,
      name: at.repo,
      number: Number(at.item.key),
      request: { signal },
    })
  );
  const found = answer.repository?.discussion;
  if (!found) {
    return GONE;
  }
  const read: ItemRead = {
    kind: "read",
    revision: revisionOf(at.item, {
      externalId: found.id,
      title: found.title,
      state: found.closed ? "closed" : "open",
      author: found.author
        ? {
            source: "github",
            login: found.author.login,
            name: null,
            avatarUrl: found.author.avatarUrl,
            url: found.author.url,
            kind: personOrBot(
              found.author.login,
              found.author.__typename === "Bot"
            ),
            memberId: null,
          }
        : null,
      labels: (found.labels?.nodes ?? []).flatMap((one) =>
        one ? [one.name] : []
      ),
      updatedAt: found.updatedAt,
    }),
  };
  return read;
});

const GONE: ItemRead = { kind: "gone" };

/** One page of an item's comments or reviews, GitHub's largest. */
const FOLLOW_PAGE = 100;

/** A review as `GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews` answers it. */
const reviewSchema = Schema.Struct({
  author_association: Schema.optional(Schema.String),
  body: Schema.optional(Schema.NullOr(Schema.String)),
  html_url: Schema.String,
  id: Schema.Int,
  state: Schema.String,
  submitted_at: Schema.optional(Schema.NullOr(Schema.String)),
  user: Schema.optional(Schema.NullOr(RawUserSchema)),
});

/** A check run and a commit's combined status, as far as their state is read. */
const checkRunsSchema = Schema.Struct({
  check_runs: Schema.Array(
    Schema.Struct({
      completed_at: Schema.optional(Schema.NullOr(Schema.String)),
      conclusion: Schema.optional(Schema.NullOr(Schema.String)),
      name: Schema.String,
      status: Schema.String,
    })
  ),
});
const statusSchema = Schema.Struct({
  state: Schema.String,
  statuses: Schema.Array(
    Schema.Struct({
      context: Schema.String,
      state: Schema.String,
      updated_at: Schema.optional(Schema.NullOr(Schema.String)),
    })
  ),
});

/** What a request's checks came to: their state, when the last ended (ms), and the names of those that failed. */
interface ChecksRead {
  at: number;
  failed: string[];
  state: ChecksState | null;
}

/**
 * A commit's checks, from its check runs (docs.github.com/en/rest/checks/runs,
 * "List check runs for a Git reference") and its combined status (the
 * statuses API a CI writes there instead): pending while any run is not
 * completed or the combined state is `pending`; red when a run ended other
 * than success, skipped or neutral, or a status failed or errored; green
 * else; null when the commit has neither.
 */
const checksOf = (
  runs: (typeof checkRunsSchema)["Type"],
  status: (typeof statusSchema)["Type"]
): ChecksRead => {
  const endings = [
    ...runs.check_runs.map((run) => run.completed_at ?? ""),
    ...status.statuses.map((one) => one.updated_at ?? ""),
  ]
    .map((when) => Date.parse(when))
    .filter((when) => Number.isFinite(when));
  const at = endings.length > 0 ? Math.max(...endings) : 0;
  const failed = [
    ...runs.check_runs
      .filter(
        (run) =>
          run.status === "completed" && !GREEN_RUNS.has(run.conclusion ?? "")
      )
      .map((run) => run.name),
    ...status.statuses
      .filter((one) => one.state === "failure" || one.state === "error")
      .map((one) => one.context),
  ];
  if (runs.check_runs.length === 0 && status.statuses.length === 0) {
    return { at, failed, state: null };
  }
  if (
    runs.check_runs.some((run) => run.status !== "completed") ||
    status.statuses.some((one) => one.state === "pending")
  ) {
    return { at, failed, state: "pending" };
  }
  return { at, failed, state: failed.length > 0 ? "red" : "green" };
};

/** One list or object GitHub answered, conditionally with `etag`: the answer and its ETag, or unchanged. */
const conditional = (
  at: ReadAt,
  route: string,
  params: Record<string, string | number>,
  etag: string | null
) =>
  ask(at, (signal) =>
    at.octokit
      .request(route, {
        ...params,
        request: { signal },
        ...(etag ? { headers: { "if-none-match": etag } } : {}),
      })
      .then(({ data, headers }): { data: unknown; etag: string | null } => ({
        data,
        etag: typeof headers.etag === "string" ? headers.etag : null,
      }))
      .catch((error: unknown): typeof UNCHANGED => {
        if (etag && answerOf(error).status === NOT_MODIFIED) {
          return UNCHANGED;
        }
        throw error;
      })
  );

/** The two ETags of a commit's checks read, kept as one: its check runs', then its combined status's. */
const ETAGS_JOIN = "\n";

/**
 * A commit's checks, each of its two reads conditional on the ETag kept
 * for it: unchanged when both answer 304, which costs no rate limit; else
 * the part that answered 304 is read again whole, so both are known.
 */
const readChecks = Effect.fnUntraced(function* (
  at: ReadAt,
  head: string,
  etags: string | null
) {
  const [runsTag = null, statusTag = null] =
    etags?.split(ETAGS_JOIN).map((one) => one || null) ?? [];
  const base = { owner: at.owner, repo: at.repo, ref: head };
  const runsRoute = "GET /repos/{owner}/{repo}/commits/{ref}/check-runs";
  const statusRoute = "GET /repos/{owner}/{repo}/commits/{ref}/status";
  const runsParams = { ...base, per_page: FOLLOW_PAGE };
  let runs = yield* conditional(at, runsRoute, runsParams, runsTag);
  let status = yield* conditional(at, statusRoute, base, statusTag);
  if (runs === UNCHANGED && status === UNCHANGED) {
    return { kind: "unchanged" as const };
  }
  if (runs === UNCHANGED) {
    runs = yield* conditional(at, runsRoute, runsParams, null);
  }
  if (status === UNCHANGED) {
    status = yield* conditional(at, statusRoute, base, null);
  }
  const runsRead = Schema.decodeUnknownResult(checkRunsSchema)(
    runs === UNCHANGED ? null : runs.data
  );
  const statusRead = Schema.decodeUnknownResult(statusSchema)(
    status === UNCHANGED ? null : status.data
  );
  const etag = [
    runs === UNCHANGED ? "" : (runs.etag ?? ""),
    status === UNCHANGED ? "" : (status.etag ?? ""),
  ].join(ETAGS_JOIN);
  return {
    kind: "read" as const,
    etag,
    checks: checksOf(
      Result.isSuccess(runsRead) ? runsRead.success : { check_runs: [] },
      Result.isSuccess(statusRead)
        ? statusRead.success
        : { state: "", statuses: [] }
    ),
  };
});

/** The head commit a pull request's answer names. */
const pullHead = Schema.Struct({
  head: Schema.Struct({ sha: Schema.String }),
});

/**
 * An issue's or a request's comments written or edited since `since` (`GET
 * /repos/{owner}/{repo}/issues/{issue_number}/comments`, its `since` "Only
 * show results that were last updated after the given time"), every page,
 * as the comments stream's events under the same keys.
 */
const readComments = Effect.fnUntraced(function* (
  at: ReadAt,
  number: number,
  since: number
) {
  const events: SourceEvent[] = [];
  for (let page = 1; ; page += 1) {
    const { data } = yield* ask(at, (signal) =>
      at.octokit.request(
        "GET /repos/{owner}/{repo}/issues/{issue_number}/comments",
        {
          owner: at.owner,
          repo: at.repo,
          issue_number: number,
          since: new Date(Math.max(0, since)).toISOString(),
          per_page: FOLLOW_PAGE,
          page,
          request: { signal },
        }
      )
    );
    for (const one of data) {
      events.push(...readGitHub("comment", one).events);
    }
    if (data.length < FOLLOW_PAGE) {
      return events;
    }
  }
});

/**
 * A request's reviews submitted since `since` (`GET
 * /repos/{owner}/{repo}/pulls/{pull_number}/reviews`, oldest first, every
 * page); one still pending is its author's draft, and no update.
 */
const readReviews = Effect.fnUntraced(function* (
  at: ReadAt,
  item: MirroredRef,
  pull: PullFacts,
  number: number,
  since: number
) {
  const events: SourceEvent[] = [];
  for (let page = 1; ; page += 1) {
    const { data } = yield* ask(at, (signal) =>
      at.octokit.request(
        "GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews",
        {
          owner: at.owner,
          repo: at.repo,
          pull_number: number,
          per_page: FOLLOW_PAGE,
          page,
          request: { signal },
        }
      )
    );
    for (const raw of data) {
      const review = Schema.decodeUnknownResult(reviewSchema)(raw);
      if (!Result.isSuccess(review)) {
        continue;
      }
      const submitted = Date.parse(review.success.submitted_at ?? "");
      if (review.success.state !== "PENDING" && submitted >= since) {
        events.push(reviewEvent(item, pull, review.success));
      }
    }
    if (data.length < FOLLOW_PAGE) {
      return events;
    }
  }
});

/** What a request's events carry of it beside their own fields. */
interface PullFacts {
  branch: string;
  draft: boolean;
  labels: string[];
  number: number;
  title: string;
  url: string;
}

/** A review a person submitted, as an event: `review:<id>`, its state and its words. */
const reviewEvent = (
  item: MirroredRef,
  pull: PullFacts,
  review: (typeof reviewSchema)["Type"]
): SourceEvent => ({
  item,
  source: githubSource(item.container),
  key: `review:${review.id}`,
  kind: "review.submitted",
  actor: outsideActorOf(review.user, review.author_association),
  labels: pull.labels,
  branch: pull.branch,
  url: review.html_url,
  title: pull.title,
  body: review.body ?? null,
  at: Date.parse(review.submitted_at ?? ""),
  number: pull.number,
  draft: pull.draft,
  data: { state: review.state },
});

/** A head commit's checks ending, as an event: `checks:<sha>:<state>`, the failed ones named. */
const checksEvent = (
  item: MirroredRef,
  pull: PullFacts,
  head: string,
  checks: ChecksRead & { state: "green" | "red" }
): SourceEvent => ({
  item,
  source: githubSource(item.container),
  key: `checks:${head}:${checks.state}`,
  kind: "pr.checks",
  actor: null,
  labels: pull.labels,
  branch: pull.branch,
  url: `${pull.url}/checks`,
  title: pull.title,
  body:
    checks.state === "green"
      ? "Every check passed."
      : `Failed: ${checks.failed.join(", ")}`,
  at: checks.at,
  number: pull.number,
  draft: pull.draft,
  data: { head, checks: checks.state, failed: checks.failed },
});

/** What a request's events carry of it while the mirror is all that is known of it. */
const factsOf = (item: MirroredRef, mark: FollowMark): PullFacts => ({
  branch: "",
  draft: mark.snapshot.state === "draft",
  labels: mark.snapshot.labels,
  number: Number(item.key),
  title: mark.snapshot.title,
  url: item.url ?? "",
});

/** A follow that found its item gone. */
const goneOf = (mark: FollowMark): Followed => ({
  read: GONE,
  events: [],
  head: mark.head,
  checks: mark.checks,
  checksEtag: mark.checksEtag,
  checksFailed: mark.checksFailed,
  review: mark.review,
});

/**
 * A request read whole: its revision, its head, what its events carry of
 * it, and its merge or close, comments and reviews since the mark;
 * undefined when the answer is no pull request.
 */
const readWhole = Effect.fnUntraced(function* (
  at: ReadAt,
  mark: FollowMark,
  answer: { data: unknown; etag: string | null }
) {
  const ingested = readGitHub("pull", answer.data);
  const [revision] = ingested.revisions;
  if (!revision) {
    return;
  }
  const named = Schema.decodeUnknownResult(pullHead)(answer.data);
  const pull: PullFacts = {
    branch: revision.snapshot.branch ?? "",
    draft: revision.snapshot.state === "draft",
    labels: revision.snapshot.labels,
    number: Number(at.item.key),
    title: revision.snapshot.title,
    url: at.item.url ?? "",
  };
  const since = followedFrom(mark.since);
  const events: SourceEvent[] = [
    ...(yield* withCloses(
      at.octokit,
      at.item.container,
      ingested.events.filter(
        (one) => one.kind !== "pr.opened" && one.at >= since
      ),
      at.requestMs
    )),
    ...(yield* readComments(at, pull.number, since)),
    ...(yield* readReviews(at, at.item, pull, pull.number, since)),
  ];
  return {
    events,
    head: Result.isSuccess(named) ? named.success.head.sha : mark.head,
    pull,
    read: {
      kind: "read",
      revision: { ...revision, etag: answer.etag },
    } satisfies ItemRead,
    state: revision.snapshot.state,
  };
});

/** What `mark` holds of a request's checks. */
const heldChecks = ({ checks, checksEtag, checksFailed }: FollowMark) => ({
  checks,
  checksEtag,
  checksFailed,
});

/**
 * An open request's checks on `head`, read again: their state, the names of
 * those that failed and their ETags,
 * and their end as an event when they ended (green or red) on a head or in
 * a state the mark did not hold; on a first follow, when they ended since it
 * reads from.
 */
const followChecks = Effect.fnUntraced(function* (
  at: ReadAt,
  mark: FollowMark,
  head: string,
  pull: PullFacts
) {
  const moved = head !== mark.head;
  const found = yield* readChecks(at, head, moved ? null : mark.checksEtag);
  if (found.kind === "unchanged") {
    return { ...heldChecks(mark), events: [] };
  }
  const ended = found.checks.state;
  const news =
    mark.head === null
      ? found.checks.at >= followedFrom(mark.since)
      : moved || ended !== mark.checks;
  const raised =
    (ended === "green" || ended === "red") && news
      ? [checksEvent(at.item, pull, head, { ...found.checks, state: ended })]
      : [];
  return {
    checks: ended,
    checksEtag: found.etag,
    checksFailed: found.checks.failed,
    events: raised,
  };
});

/** A request's review decision as GitHub says it now; undefined when its answer says none the hub knows. */
const readDecision = (at: ReadAt) =>
  ask(at, (signal) =>
    at.octokit.graphql<unknown>(REVIEW_QUERY, {
      owner: at.owner,
      name: at.repo,
      number: Number(at.item.key),
      request: { signal },
    })
  ).pipe(Effect.map(reviewDecisionOf));

/**
 * An open request's review decision, read again where a review could have
 * moved it: when the request read whole (a review submitted moves its
 * ETag, as {@link readReviews} counts on), or the mark holds none yet.
 * Read apart from the request, so a refusal of it keeps the mark's and
 * leaves the follow standing.
 */
const followReview = (
  at: ReadAt,
  mark: FollowMark,
  wholeRead: boolean
): Effect.Effect<ReviewDecision | null> =>
  wholeRead || mark.review === null
    ? readDecision(at).pipe(
        Effect.map((read) => read ?? mark.review),
        Effect.orElseSucceed(() => mark.review)
      )
    : Effect.succeed(mark.review);

/**
 * A pull request a session owns, followed (provider spec §2.3 `follow`):
 * the request read with its ETag, a 304 costing no rate limit, unless the
 * follow never read its head, which a 304 would leave unread. Read whole,
 * it brings its merge or close, and its comments and reviews since the
 * mirror's version (comments asked `since` it, a short overlap read again);
 * its opening, no news to its owner, is left out. Its head commit's checks are read on every follow while it is open, each of
 * their two reads conditional on its ETag; checks that ended (green or red)
 * on a head or a state the mark did not hold are an event. Its review
 * decision is read while it is open ({@link followReview}). A first follow
 * (the mark holds no head) reads from when its session opened it or took it over.
 */
const followPull = Effect.fnUntraced(function* (
  octokit: Octokit,
  item: MirroredRef,
  mark: FollowMark,
  requestMs: number
) {
  const [owner, repo] = item.container.split("/");
  const number = Number(item.key);
  if (!(owner && repo && item.kind === "pr" && Number.isInteger(number))) {
    return goneOf(mark);
  }
  const etag = mark.head === null ? null : mark.etag;
  const at: ReadAt = { etag, item, octokit, owner, repo, requestMs };
  const answer = yield* conditional(
    at,
    "GET /repos/{owner}/{repo}/pulls/{pull_number}",
    { owner, repo, pull_number: number },
    etag
  );
  const whole =
    answer === UNCHANGED ? null : yield* readWhole(at, mark, answer);
  if (whole === undefined) {
    return goneOf(mark);
  }
  const head = whole?.head ?? mark.head;
  const state = whole?.state ?? mark.snapshot.state;
  const pull = whole?.pull ?? factsOf(item, mark);
  const open = state === "open" || state === "draft";
  const checks =
    head && open
      ? yield* followChecks(at, mark, head, pull)
      : { ...heldChecks(mark), events: [] };
  const review = open
    ? yield* followReview(at, mark, whole !== null)
    : mark.review;
  const followed: Followed = {
    read: whole?.read ?? { kind: "unchanged" },
    events: [...(whole?.events ?? []), ...checks.events],
    head,
    checks: checks.checks,
    checksEtag: checks.checksEtag,
    checksFailed: checks.checksFailed,
    review,
  };
  return followed;
});

/**
 * A pull request's checks and review decision, read at once with no mark to
 * read from ({@link PullDetails}): the request for its head, then both.
 */
export const githubPullDetails: (
  octokit: Octokit,
  item: MirroredRef,
  requestMs: number
) => Effect.Effect<PullDetails, ProviderFailure> = Effect.fnUntraced(
  function* (octokit, item, requestMs) {
    const [owner = "", repo = ""] = item.container.split("/");
    const at: ReadAt = { etag: null, item, octokit, owner, repo, requestMs };
    const { data } = yield* ask(at, (signal) =>
      octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
        owner,
        repo,
        pull_number: Number(item.key),
        request: { signal },
      })
    );
    const [checks, review] = yield* Effect.all(
      [
        readChecks(at, data.head.sha, null),
        // Its refusal leaves the checks standing.
        readDecision(at).pipe(Effect.orElseSucceed(() => undefined)),
      ],
      { concurrency: "unbounded" }
    );
    const details: PullDetails = {
      checks: checks.kind === "read" ? checks.checks.state : null,
      review: review ?? null,
    };
    return details;
  }
);

/**
 * An issue a session owns or a task links, followed: read with its ETag, a 304 costing no
 * rate limit. Read whole, it brings its close and its comments since the
 * mark; its opening, no news to its owner, and its labels are left out. An
 * issue answered from another repository was transferred,
 * and is gone.
 */
const followIssue = Effect.fnUntraced(function* (
  octokit: Octokit,
  item: MirroredRef,
  mark: FollowMark,
  requestMs: number
) {
  const [owner, repo] = item.container.split("/");
  const number = Number(item.key);
  if (!(owner && repo && Number.isInteger(number))) {
    return goneOf(mark);
  }
  const at: ReadAt = { etag: mark.etag, item, octokit, owner, repo, requestMs };
  const answer = yield* conditional(
    at,
    "GET /repos/{owner}/{repo}/issues/{issue_number}",
    { owner, repo, issue_number: number },
    mark.etag
  );
  if (answer === UNCHANGED) {
    const unchanged: Followed = {
      ...goneOf(mark),
      read: { kind: "unchanged" },
    };
    return unchanged;
  }
  const { events, revisions } = readGitHub("issue", answer.data);
  const [revision] = revisions;
  if (
    revision?.item.key !== item.key ||
    revision.item.container !== item.container
  ) {
    return goneOf(mark);
  }
  const since = followedFrom(mark.since);
  const comments = yield* readComments(at, number, since);
  const followed: Followed = {
    ...goneOf(mark),
    read: { kind: "read", revision: { ...revision, etag: answer.etag } },
    events: [
      ...(yield* withCloses(
        octokit,
        item.container,
        events.filter((one) => one.kind === "issue.closed" && one.at >= since),
        requestMs
      )),
      ...comments,
    ],
  };
  return followed;
});

/** An item a session owns, followed by its kind; one of a kind no session opens is read as gone. */
const followItem: NonNullable<Items<Octokit>["follow"]> = (
  octokit,
  item,
  mark,
  requestMs
) =>
  item.kind === "issue"
    ? followIssue(octokit, item, mark, requestMs)
    : followPull(octokit, item, mark, requestMs);

/** Each kind's read; a record is no GitHub item. */
const READS: Record<
  MirroredRef["kind"],
  (at: ReadAt) => Effect.Effect<ItemRead, ProviderFailure>
> = {
  issue: readIssue,
  pr: readPull,
  run: readRun,
  discussion: readDiscussion,
  record: () => Effect.succeed(GONE),
};

/** One item read now, each request within the hub's deadline: its revision, nothing new, or gone; GitHub's refusal in its words, or no answer, its failure. */
const readItem = (
  octokit: Octokit,
  item: MirroredRef,
  etag: string | null,
  requestMs: number
): Effect.Effect<ItemRead, ProviderFailure> => {
  const [owner, repo] = item.container.split("/");
  return owner && repo
    ? READS[item.kind]({ etag, item, octokit, owner, repo, requestMs })
    : Effect.succeed(GONE);
};

/** GitHub's single-item reads. */
export const githubItems: Items<Octokit> = {
  kinds: ["issue", "pr", "discussion", "run"],
  read: readItem,
  follow: followItem,
};
