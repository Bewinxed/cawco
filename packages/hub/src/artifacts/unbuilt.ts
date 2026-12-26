/**
 * A design graph is the person's once its build is held (hub
 * stage-builds.ts): a pick between its directions, a decision page and a
 * reply's block all draw it from that build, and a person who meets one
 * before it is made watches it compile. So one with none that shows all its
 * graph names is marked (`meta.unbuilt`) as it is placed, which every rule
 * of what is put to him reads as it reads one handed up unopened (facts.ts
 * `handed`): no panel opens it, Needs you and its push don't count it, no
 * composer parks it, and the session it goes up to isn't told of it. The
 * mark goes as the build is held, and the design is handed over then
 * ({@link Unbuilt.onceBuilt}). One whose build is held is handed over at
 * once, a newer build being made or not. A quick pick and a design made for
 * a reply are drawn from that build itself, so they wait too for the
 * stories they show to be read at rest (stage-builds.ts `read`), which says
 * the size each stands at and how it is drawn.
 *
 * The call that made it waits for the build and answers what came of it: it
 * opened, or why its build failed, the mark left standing. A build that is
 * held after that call ended (its source fixed and read again, the hub
 * restarted under it) hands it over by itself ({@link Unbuilt.built}), and
 * one that fails then is told to its session as its stage's errors are
 * (marks.ts `errorsOwed`). A machine that is away leaves it marked, and is
 * asked again as it comes back ({@link Unbuilt.asked}); so does a build that
 * never got to its code, which is tried again by itself (stage-builds.ts
 * `tryAgain`), and its session is woken for neither.
 *
 * A page is never made or changed to show a design that isn't built: its
 * write waits for the builds, and the read of each story its Previews name,
 * and is refused with a failed one's reason
 * ({@link Unbuilt.shownBuilt}), so no page needs a mark.
 */
import { type DocMeta, docMeta, getMeta } from "@cawco/core/doc-meta";
import type { InstanceRow } from "@cawco/core/protocol";
import { fileStoryRef } from "@cawco/core/stage";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { Effect } from "effect";
import type { ArtifactRow } from "../db/artifacts";
import type { BuildStanding, BuildView } from "../stage-builds";
import { named } from "./access";
import type { ArtifactServiceDeps } from "./deps";
import { sheetOf } from "./served";
import type { createVersions } from "./versions";

type HandOver = ReturnType<typeof createVersions>["handOver"];
/** What a show answers, as every way of putting an artifact before the person does. */
type Shown = Awaited<ReturnType<HandOver>>;

/** A design a page or a reply shows, and the stories it names of it (none: every one). */
interface DesignShown {
  row: ArtifactRow;
  stories: readonly string[];
}

export interface UnbuiltContext {
  db: ArtifactServiceDeps["db"];
  deps: ArtifactServiceDeps;
  docs: ArtifactServiceDeps["docs"];
  handOver: HandOver;
  holder: (row: ArtifactRow) => InstanceRow | undefined;
  /** Artifact `id` owes its session something: told once it is quiet (marks.ts `marked`). */
  marked: (id: string) => void;
}

export const createUnbuilt = (ctx: UnbuiltContext) => {
  const { db, deps, docs, holder } = ctx;
  /** The designs a call is waiting on the build of, with how many are: that call hands each over itself. */
  const waited = new Map<string, number>();

  const markOf = (row: ArtifactRow) => getMeta(docs.doc(row.id), "unbuilt");
  const isMarked = (row: ArtifactRow): boolean => markOf(row) !== undefined;
  const mark = (row: ArtifactRow, said: DocMeta["unbuilt"]): void => {
    docs.transact(row.id, "hub", (doc) => {
      docMeta(doc).set("unbuilt", said);
    });
  };
  /** The mark taken off; whether it stood, so one caller alone hands it over. */
  const unmark = (row: ArtifactRow): boolean => {
    const stood = isMarked(row);
    if (stood) {
      docs.transact(row.id, "hub", (doc) => docMeta(doc).delete("unbuilt"));
    }
    return stood;
  };

  /** Whether design `row` was made for a block of its maker's reply: as its hand-over keeps it, or its mark until then. */
  const isInline = (row: ArtifactRow): boolean =>
    getMeta(docs.doc(row.id), "inline") === true ||
    markOf(row)?.inline === true;

  /**
   * What the first view of design `row` needs of its build: a quick pick in
   * the composer and a block of a reply (`inline`) draw it as a page does,
   * so the stories its graph names are read first (stage-builds.ts `read`);
   * a panel opens its live graph, which waits for the build alone.
   */
  const viewOf = (row: ArtifactRow, inline: boolean): BuildView => ({
    read: inline || row.pick === "quick",
    stories: Object.entries(sheetOf(row)?.spec.named ?? {}).flatMap(
      ([file, own]) => own.map((story) => fileStoryRef(file, story))
    ),
  });

  /** Why a design whose build stands as `standing` isn't the person's yet; null when it is. */
  const whyNot = (standing: BuildStanding): string | null =>
    standing.built ? null : standing.why;

  /** Design `row` handed over as its create would have: opened in its maker's panel, parked in the composer, kept for its reply (`inline`), or handed up. */
  const handNow = (
    row: ArtifactRow,
    inline: boolean
  ): Promise<Shown> | null => {
    const owner = holder(row);
    if (!owner) {
      return null;
    }
    const maker = (row.madeBy && deps.instance(row.madeBy)) || owner;
    return ctx.handOver(
      { owner, maker, ...(inline ? { inline } : {}) },
      undefined,
      row
    );
  };

  /** `work`, which waits on design `row`'s build and hands it over itself: no other hand-over of it starts meanwhile. */
  const waitedOn = async <T>(
    { id }: ArtifactRow,
    work: () => Promise<T>
  ): Promise<T> => {
    waited.set(id, (waited.get(id) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const left = (waited.get(id) ?? 1) - 1;
      if (left > 0) {
        waited.set(id, left);
      } else {
        waited.delete(id);
      }
    }
  };

  /**
   * `hand`, what puts design `row` before the person or the session it goes
   * up to, run once its build does for its first view ({@link viewOf}): at
   * once where it does. Until then it is marked, and `ready` (its stage's
   * own draw, which warms the live graph a panel opens) is waited on beside
   * the build. A build that fails hands nothing over, and says why.
   */
  const onceBuilt = <T>(
    row: ArtifactRow,
    hand: () => Promise<T>,
    {
      inline = isInline(row),
      ready,
    }: { inline?: boolean; ready?: () => Promise<unknown> } = {}
  ): Promise<T | { opened: false; started: true; why: string }> => {
    const view = viewOf(row, inline);
    if (deps.buildShows(row.id, view)) {
      unmark(row);
      return hand();
    }
    const kept = inline ? { inline } : {};
    mark(row, kept);
    return waitedOn(row, async () => {
      const [standing] = await Promise.all([
        deps.buildStanding(row.id, "it waits to be shown", view),
        // Its own caller hears what it threw.
        ready?.().catch(() => undefined),
      ]);
      const why = whyNot(standing);
      if (why !== null) {
        if (!standing.built && standing.unstarted) {
          return {
            opened: false,
            started: true,
            why: artifactToolWords.unstarted(why),
          };
        }
        mark(row, { ...kept, why, heard: true });
        return {
          opened: false,
          started: true,
          why: artifactToolWords.unbuilt(why),
        };
      }
      unmark(row);
      return await hand();
    });
  };

  /**
   * Design `row` as its build came to stand with no call waiting on it:
   * handed over, or, once a reason, its build's failure told to its session.
   * One whose machine is away stays marked.
   */
  const settle = async (
    row: ArtifactRow,
    inline: boolean,
    standing: BuildStanding
  ): Promise<void> => {
    const why = whyNot(standing);
    if (why === null) {
      unmark(row);
      await handNow(row, inline);
      return;
    }
    // Nothing its session can mend: a machine that comes back is asked again, and a build that never began is tried again by itself.
    const isWaiting = !standing.built && (standing.away || standing.unstarted);
    if (!isWaiting && markOf(row)?.why !== why) {
      mark(row, { ...(inline ? { inline } : {}), why });
      ctx.marked(row.id);
    }
  };

  /** Design `row`, marked, waited on here and settled ({@link settle}), unless a call waits on it already. */
  const waitLater = (row: ArtifactRow): void => {
    if (waited.has(row.id)) {
      return;
    }
    deps.lifetime.fork(
      "a design handed over as its build comes",
      Effect.promise(() =>
        waitedOn(row, async () => {
          const inline = isInline(row);
          const standing = await deps.buildStanding(
            row.id,
            "it was waiting",
            viewOf(row, inline)
          );
          const now = db.get(row.id);
          if (now && isMarked(now)) {
            await settle(now, inline, standing);
          }
        })
      )
    );
  };

  return {
    /** How design `row`'s build stands for the composer, where its pick is drawn from it. */
    asQuick: (row: ArtifactRow): Promise<BuildStanding> =>
      deps.buildStanding(
        row.id,
        "its pick goes to the composer",
        viewOf(row, true)
      ),

    onceBuilt,

    /** Design `row`, changed: handed over as a new one where it never was, else `again` run, once its build does ({@link onceBuilt}). */
    changedOnceBuilt: async (
      row: ArtifactRow,
      again: () => Promise<unknown>
    ): Promise<string | null> => {
      const first = isMarked(row);
      const inline = isInline(row);
      const shown = await onceBuilt(row, async () => {
        await (first ? handNow(row, inline) : again());
        return null;
      });
      return shown?.why ?? null;
    },

    /** The build of artifact `id` moved (stage-builds.ts `moved`): one marked is handed over once it is held. */
    built: (id: string): void => {
      const row = db.get(id);
      if (row && isMarked(row) && deps.buildShows(id, {})) {
        waitLater(row);
      }
    },

    /**
     * Each marked design among `ids`, whose machine or workspace came or
     * went (server.ts `previewsMoved`), waited on again: the call that
     * waited on it went with the hub or the machine.
     */
    asked: (ids: ReadonlySet<string>): void => {
      // A marked design may wait on him (needs.ts `mayWait`), so these rows hold every one.
      for (const row of db.mayWait()) {
        if (ids.has(row.id) && isMarked(row)) {
          waitLater(row);
        }
      }
    },

    /** Why `designs` can't all be shown from their builds, once each is known and the stories they are shown by are read: a line per design; none when they can. */
    shownBuilt: async (designs: readonly DesignShown[]): Promise<string[]> => {
      const problems = await Promise.all(
        designs.map(async ({ row, stories }) => {
          const standing = await deps.buildStanding(row.id, "a page shows it", {
            read: true,
            stories,
          });
          return standing.built
            ? []
            : [artifactToolWords.mediaUnbuilt(named(row), standing.why)];
        })
      );
      return [...new Set(problems.flat())];
    },
  };
};
