import { primaryPlaceOf } from "@cawco/core/project-membership";
import type { ProjectPlace, ProjectRow } from "@cawco/core/project-row";

export type { ProjectPlace, ProjectRow } from "@cawco/core/project-row";

/* A session lists in one project, the `projectId` the hub wrote on it
   (core project-membership): the rail and the hub's forget read that one
   field. */

/** The project's primary checkout; undefined while it has none (only its folder on the hub). */
export const checkoutOf = (project: ProjectRow): ProjectPlace | undefined =>
  primaryPlaceOf(project);

/**
 * The folder a project is known by (its hue, its rail row): its primary
 * checkout's path, else its folder on the hub's (`projects/<id>`).
 */
export const folderOf = (project: ProjectRow): string =>
  checkoutOf(project)?.path ?? `projects/${project.id}`;

/** Where a session on `machineId` starts in the project: its checkout there, the primary first. */
export function checkoutOn(
  project: ProjectRow,
  machineId: string
): ProjectPlace | undefined {
  const checkouts = project.places.filter(
    (place) => place.machineId === machineId && place.kind === "checkout"
  );
  return checkouts.find((place) => place.isPrimary) ?? checkouts[0];
}

/**
 * The checkout of any of `projects` on `machineId` whose folder `path`
 * (absolute) is or is inside, the deepest where they nest, once its folder
 * has stood there (`found`): a start there never makes it again, and is
 * refused while it is gone (hub launches.ts `placeHolding`).
 */
export function foundCheckoutAt(
  projects: readonly ProjectRow[],
  machineId: string,
  path: string
): ProjectPlace | undefined {
  const slash = (one: string): string => (one.endsWith("/") ? one : `${one}/`);
  const at = slash(path);
  return projects
    .flatMap((project) => project.places)
    .filter(
      (place) =>
        place.kind === "checkout" &&
        place.found &&
        place.machineId === machineId &&
        at.startsWith(slash(place.path))
    )
    .sort((a, b) => b.path.length - a.path.length)[0];
}

/** Whether a session on `machineId` can be one of the project's: it has a place there. */
export const placedOn = (project: ProjectRow, machineId: string): boolean =>
  project.places.some((place) => place.machineId === machineId);
