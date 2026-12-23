/**
 * Gitea's writes (provider spec §2.3 `Writes`): an issue, a
 * comment on an issue or a pull request (one numbering for both, a pull
 * request's conversation its issue's), and a pull request opened, through
 * gitea-mcp's tools (gitea/client.ts). They are made only through the hub's
 * write door (hub writes.ts), on a session's machine with tea's login.
 * gitea-mcp's tools listed search no issues, so no marked issue is found.
 */
import { Effect, Option, Predicate, Result, Schema } from "effect";
import { eventKeys } from "../event-keys";
import type { ItemRef, WriteOp, Writes } from "../provider";
import { writesOf, writtenIssue } from "../provider-writes";
import { quote } from "../quote";
import { refusedWith } from "../read-stop";
import {
  type GiteaAnswer,
  GiteaAnswerLost,
  type GiteaClient,
  repoArgs,
} from "./client";
import { gitea } from "./descriptor";

/** What a gitea-mcp tool's answer is read for: an object naming its page, at its top or one level down, and a pull request's state. */
const Answered = Schema.Record(Schema.String, Schema.Unknown);

/** A tool's answer as text, or its failure in its words. */
const answerText = (answer: GiteaAnswer, tool: string) => {
  const said = answer.content
    .map((part) => ("text" in part && part.type === "text" ? part.text : ""))
    .join("\n")
    .trim();
  return answer.isError
    ? Effect.fail(refusedWith(`gitea-mcp's ${tool}: ${said || "failed"}`))
    : Effect.succeed(said);
};

/** An answer's JSON object; undefined when it is none. */
const objectOf = (text: string): Record<string, unknown> | undefined => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return;
  }
  const read = Schema.decodeUnknownResult(Answered)(parsed);
  return Result.isSuccess(read) ? read.success : undefined;
};

/**
 * The fields an answer names its page in: `html_url` in a whole item
 * (gitea-mcp's `slimIssue`, `slimPullRequest` and `slimComment`; its writes'
 * answers up to v1.14.0), `url` in a write's short answer
 * (`issueWriteResult` and `pullWriteResult`, on its main since f84ba96).
 */
const PAGE_FIELDS = ["html_url", "url"] as const;

/** The page an object names that reads as a Gitea item's, and the item. */
const pageIn = (value: unknown): { item: ItemRef; url: string } | undefined => {
  for (const field of PAGE_FIELDS) {
    const url = Predicate.hasProperty(value, field) ? value[field] : undefined;
    if (typeof url !== "string" || !URL.canParse(url)) {
      continue;
    }
    const item = gitea.itemOfUrl(new URL(url));
    if (item) {
      return { item, url };
    }
  }
};

/** The page an answer names, at its top or one level down. */
const pageOf = (text: string) => {
  const read = objectOf(text);
  if (!read) {
    return;
  }
  return (
    pageIn(read) ??
    Object.values(read)
      .map(pageIn)
      .find((each) => each !== undefined)
  );
};

/** One tool's answer, as text, through the client. */
const call = (
  client: GiteaClient,
  tool: string,
  args: Record<string, unknown>
) =>
  Effect.tryPromise({
    try: () => client.call(tool, args),
    catch: (error) =>
      refusedWith(
        `gitea-mcp's ${tool} failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof GiteaAnswerLost ? "unsure" : "unreachable"
      ),
  });

/** A tool that reads, called: a lost answer of it made nothing. */
const reads = (
  client: GiteaClient,
  tool: string,
  args: Record<string, unknown>
) =>
  call(client, tool, args).pipe(
    Effect.mapError((failure) => refusedWith(failure.words, "unreachable"))
  );

/** The item a write's answer names; `unsure` when it names none that reads, since the tool did not fail. */
const madeAt = (text: string, tool: string) => {
  const page = pageOf(text);
  return page
    ? Effect.succeed(page)
    : Effect.fail(
        refusedWith(
          `gitea-mcp's ${tool} answered without a page CawCo can read: “${quote(text)}”.`,
          "unsure"
        )
      );
};

/** What a written issue's answer is read for (gitea-mcp's `slimIssue`). */
const AnsweredIssue = Schema.Struct({
  closed_at: Schema.optional(Schema.NullOr(Schema.String)),
  created_at: Schema.String,
  id: Schema.Number,
  labels: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  number: Schema.Number,
  state: Schema.String,
  title: Schema.String,
  updated_at: Schema.String,
});

/** An answer as a whole issue; undefined for a write's short answer. */
const wholeOf = (text: string) =>
  Option.getOrUndefined(
    Schema.decodeUnknownOption(AnsweredIssue)(objectOf(text))
  );

/** Issue `number` of `path`, read whole. */
const readIssue = (client: GiteaClient, path: string, number: number) =>
  reads(client, "issue_read", {
    method: "get",
    ...repoArgs(path),
    issue_number: number,
  }).pipe(
    Effect.flatMap((answer) => answerText(answer, "issue_read")),
    Effect.map(wholeOf)
  );

/**
 * An issue a write answered, as its ref, its revision, and the events the
 * write itself caused (event-keys.ts): its opening when it made it, its
 * close at the `closed_at` it set, its reopen at the version it left, and
 * each label it put on. A short answer names the issue alone, so the issue
 * is read; one that can't be read was written all the same, and says only
 * what the answer did.
 */
const answeredIssue = Effect.fnUntraced(function* (
  client: GiteaClient,
  path: string,
  text: string,
  op: Extract<WriteOp, { op: "issue.create" | "issue.update" }>,
  before: readonly string[] = []
) {
  const { item } = yield* madeAt(text, "issue_write");
  const issue =
    wholeOf(text) ??
    (yield* readIssue(client, path, Number(item.key)).pipe(
      Effect.catch(() => Effect.succeed(undefined))
    ));
  if (!issue) {
    return {
      item,
      events:
        op.op === "issue.create" ? [eventKeys.opened("issue", item.key)] : [],
    };
  }
  return writtenIssue(
    item,
    issue,
    { labels: issue.labels ?? [], body: op.body ?? null },
    op,
    before
  );
});

/** Gitea's own word for a state token. */
const stateOf = (token: string): "open" | "closed" =>
  token === "open" ? "open" : "closed";

export const giteaWrites: Writes<GiteaClient> = writesOf("Gitea", {
  "issue.create": (client, path, op) =>
    Effect.gen(function* () {
      const text = yield* answerText(
        yield* call(client, "issue_write", {
          method: "create",
          ...repoArgs(path),
          title: op.title,
          body: op.body,
          ...(op.labels === undefined ? {} : { labels: [...op.labels] }),
        }),
        "issue_write"
      );
      // A new issue is open; one asked closed is closed after.
      if (op.stateToken === undefined || op.stateToken === "open") {
        return yield* answeredIssue(client, path, text, op);
      }
      const { item } = yield* madeAt(text, "issue_write");
      const closed = yield* call(client, "issue_write", {
        method: "update",
        ...repoArgs(path),
        issue_number: Number(item.key),
        state: "closed",
      }).pipe(
        Effect.flatMap((answer) => answerText(answer, "issue_write")),
        // Made and not closed: it is answered as it stands, open.
        Effect.catch(() => Effect.succeed(text))
      );
      return yield* answeredIssue(client, path, closed, op);
    }),

  "issue.update": (client, path, op) =>
    Effect.gen(function* () {
      const number = Number(op.key);
      // The labels it had, read first when the write sets labels: the
      // events it causes are those of the labels it adds.
      const before: string[] = [];
      if (op.labels !== undefined) {
        before.push(
          ...((yield* readIssue(client, path, number))?.labels ?? [])
        );
      }
      // Labels next: the update's answer then holds them as they end.
      if (op.labels !== undefined) {
        yield* answerText(
          yield* call(client, "issue_write", {
            method: "replace_labels",
            ...repoArgs(path),
            issue_number: number,
            labels: [...op.labels],
          }),
          "issue_write"
        );
      }
      const text = yield* answerText(
        yield* call(client, "issue_write", {
          method: "update",
          ...repoArgs(path),
          issue_number: number,
          ...(op.title === undefined ? {} : { title: op.title }),
          ...(op.body === undefined ? {} : { body: op.body }),
          ...(op.stateToken === undefined
            ? {}
            : { state: stateOf(op.stateToken) }),
        }),
        "issue_write"
      );
      return yield* answeredIssue(client, path, text, op, before);
    }),

  "issue.find-marked": () =>
    Effect.fail(
      refusedWith(
        "CawCo finds no issue by its text on Gitea, so it files usability feedback on GitHub or GitLab only."
      )
    ),

  "change-request.open": (client, path, op) =>
    Effect.gen(function* () {
      // The open one for these branches, when there is one: an answer that
      // is no error is it; a refusal, none ("get_by_branches"). Gitea's
      // lookup answers its latest, closed or not.
      const found = yield* reads(client, "pull_request_read", {
        method: "get_by_branches",
        ...repoArgs(path),
        base: op.base,
        head: op.head,
      });
      if (!found.isError) {
        const text = yield* answerText(found, "pull_request_read");
        const page = pageOf(text);
        if (page && objectOf(text)?.state === "open") {
          return { item: page.item, existing: true };
        }
      }
      const made = yield* answerText(
        yield* call(client, "pull_request_write", {
          method: "create",
          ...repoArgs(path),
          base: op.base,
          head: op.head,
          title: op.title,
          body: op.body,
        }),
        "pull_request_write"
      );
      const { item: opened } = yield* madeAt(made, "pull_request_write");
      return {
        item: opened,
        existing: false,
        events: [eventKeys.opened("pr", opened.key)],
      };
    }),

  "comment.create": (client, path, op) =>
    Effect.gen(function* () {
      const text = yield* answerText(
        yield* call(client, "issue_write", {
          method: "add_comment",
          ...repoArgs(path),
          issue_number: Number(op.on.key),
          body: op.body,
        }),
        "issue_write"
      );
      const { item, url } = yield* madeAt(text, "issue_write");
      const answered = objectOf(text);
      const id =
        typeof answered?.id === "number"
          ? String(answered.id)
          : gitea.commentOfUrl(new URL(url));
      if (!id) {
        return yield* refusedWith(
          `gitea-mcp's issue_write answered without the comment's id: “${quote(text)}”.`,
          "unsure"
        );
      }
      const at = Date.parse(String(answered?.created_at ?? ""));
      return {
        item,
        comment: { id, url, at: Number.isNaN(at) ? Date.now() : at },
      };
    }),
});
