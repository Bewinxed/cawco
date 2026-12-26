/**
 * The designs the hub holds no graph of, each built once, so a person who
 * opens one finds it drawn: those made before a build held what its design
 * graph is drawn from (core stage-build.ts `BuiltCanvas`), or before the hub
 * built designs at all. A design made or worked on since is built as its
 * agent works (stage-builds.ts), and one opened before its turn here is
 * built for that open.
 *
 * Two rounds of them, side by side, one design at a time in each. Those that
 * wait on the person, or ask him what he never answered, from soon after the
 * hub starts and at once: on 2026-12-26 one he had left a day before stood
 * among 292 by its last change alone, and he opened it before its turn. The
 * rest worked on of late, the newest first, as `quiet`: each takes its turn in
 * the machine's heavy-work line, as a check does (core heavy-slots.ts), and
 * runs at the lowest priority. One older than that is built as it is opened
 * (artifacts service `unbuiltDesigns`). A workspace that retired is cut again
 * at its last version for its builds, as an open of it would
 * (design-revive.ts), and retires again after.
 *
 * What came of one that can't be built is kept ({@link unbuildable}): its
 * code doesn't build any more, as its machine says, or its version never comes
 * back. It is not tried again, by this nor by a view of it, which says so
 * instead; its agent working on it builds it as any other. One whose
 * workspace was refused its cut, whose project didn't install or whose stage
 * didn't start, three times, is left for this run of the hub and kept as
 * nothing: that says nothing of its code, and opening it tries it again. A
 * design that has a graph is done, so a hub started again goes on with the
 * rest.
 */
import { shortId } from "@cawco/core/short-id";
import { previewWords } from "@cawco/core/words/preview";
import { sheetOf } from "./artifacts/served";
import type { ArtifactRow } from "./db/artifacts";
import type { HubLifetimeShape } from "./lifetime";
import type { RevivedAnswer } from "./preview-server/wire";
import type { BuildRan } from "./stage-builds";
import { keepUnbuildable, unbuildable } from "./stage-builds-kept";

/** How long after the hub starts those that wait on the person are asked. Our call: past the hub's own start and its machines' registers. */
const WAITED_FIRST_MS = 45_000;
/** How long after it the rest are. Our call: past what its machines ask of it as they come back. */
const REST_FIRST_MS = 5 * 60_000;
/** How long between one and the next, so a run of designs that need nothing leaves the hub its other work. Our call. */
const NEXT_MS = 1000;
/** How long after a pass that left some (their machine away, or a failure) the next one looks. Our call. */
const PASS_MS = 2 * 60_000;
/** How long a design that failed waits to be tried again. Our call. */
const FAILED_MS = 30 * 60_000;
/** How many times a design that fails is tried: one failure may be the network's, as an install's is, or a machine's too busy to start its stage in time, and says nothing of its code. */
const TRIES = 3;

export interface DesignBackfillDeps {
  /** Artifact `id` built (stage-builds.ts `held`): `waited`, at once, else in its machine's line. */
  build: (id: string, waited: boolean) => Promise<BuildRan>;
  /** Whether machine `machineId` is connected. */
  connected: (machineId: string) => boolean;
  /** Whether a stage runs in artifact `row`'s workspace. */
  inUse: (row: ArtifactRow) => boolean;
  lifetime: HubLifetimeShape;
  /** Whether artifact `row`'s workspace retired. */
  retired: (row: ArtifactRow) => boolean;
  /** A design whose workspace went, brought back for its build alone (design-revive.ts). */
  revive: (row: ArtifactRow) => Promise<RevivedAnswer>;
  /** Artifact `id` as it stands now; none once it is gone. */
  row: (id: string) => ArtifactRow | undefined;
  /** The designs the hub holds no graph of, in the order they are built (artifacts service `unbuiltDesigns`). */
  waiting: () => { rest: ArtifactRow[]; waited: ArtifactRow[] };
  /** `work` in artifact `row`'s workspace, which stays while it runs (workspaces.ts `whileBuilt`). */
  while: <T>(row: ArtifactRow, work: () => Promise<T>) => Promise<T>;
}

/** What one design's turn came to: built or not to be tried again (`done`), its machine away or a first failure (`later`), or no turn in its machine's line yet (`busy`). */
type Turn = "busy" | "done" | "later";

export const createDesignBackfill = (deps: DesignBackfillDeps): void => {
  const { lifetime } = deps;
  /** How often each design failed so far, and when it last did. */
  const failures = new Map<string, { at: number; count: number }>();

  /** Design `id` failed for `why`: tried again {@link FAILED_MS} on, until its {@link TRIES}th failure. */
  const failedFor = (id: string, why: string): Turn => {
    const count = (failures.get(id)?.count ?? 0) + 1;
    failures.set(id, { at: Date.now(), count });
    if (count < TRIES) {
      return "later";
    }
    console.info(
      `[design backfill] ${shortId(id)} isn't built, so it stays as it is: ${why}`
    );
    return "done";
  };

  /** Design `row`'s workspace, one that retired cut again: what its turn came to where it can't be, null where it stands. */
  const standing = async (row: ArtifactRow): Promise<Turn | null> => {
    if (!deps.retired(row)) {
      return null;
    }
    // Opened as an earlier run of the hub ended, which never heard its cut was made: cut again now, it would go from under whoever is at it.
    if (deps.inUse(row)) {
      return "later";
    }
    const back = await deps.revive(row);
    if (back.ok) {
      return null;
    }
    const why = back.why ?? previewWords.goneLine;
    switch (back.down) {
      case "machine":
        return "later";
      case "server":
        return failedFor(row.id, why);
      case "gone":
        keepUnbuildable(row.id, { why });
        return "done";
      default:
        return back.down satisfies never;
    }
  };

  /** Design `id` built; one whose code is why it isn't is kept as what can't be, any other that failed is tried again ({@link failedFor}). */
  const built = async (id: string, waited: boolean): Promise<Turn> => {
    const ran = await deps.build(id, waited);
    if (ran.busy) {
      return "busy";
    }
    if (ran.away) {
      return "later";
    }
    if (ran.fault === null) {
      return "done";
    }
    if (ran.unstarted) {
      return failedFor(id, ran.fault);
    }
    // Its machine says its code is why: built again it fails so again. Counted to three over an hour, in a hub that starts again before the hour is out, a hundred of them were built anew at each start.
    console.info(
      `[design backfill] ${shortId(id)}'s code doesn't build, so it stays as it is: ${ran.fault}`
    );
    keepUnbuildable(id, { why: previewWords.goneWhy.unbuildable });
    return "done";
  };

  /** Whether design `row` can be asked now: its machine is here, and it didn't just fail. */
  const ready = ({ id, machineId }: ArtifactRow): boolean =>
    machineId !== null &&
    deps.connected(machineId) &&
    Date.now() - (failures.get(id)?.at ?? 0) >= FAILED_MS;

  const turnOf = async (id: string, waited: boolean): Promise<Turn> => {
    const row = deps.row(id);
    if (!row || unbuildable(id) !== null) {
      return "done";
    }
    return (await standing(row)) ?? (await built(id, waited));
  };

  /** One of the two rounds: those that wait on the person (`waited`), or the rest, until each is built or not to be tried again. */
  const round = async (waited: boolean): Promise<void> => {
    const of = () => deps.waiting()[waited ? "waited" : "rest"];
    console.info(
      `[design backfill] ${of().length} design(s) to build ${waited ? "that wait on the person or ask what they never answered" : "behind them"}`
    );
    const done = new Set<string>();
    while (of().some(({ id }) => !done.has(id))) {
      const later = new Set<string>();
      /** The first in line, read anew each time, so one that begins to wait on the person is next; `workspace`, of those in it. */
      const next = (workspace?: string) =>
        of().find(
          (row) =>
            !(later.has(row.id) || done.has(row.id)) &&
            ready(row) &&
            (workspace === undefined || sheetOf(row)?.workspace === workspace)
        );
      /** Design `first`, then each other of its workspace while that stands: one that retired is cut again once for them all. */
      const taken = async (first: ArtifactRow): Promise<void> => {
        const workspace = sheetOf(first)?.workspace;
        let row: ArtifactRow | undefined = first;
        while (row) {
          const turn = await turnOf(row.id, waited);
          if (turn !== "busy") {
            (turn === "later" ? later : done).add(row.id);
          }
          await lifetime.sleep(NEXT_MS);
          row = workspace === undefined ? undefined : next(workspace);
        }
      };
      for (let row = next(); row; row = next()) {
        const first = row;
        await deps.while(first, () => taken(first));
      }
      await lifetime.sleep(PASS_MS);
    }
  };

  for (const waited of [true, false]) {
    lifetime.after(
      waited ? "designs that wait built" : "designs built behind the rest",
      waited ? WAITED_FIRST_MS : REST_FIRST_MS,
      () => {
        round(waited).catch((error: unknown) => {
          console.error("[design backfill] stopped:", error);
        });
      }
    );
  }
};
