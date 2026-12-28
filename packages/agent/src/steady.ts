/** A file read or replaced whole though someone may be writing it (own-tree.ts `NotOwn` "changed", "open"). */
import { Effect, Schedule } from "effect";
import { runPromise } from "./daemon-runtime";
import { NotOwn } from "./own-tree";
import { fromPromise, type Rejected } from "./rejected";

/** How long a file that is being written is tried again before it is said. */
const READ_AGAIN = Schedule.spaced("50 millis").pipe(
  Schedule.upTo({ duration: "1 second" })
);

/** Whether `error` says that a file changed as it was read, or that a program has it open to write. */
export const isChanging = (error: unknown): boolean =>
  error instanceof NotOwn && (error.why === "changed" || error.why === "open");

/** What `read` answers of a file whose writer may be at it: read again where it changed meanwhile ({@link READ_AGAIN}). */
export const steadily = <T>(
  read: () => Promise<T>
): Effect.Effect<T, Rejected> =>
  fromPromise(read).pipe(
    Effect.retry({
      schedule: READ_AGAIN,
      while: ({ cause }) => isChanging(cause),
    })
  );

/** The promise edge of {@link steadily}. */
export const steady = <T>(read: () => Promise<T>): Promise<T> =>
  runPromise(steadily(read));
