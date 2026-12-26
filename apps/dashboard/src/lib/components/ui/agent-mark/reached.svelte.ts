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
