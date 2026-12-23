/**
 * Resolves on the loop's next turn, after the sockets and timers waiting
 * have run: the hub's one way for a long step to give the loop back
 * between its pieces (a register's restore batches, a chunk of rows). It holds no state, so what
 * must not reach the hub's (the preview server) loads it too.
 */
export const nextTurn = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });
