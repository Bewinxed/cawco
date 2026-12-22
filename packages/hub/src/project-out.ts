import { placeNesting } from "@cawco/core/place-nesting";
import type { BridgedHeldPlace } from "./bridged-held-place";
import type { CawRunsOnOf } from "./caw-runs-on";
import type { DbShape } from "./db";
import { checkoutOf, type PlaceRow, type ProjectRow } from "./db/projects";
import { budgetOf } from "./work-limits";

/** A place as the API answers it: its time the ISO string it is sent as. */
export const placeOut = (place: PlaceRow) => ({
  ...place,
  createdAt: place.createdAt.toISOString(),
});

/** Each place's `held`, sent as null (see {@link createProjectOut}). */
const NONE_HELD: { held: BridgedHeldPlace | null } = { held: null };

/** The fields kept for shipped apps that require them, read by nothing else. */
interface KeptForShippedApps {
  appleGate: boolean;
  remote: string | null;
}

/**
 * A project as the API answers it, its times the ISO strings they are sent
 * as: its places, and its primary checkout's
 * id (`primaryPlaceId`, null while it has none). A held workspace is no
 * decision of the person's: the session that started its work is told
 * (workspaces.ts `heldNotice`). Each place's `held` is null, sent only
 * while installable apps' documents declare it ({@link BridgedHeldPlace}).
 * Each place's `within` is the live projects whose checkout holds it, as a
 * delete with its files reads it (core place-nesting.ts), for its files
 * box; `live` is every live project, read once by a caller listing them all.
 * Its budget is the limits it sets (work-limits.ts `budgetOf`); one that
 * does not read holds its work, which its dispatch's `paused` says.
 */
export const createProjectOut =
  (db: DbShape, cawRunsOn: CawRunsOnOf) =>
  (project: ProjectRow, live: readonly ProjectRow[] = db.listProjects()) => {
    const {
      budgetMinutes,
      budgetTurns,
      budgetUnread,
      budgetUsd,
      // His panel's to read (caw.ts `view`), not every list's.
      firstWords: _firstWords,
      ...shown
    } = project;
    const kept: KeptForShippedApps = {
      // Read by nothing: the hub runs no Apple build. Kept for the shipped
      // apps that require it
      // (TestFlight 20261015.3 to 20261018); it goes once none is installable.
      appleGate: false,
      // Read by nothing: a project links a repository each (`links`). Kept
      // for the shipped apps that require it (every TestFlight build before
      // 2026-11-03), as their one link; it goes once none is installable.
      remote: project.links[0] ?? null,
    };
    // What his Caw runs on now, the one it was given or one that can run.
    const runs = cawRunsOn(project);
    return {
      ...shown,
      cawHarness: runs.harness,
      cawModel: runs.model,
      budget: budgetOf({ budgetMinutes, budgetTurns, budgetUnread, budgetUsd }),
      createdAt: project.createdAt.toISOString(),
      moveDeclinedAt: project.moveDeclinedAt?.toISOString() ?? null,
      places: project.places.map((place) => ({
        ...placeOut(place),
        ...NONE_HELD,
        within:
          place.kind === "checkout"
            ? placeNesting(project.id, place, live).within
            : [],
      })),
      primaryPlaceId: checkoutOf(project)?.id ?? null,
      ...kept,
    };
  };

/** What adding a place answers: the project as above, the place, and whether it was new. */
export const placeAddedOf = (
  project: ReturnType<ReturnType<typeof createProjectOut>>,
  place: PlaceRow,
  added: boolean
) => ({ ...project, place: placeOut(place), placeAdded: added });
