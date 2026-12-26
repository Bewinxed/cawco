/**
 * A project's landed branch, the one its origin names as HEAD, and where it
 * is read: a checkout of the project on a machine that is online.
 */
import type { PlaceRow } from "./db/projects";

/**
 * The shell that finds the landed branch (origin's HEAD as the checkout
 * last fetched it, else as origin names it) into `$b`. Exit 3 with git's
 * words when there is no branch to read.
 */
export const LANDED_NAME = [
  "r=$(git symbolic-ref --quiet refs/remotes/origin/HEAD) || r=",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion, for sh to expand, not this string.
  "b=${r#refs/remotes/origin/}",
  `[ -n "$b" ] || b=$(git ls-remote --symref origin HEAD 2>/dev/null | awk '$1 == "ref:" { sub("refs/heads/", "", $2); print $2; exit }')`,
  `[ -n "$b" ] || { echo "origin names no default branch" >&2; exit 3; }`,
].join("\n");

/**
 * {@link LANDED_NAME}, then the branch fetched into
 * `refs/remotes/origin/$b`, `$f` 1 when the fetch went and 0 when not.
 */
export const LANDED_BRANCH = [
  LANDED_NAME,
  `if e=$(git fetch --quiet origin "+refs/heads/$b:refs/remotes/origin/$b" 2>&1); then f=1; else f=0; fi`,
].join("\n");

/** The checkouts of `project` on machines that are online, its primary first. */
export const onlineCheckouts = (
  project: { places: readonly PlaceRow[] },
  online: (machineId: string) => boolean
): PlaceRow[] =>
  project.places
    .filter((place) => place.kind === "checkout" && online(place.machineId))
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
