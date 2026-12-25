/**
 * The designs the hub holds no graph of, each built once behind everything
 * else, so a person who opens one finds it drawn: those made before a build
 * held what its design graph is drawn from (core stage-build.ts
 * `BuiltCanvas`), or before the hub built designs at all. A design made or
 * worked on since is built as its agent works (stage-builds.ts).
 *
 * One at a time, those waiting on the person first and then the newest. Each
 * is asked of its machine as `quiet`: it takes its turn in the machine's
 * heavy-work line, as a check does (core heavy-slots.ts), and runs at the
 * lowest priority. A person or an agent who wants one sooner has it built at
 * once, ahead of the line. A workspace that retired
 * is cut again at its last version for its build, as an open of it would
 * (design-revive.ts), and retires again after.
 *
 * What came of one that can't be built is kept ({@link unbuildable}): its
 * code doesn't build any more, tried in three passes, or its version can't be cut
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
/** How long between one and the next, so a run of designs that need nothing leaves the hub its other work. Our call. */
const NEXT_MS = 1000;
/** How long after a pass that left some waiting (their machine away, or a first failure) the next one runs. Our call. */
const PASS_MS = 30 * 60_000;
/** How many passes try a design that fails: one failure may be the network's, as an install's is, or a machine's too busy to start its stage in time, and says nothing of its code. */
const TRIES = 3;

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

/** What one design's turn came to: built or never to be (`done`), its machine away or a first failure (`later`), or no turn in its machine's line yet (`busy`). */
type Turn = "busy" | "done" | "later";

export const createDesignBackfill = (deps: DesignBackfillDeps): void => {
  const { lifetime } = deps;
  /** How often each design failed so far. */
  const failures = new Map<string, number>();

  /** Design `row`'s workspace, one that retired cut again: what its turn came to where it can't be, null where it stands. */
  const standing = async (row: ArtifactRow): Promise<Turn | null> => {
    if (!deps.retired(row)) {
      return null;
    }
    const back = await deps.revive(row);
    if (back.ok) {
      return null;
    }
    if (back.down === "machine") {
      return "later";
    }
    keepUnbuildable(row.id, { why: back.why ?? previewWords.goneLine });
    return "done";
  };

  /** Design `id` built; one that failed waits for the next pass, and is kept as what can't be at its {@link TRIES}th failure. */
  const built = async (id: string): Promise<Turn> => {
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
    const failed = (failures.get(id) ?? 0) + 1;
    failures.set(id, failed);
    if (failed < TRIES) {
      return "later";
    }
    console.info(
      `[design backfill] ${shortId(id)} doesn't build, so it stays as it is: ${ran.fault}`
    );
    keepUnbuildable(id, { why: previewWords.goneWhy.unbuildable });
    return "done";
  };

  const turnOf = async (id: string): Promise<Turn> => {
    const row = deps.row(id);
    if (!row || unbuildable(id) !== null) {
      return "done";
    }
    if (!(row.machineId && deps.connected(row.machineId))) {
      return "later";
    }
    return (await standing(row)) ?? (await built(id));
  };

  /** One pass over every design waiting, the first in line read anew each time, so one that begins to wait on the person is next; whether some wait on still. */
  const pass = async (): Promise<boolean> => {
    const many = deps.waiting().length;
    if (many > 0) {
      console.info(`[design backfill] ${many} design(s) to build`);
    }
    const later = new Set<string>();
    const done = new Set<string>();
    const next = () =>
      deps.waiting().find(({ id }) => !(later.has(id) || done.has(id)));
    for (let row = next(); row; row = next()) {
      const turn = await turnOf(row.id);
      if (turn !== "busy") {
        (turn === "later" ? later : done).add(row.id);
      }
      await lifetime.sleep(NEXT_MS);
    }
    return later.size > 0;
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
