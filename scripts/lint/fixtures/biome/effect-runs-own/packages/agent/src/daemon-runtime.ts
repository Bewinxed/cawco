// Left alone: the agent's runner itself.
declare const Effect: { runForkWith: (context: unknown) => unknown };
declare const context: unknown;

export const runFork = Effect.runForkWith(context);
