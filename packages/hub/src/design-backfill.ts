/**
 * The designs the hub holds no graph of, each built once behind everything
 * else, so a person who opens one finds it drawn: those made before a build
 * held what its design graph is drawn from (core stage-build.ts
 * `BuiltCanvas`), or before the hub built designs at all. A design made or
 * worked on since is built as its agent works (stage-builds.ts).
 *
 * One at a time, those waiting on the person first and then the newest. Each
 * is asked of its machine as `quiet`: nothing begins while the machine's
 * cores are all at work, and what does runs at its lowest priority, so
 * people's work and agents' checks go ahead of it. A workspace that retired
 * is cut again at its last version for its build, as an open of it would
 * (design-revive.ts), and retires again after.
 *
 * What came of one that can't be built is kept ({@link unbuildable}): its
 * code doesn't build any more, tried twice, or its version can't be cut
 * again. It is not tried again, by this nor by a view of it, which says so
 * instead; its agent working on it builds it as any other. One whose
 * toolchain makes no build keeps its live stage. A design that has
 * a graph is done, so a hub started again goes on with the rest.
 */
import { shortId } from "@cawco/core/short-id";
import { previewWords } from "@cawco/core/words/preview";
import type { ArtifactRow } from "./db/artifacts";
import type { HubLifetimeShape } from "./lifetime";
import type { RevivedAnswer } from "./preview-server/wire";
import type { BuildRan } from "./stage-builds";
import { keepUnbuildable, unbuildable } from "./stage-builds-kept";

/** How long after the hub starts the first is asked. Our call: past the hub's own start and what its machines ask of it as they come back. */
const FIRST_MS = 5 * 60_000;
/** How long between one and the next, and before a busy machine is asked again. Our call. */
const NEXT_MS = 5000;
const BUSY_MS = 60_000;
/** How long after a pass that left some waiting (their machine away) the next one runs. Our call. */
const PASS_MS = 60 * 60_000;
/** How many times a design's code is tried: a first failure may be the network's, as an install's is. */
const TRIES = 2;

export interface DesignBackfillDeps {
  /** Artifact `id` built as `quiet` (stage-builds.ts). */
  build: (id: string) => Promise<BuildRan>;
  /** Whether machine `machineId` is connected. */
  connected: (machineId: string) => boolean;
  lifetime: HubLifetimeShape;
  /** Whether artifact `id`'s workspace retired. */
  retired: (row: ArtifactRow) => boolean;
  /** A design whose workspace went, brought back (design-revive.ts). */
  revive: (row: ArtifactRow) => Promise<RevivedAnswer>;
  /** Artifact `id` as it stands now; none once it is gone. */
  row: (id: string) => ArtifactRow | undefined;
  /** Every design the hub holds no graph of, in the order they are built. */
  waiting: () => ArtifactRow[];
}

/** What one design's turn came to: built or never to be (`done`), its machine away (`later`), or the machine at work (`busy`). */
type Turn = "busy" | "done" | "later";

export const createDesignBackfill = (deps: DesignBackfillDeps): void => {
  const { lifetime } = deps;

  const turnOf = async (id: string): Promise<Turn> => {
    const row = deps.row(id);
    if (!row || unbuildable(id) !== null) {
      return "done";
    }
    if (!(row.machineId && deps.connected(row.machineId))) {
      return "later";
    }
    if (deps.retired(row)) {
      const back = await deps.revive(row);
      if (!back.ok) {
        if (back.down === "machine") {
          return "later";
        }
        keepUnbuildable(id, { why: back.why ?? previewWords.goneLine });
        return "done";
      }
    }
    let why: string | null = null;
    for (let tried = 0; tried < TRIES; tried += 1) {
      const ran = await deps.build(id);
      if (ran.busy) {
        return "busy";
      }
      if (ran.away) {
        return "later";
      }
      if (ran.fault === null) {
        return "done";
      }
      if (ran.routeless) {
        keepUnbuildable(id, { routeless: true });
        return "done";
      }
      why = ran.fault;
    }
    console.info(
      `[design backfill] ${shortId(id)} doesn't build, so it stays as it is: ${why}`
    );
    keepUnbuildable(id, { why: previewWords.goneWhy.unbuildable });
    return "done";
  };

  /** One pass over every design waiting; whether some wait on still. */
  const pass = async (): Promise<boolean> => {
    const waiting = deps.waiting();
    if (waiting.length > 0) {
      console.info(`[design backfill] ${waiting.length} design(s) to build`);
    }
    let left = false;
    for (const { id } of waiting) {
      let turn = await turnOf(id);
      while (turn === "busy") {
        await lifetime.sleep(BUSY_MS);
        turn = await turnOf(id);
      }
      left ||= turn === "later";
      await lifetime.sleep(NEXT_MS);
    }
    return left;
  };

  const passes = async (): Promise<void> => {
    while (await pass()) {
      await lifetime.sleep(PASS_MS);
    }
  };
  lifetime.after("designs built behind the rest", FIRST_MS, () => {
    passes().catch((error: unknown) => {
      console.error("[design backfill] stopped:", error);
    });
  });
};
