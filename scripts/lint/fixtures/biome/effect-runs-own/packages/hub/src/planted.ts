// Planted: runs in the hub that its close would not end.
declare const Effect: Record<
  "runFork" | "runForkWith" | "runPromise" | "runPromiseExit" | "runSync",
  (...args: unknown[]) => unknown
>;
declare const lifetime: { run: (effect: unknown) => Promise<unknown> };
declare const work: unknown;

export const awaited = Effect.runPromise(work);
export const exit = Effect.runPromiseExit(work);
export const forked = Effect.runFork(work);
export const given = Effect.runForkWith(work);

// Left alone: the lifetime's edge, and a run that cannot wait.
export const own = lifetime.run(work);
export const made = Effect.runSync(work);
