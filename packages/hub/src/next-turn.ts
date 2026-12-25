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

/**
 * Work many ask for at once, given out over the loop's turns: each `await`
 * of what this returns goes on in the first turn that has begun fewer than
 * `aTurn` pieces, in the order asked, so whatever else waits is answered
 * between two turns however many ask.
 */
export const overTurns = (aTurn: number): (() => Promise<void>) => {
  let begun = 0;
  let last: Promise<void> = Promise.resolve();
  return () => {
    if (begun % aTurn === 0) {
      last = last.then(nextTurn);
    }
    begun += 1;
    return last;
  };
};
