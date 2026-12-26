// Left alone: a process of its own.
declare const Effect: Record<
  "runFork" | "runForkWith" | "runPromise" | "runPromiseExit" | "runSync",
  (...args: unknown[]) => unknown
>;
declare const work: unknown;

export const run = Effect.runPromise(work);
