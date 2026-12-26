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
  ExternalActor,
  ItemRevision,
  MirroredRef,
  MirrorState,
  OutsideActor,
  SourceEvent,
} from "./provider";

/**
 * Who an event that happened to an item names: `by`, who did it, nobody
 * when the service does not say, and `author`, who opened the item, apart.
 */
export const doneBy = (
  author: Pick<ExternalActor, "login"> | null,
  by: OutsideActor | null = null
): Pick<SourceEvent, "actor" | "opener"> => ({
  actor: by,
  opener: author?.login ?? null,
});

/** The edge of an owned item's window read again: what a service shows a moment late, or stamps by a clock a little behind the hub's, is not missed, and the door's keys make the overlap harmless. */
const FOLLOW_OVERLAP_MS = 2 * 60_000;

/** The time an owned item's events are read from, for a follow that stands at `since`. */
export const followedFrom = (since: number): number =>
  since - FOLLOW_OVERLAP_MS;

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
        ...doneBy(snapshot.author),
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
 * that is merged or closed over a mirror that held it open, or over one that
 * held nothing (its first read) when it ended at or after `since`: what an
 * owned item raises on a forge whose items have no follow of their own
 * (provider spec §2.3 `Items.follow`). Keyed as the forges' lists key them,
 * `pr:<n>:merged` and a close at its `closedAt`, so a watch of its
 * repository and this read name one close alike; its source is named by
 * `sourceOf`.
 */
export const endedBy =
  (sourceOf: (item: MirroredRef) => string) =>
  (
    revision: ItemRevision,
    held: MirrorState | null,
    since: number
  ): SourceEvent[] => {
    const { item, snapshot, version } = revision;
    const merged = snapshot.state === "merged";
    const ended = merged || snapshot.state === "closed";
    const at = snapshot.closedAt ?? Number(version);
    const stoodOpen = held === null ? at >= since : OPEN.has(held);
    if (!(
      (item.kind === "issue" || item.kind === "pr") &&
      ended &&
      stoodOpen
    )) {
      return [];
    }
    const number = Number(item.key);
    return [
      {
        item,
        source: sourceOf(item),
        key: merged
          ? `pr:${item.key}:merged`
          : eventKeys.closed(item.kind, item.key, at),
        kind: merged ? "pr.merged" : `${item.kind}.closed`,
        ...doneBy(snapshot.author),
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
