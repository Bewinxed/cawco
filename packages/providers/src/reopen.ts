/**
 * A reopen, read off a revision (provider spec §2.3 `Ingest.moved`): no
 * forge keeps a list that says it whole, so a revision that opens an issue
 * or pull request the mirror held closed is its reopen, keyed with the
 * revision's version (`issue:<n>:reopened@<updated ms>`). The mirror moves
 * once, so a poll and a webhook of one reopen raise it once. GitHub's,
 * GitLab's and Gitea's ingest all say it here.
 */
import { eventKeys } from "./event-keys";
import type {
  ItemRevision,
  MirroredRef,
  MirrorState,
  SourceEvent,
} from "./provider";

/** The states a reopen moves an item out of. */
const SHUT: ReadonlySet<MirrorState> = new Set(["closed", "canceled"]);
/** The states a reopen moves it into. */
const OPEN: ReadonlySet<MirrorState> = new Set(["open", "draft"]);

/**
 * A provider's `moved`: `issue.reopened` or `pr.reopened` when the
 * revision is open over a mirror that held it closed, its source named by
 * `sourceOf` (what an event route matches of the item's container).
 */
export const reopenedBy =
  (sourceOf: (item: MirroredRef) => string) =>
  (revision: ItemRevision, held: MirrorState | null): SourceEvent[] => {
    const { item, snapshot, version } = revision;
    if (
      !(item.kind === "issue" || item.kind === "pr") ||
      held === null ||
      !SHUT.has(held) ||
      snapshot.state === null ||
      !OPEN.has(snapshot.state)
    ) {
      return [];
    }
    const number = Number(item.key);
    return [
      {
        item,
        source: sourceOf(item),
        key: eventKeys.reopened(item.kind, item.key, version),
        kind: `${item.kind}.reopened`,
        actor: snapshot.author && { ...snapshot.author, unvouched: null },
        labels: snapshot.labels,
        branch: snapshot.branch ?? null,
        url: item.url,
        title: snapshot.title,
        body: snapshot.body ?? null,
        at: Number(version),
        ...(Number.isInteger(number) ? { number } : {}),
        ...(item.kind === "pr" ? { draft: snapshot.state === "draft" } : {}),
      },
    ];
  };

/**
 * An issue's close, or a pull request's merge or close, read off a revision
 * that is merged or closed over a mirror that held it open: what an owned
 * item raises on a forge whose items have no follow of their own (provider
 * spec §2.3 `Items.follow`). Keyed as the forges' lists key them,
 * `pr:<n>:merged` and a close at its `closedAt`, so a watch of its
 * repository and this read name one close alike; its source is named by
 * `sourceOf`.
 */
export const endedBy =
  (sourceOf: (item: MirroredRef) => string) =>
  (revision: ItemRevision, held: MirrorState | null): SourceEvent[] => {
    const { item, snapshot, version } = revision;
    const ended = snapshot.state === "merged" || snapshot.state === "closed";
    if (
      !(item.kind === "issue" || item.kind === "pr") ||
      held === null ||
      !OPEN.has(held) ||
      !ended
    ) {
      return [];
    }
    const number = Number(item.key);
    const merged = snapshot.state === "merged";
    const at = merged
      ? Number(version)
      : (snapshot.closedAt ?? Number(version));
    return [
      {
        item,
        source: sourceOf(item),
        key: merged
          ? `pr:${item.key}:merged`
          : eventKeys.closed(item.kind, item.key, at),
        kind: merged ? "pr.merged" : `${item.kind}.closed`,
        actor: snapshot.author && { ...snapshot.author, unvouched: null },
        labels: snapshot.labels,
        branch: snapshot.branch ?? null,
        url: item.url,
        title: snapshot.title,
        body: snapshot.body ?? null,
        at,
        ...(Number.isInteger(number) ? { number } : {}),
      },
    ];
  };
