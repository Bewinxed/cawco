/**
 * An origin that may be another repository than the one a machine trusted
 * under its address (agent default-branch.ts): its name taken by someone
 * else, or its history replaced. The machine goes on from the last commit it
 * trusted there until the person says it is the same project.
 */
export interface ChangedOrigin {
  /** The commit its default branch is at now, as the machine fetched it. */
  head: string;
  /** What its forge knows it by now (`github:123`); null where that isn't known, and it is its history that isn't what it was. */
  id: string | null;
  /** Its address, `<host>/<path>` (core protocol.ts `repoIdentity`). */
  origin: string;
  /** The object pool on the machine that holds it (core object-pool.ts). */
  pool: string;
}

/** The machine control by which the person says that it is the same project (arg: the {@link ChangedOrigin} they were told of). Refused where it has changed again since. */
export const CONTROL_TRUST_ORIGIN = "trustOrigin";
