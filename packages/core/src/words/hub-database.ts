/**
 * What the hub, the installer, `cawco service` and `cawco status` say about
 * the hub's database: one a newer build wrote, which the hub does not open
 * (core migration-state.ts), one a migration left short, and one whose log
 * could not be emptied into it.
 */
/** What every refusal of a newer build's database says of it: the installer reads its log for it (core install-script.ts). */
const NEWER = "was written by a newer version than this one";

/** The hub doesn't open the database `db`: a newer build wrote it (core migration-state.ts). */
const newer = (db: string): string =>
  `Install the newest CawCo: the database ${db} ${NEWER}.`;

export const hubDatabaseWords = {
  /** How a build says it: this one's words, and those of 0.1.22 and before. */
  refusals: [NEWER, "this build of CawCo doesn't have"],
  newer,
  /**
   * The same with `copy`, the update helper's from before the update (core
   * update-copies.ts `copyBeforeUpdate`), beside it. `whole`: all of the
   * database is in its one file; where another program has it, two more files
   * go with it.
   */
  newerWithCopy: (db: string, copy: string, whole: boolean) =>
    `${newer(db)} To stay on this version, ${whole ? "move that database to another folder" : `close whatever has that database open, move ${db}, ${db}-wal and ${db}-shm together to another folder`} and copy the one from before the update, ${copy}, to ${db}. What came after the update isn't in it.`,
  /**
   * The hub applied this build's pending migrations to the database at
   * `path`, and a table or column the schema declares (`missing`) was not
   * there after: nothing was kept. `behind`: the pending ones applied behind
   * a later one the database held already, as `<tag> behind <tag>`.
   */
  missingAfterApply: (
    path: string,
    missing: string,
    applied: readonly string[],
    behind: readonly string[]
  ) =>
    `${path} wasn't opened: applying ${applied.join(", ")} left ${missing} missing, so none of them was kept and the database is as it was.${behind.length > 0 ? ` Applied out of order: ${behind.join(", ")}.` : ""}`,
  /** The same where the hub runs from a checkout (`bun run dev`, a service installed from one, migrations:check). */
  outOfCheckout: (db: string) =>
    `Rebase this checkout onto a branch that has every migration ${db} holds, or set CAWCO_DB_PATH to another database.`,
  /** `cawco status` on the hub's machine, when the hub does not answer and its last start stopped for this. */
  down: (why: string) => `the hub is down. ${why}`,
  /** The services are taken out, and part of the database `db` is still in the file beside it. */
  inTwoFiles: (db: string, why: string) =>
    `Keep ${db} and ${db}-wal together: part of your data is in the second (${why}).`,
};
