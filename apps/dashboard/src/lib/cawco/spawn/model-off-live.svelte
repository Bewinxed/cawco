<script lang="ts">
  /**
   * New Session's form on its fleet (new-session-chips-live), with the
   * harnesses `pressed` pressed on its model list's rail once it stands
   * open, one after another as a person would: each frame of its states
   * file stands on what those presses leave the list showing.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { onMount } from "svelte";
  import NewSessionChipsLive from "./new-session-chips-live.svelte";

  let {
    pressed = [],
    again = 0,
  }: {
    /** The harnesses pressed on the rail, by name, in order. */
    pressed?: string[];
    again?: number;
  } = $props();

  /** Longer than the form takes to open, and a view swap to settle. */
  const SETTLED_MS = 700;

  onMount(() => {
    let stopped = false;
    const wait = (ms: number) =>
      new Promise((done) => {
        setTimeout(done, ms);
      });
    (async () => {
      for (const name of pressed) {
        await wait(SETTLED_MS);
        if (stopped) {
          return;
        }
        // On a phone the list stands below the sheet's fold: brought on
        // screen, as a person scrolls to it before pressing.
        const list = document.querySelector('[data-slot="model"]');
        if (list) {
          bringIntoView(list);
        }
        document
          .querySelector<HTMLElement>(
            `[data-slot="model"] [role="radio"][aria-label="${name}"]`
          )
          ?.click();
      }
    })();
    return () => {
      stopped = true;
    };
  });
</script>

<NewSessionChipsLive {again} look="address" scenario="project" />
