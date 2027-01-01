/**
 * Runs `run` as the browser runs a callback of its own: what it throws is
 * reported as an uncaught error, and whoever comes after it in the same
 * batch still runs. For the loops that run many sites' callbacks in one of
 * the browser's: a throw in one site's took every later site's with it, and
 * a row whose size was heard and never written stood cut for good.
 */
export const runApart = (run: () => void): void => {
  try {
    run();
  } catch (error) {
    globalThis.reportError(error);
  }
};
