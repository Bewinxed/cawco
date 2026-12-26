// Planted: each of Effect's own runs in the agent, called and handed on.
declare const Effect: {
  runCallback: (...args: unknown[]) => unknown;
  runCallbackWith: (...args: unknown[]) => unknown;
  runFork: (...args: unknown[]) => unknown;
  runForkWith: (...args: unknown[]) => unknown;
  runPromise: (...args: unknown[]) => unknown;
  runPromiseExit: (...args: unknown[]) => unknown;
  runPromiseExitWith: (...args: unknown[]) => unknown;
  runPromiseWith: (...args: unknown[]) => unknown;
  runSync: (...args: unknown[]) => unknown;
  runSyncExit: (...args: unknown[]) => unknown;
  runSyncExitWith: (...args: unknown[]) => unknown;
  runSyncWith: (...args: unknown[]) => unknown;
  runtime: () => unknown;
};
declare const runPromise: (effect: unknown) => Promise<unknown>;
declare const ManagedRuntime: { make: (layer: unknown) => unknown };
declare const work: { pipe: (step: unknown) => unknown };

export const runCallbackBare = Effect.runCallback(work);
export const runCallbackWithBare = Effect.runCallbackWith(work);
export const runForkBare = Effect.runFork(work);
export const runForkWithBare = Effect.runForkWith(work);
export const runPromiseBare = Effect.runPromise(work);
export const runPromiseExitBare = Effect.runPromiseExit(work);
export const runPromiseExitWithBare = Effect.runPromiseExitWith(work);
export const runPromiseWithBare = Effect.runPromiseWith(work);
export const runSyncBare = Effect.runSync(work);
export const runSyncExitBare = Effect.runSyncExit(work);
export const runSyncExitWithBare = Effect.runSyncExitWith(work);
export const runSyncWithBare = Effect.runSyncWith(work);
export const piped = work.pipe(Effect.runPromise);
export const managed = ManagedRuntime.make(work);

// Left alone: the agent's runner, and a member that runs nothing.
export const own = runPromise(work);
export const other = Effect.runtime();
