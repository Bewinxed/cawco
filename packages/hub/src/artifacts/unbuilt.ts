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
 * once, a newer build being made or not.
 *
 * The call that made it waits for the build and answers what came of it: it
 * opened, or why its build failed, the mark left standing. A build that is
 * held after that call ended (its source fixed and read again, the hub
 * restarted under it) hands it over by itself ({@link Unbuilt.built}), and
 * one that fails then is told to its session as its stage's errors are
 * (marks.ts `errorsOwed`). A machine that is away leaves it marked, and is
 * asked again as it comes back ({@link Unbuilt.asked}).
 *
 * A page is never made or changed to show a design that isn't built: its
 * write waits for the builds and is refused with a failed one's reason
 * ({@link Unbuilt.shownBuilt}), so no page needs a mark.
 */
import { type DocMeta, docMeta, getMeta } from "@cawco/core/doc-meta";
import type { InstanceRow } from "@cawco/core/protocol";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { Effect } from "effect";
import type { ArtifactRow } from "../db/artifacts";
import type { BuildStanding } from "../stage-builds";
import { named } from "./access";
import type { ArtifactServiceDeps } from "./deps";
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

  const isMarked = (row: ArtifactRow): boolean =>
    getMeta(docs.doc(row.id), "unbuilt") !== undefined;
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

  /** Why design `row`, its build standing as `standing`, isn't the person's yet; null when it is: a toolchain that makes no build keeps its live graph, which a pick in the composer isn't drawn from. */
  const whyNot = (row: ArtifactRow, standing: BuildStanding): string | null =>
    standing.built || (standing.routeless && row.pick !== "quick")
      ? null
      : standing.why;

  /** Design `row` handed over as its create would have: opened in its maker's panel, parked in the composer, or handed up. */
  const handNow = (row: ArtifactRow): Promise<Shown> | null => {
    const owner = holder(row);
    if (!owner) {
      return null;
    }
    const maker = (row.madeBy && deps.instance(row.madeBy)) || owner;
    const inline = getMeta(docs.doc(row.id), "inline") === true;
    return ctx.handOver(
      { owner, maker, ...(inline ? { inline } : {}) },
      undefined,
      row
    );
  };

  /**
   * `hand`, what puts design `row` before the person or the session it goes
   * up to, run once its build is held: at once where it is. Until then it is
   * marked, and `ready` (its stage's own draw, which warms the live graph a
   * panel opens) is waited on beside the build. A build that fails hands
   * nothing over, and says why.
   */
  const onceBuilt = async <T>(
    row: ArtifactRow,
    hand: () => Promise<T>,
    ready?: () => Promise<unknown>
  ): Promise<T | { opened: false; started: true; why: string }> => {
    if (deps.buildStands(row.id)) {
      unmark(row);
      return await hand();
    }
    mark(row, {});
    waited.set(row.id, (waited.get(row.id) ?? 0) + 1);
    try {
      const [standing] = await Promise.all([
        deps.buildStanding(row.id, "it waits to be shown"),
        // Its own caller hears what it threw.
        ready?.().catch(() => undefined),
      ]);
      const why = whyNot(row, standing);
      if (why !== null) {
        mark(row, { why, heard: true });
        return {
          opened: false,
          started: true,
          why: artifactToolWords.unbuilt(why),
        };
      }
      unmark(row);
      return await hand();
    } finally {
      const left = (waited.get(row.id) ?? 1) - 1;
      if (left > 0) {
        waited.set(row.id, left);
      } else {
        waited.delete(row.id);
      }
    }
  };

  /** Design `row`, its build in, handed over where it is marked still and no call waits to. */
  const handLater = (row: ArtifactRow): void => {
    if (waited.has(row.id) || !unmark(row)) {
      return;
    }
    deps.lifetime.fork(
      "a design handed over as its build came",
      Effect.promise(async () => {
        await handNow(row);
      })
    );
  };

  return {
    onceBuilt,

    /** Whether design `row` waits for its build. */
    isMarked,

    /** Design `row`, changed: handed over as a new one where it never was, else `again` run, once its build is held ({@link onceBuilt}). */
    changedOnceBuilt: async (
      row: ArtifactRow,
      again: () => Promise<unknown>
    ): Promise<string | null> => {
      const first = isMarked(row);
      const shown = await onceBuilt(row, async () => {
        await (first ? handNow(row) : again());
        return null;
      });
      return shown?.why ?? null;
    },

    /** The build of artifact `id` moved (stage-builds.ts `moved`). */
    built: (id: string): void => {
      const row = db.get(id);
      if (row && isMarked(row) && deps.buildStands(id)) {
        handLater(row);
      }
    },

    /**
     * Each marked design among `ids`, whose machine or workspace came or
     * went (server.ts `previewsMoved`), asked its build again: the call that
     * waited on it went with the hub or the machine. One whose machine is
     * away stays marked; one whose build fails is told to its session, once
     * a reason.
     */
    asked: (ids: ReadonlySet<string>): void => {
      // A marked design may wait on him (needs.ts `mayWait`), so these rows hold every one.
      for (const row of db.mayWait()) {
        if (!(ids.has(row.id) && isMarked(row)) || waited.has(row.id)) {
          continue;
        }
        deps.lifetime.fork(
          "a design's build asked again",
          Effect.promise(async () => {
            const standing = await deps.buildStanding(row.id, "it was waiting");
            const why = whyNot(row, standing);
            const now = db.get(row.id);
            if (!now) {
              return;
            }
            if (why === null) {
              handLater(now);
              return;
            }
            const known = getMeta(docs.doc(row.id), "unbuilt");
            const away = !standing.built && standing.away === true;
            if (known && known.why !== why && !away) {
              mark(now, { why });
              ctx.marked(row.id);
            }
          })
        );
      }
    },

    /** Why `designs` can't all be shown from their builds, once each is known: a line per design; none when they can. */
    shownBuilt: async (designs: readonly DesignShown[]): Promise<string[]> => {
      const problems = await Promise.all(
        designs.map(async ({ row, stories }) => {
          const standing = await deps.buildStanding(
            row.id,
            "a page shows it",
            stories
          );
          return standing.built
            ? []
            : [artifactToolWords.mediaUnbuilt(named(row), standing.why)];
        })
      );
      return problems.flat();
    },
  };
};
