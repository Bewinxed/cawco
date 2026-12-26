/**
 * Whether a mark came to `done` while it was drawn, which is when it plays
 * the change. One that was done before stands at its end from the first
 * frame, so a list that opens on finished work opens still. Made while its
 * component initialises.
 */
export function reached(done: () => boolean): { readonly current: boolean } {
  let open = $state(false);
  $effect(() => {
    if (!done()) {
      open = true;
    }
  });
  return {
    get current() {
      return open && done();
    },
  };
}

/**
 * Whether a mark is turning into the picture it keeps: for `ms` from when it
 * came to `kept` while it was drawn, never where it opens on it ({@link reached}).
 */
export function turning(
  kept: () => boolean,
  ms: number
): { readonly current: boolean } {
  const came = reached(kept);
  let over = $state(false);
  $effect(() => {
    if (!came.current) {
      over = false;
      return;
    }
    const timer = setTimeout(() => {
      over = true;
    }, ms);
    return () => clearTimeout(timer);
  });
  return {
    get current() {
      return came.current && !over;
    },
  };
}
