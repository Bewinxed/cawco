<script lang="ts">
  /**
   * New Session's form on its fleet (new-session-chips-live), with the
   * elements `presses` names pressed once it stands open, one after another
   * as a person would: each frame of a states file over it stands on what
   * those presses leave the form showing. Each one is brought on screen
   * first, as a person scrolls to it on a phone's sheet.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { onMount } from "svelte";
  import NewSessionChipsLive from "./new-session-chips-live.svelte";

  let {
    presses = [],
    again = 0,
  }: {
    /** What is pressed, in order: each a CSS selector the form answers. */
    presses?: string[];
    again?: number;
  } = $props();

  /** Longer than the form takes to open, and a view swap or popover to settle. */
  const SETTLED_MS = 700;

  onMount(() => {
    let stopped = false;
    const wait = (ms: number) =>
      new Promise((done) => {
        setTimeout(done, ms);
      });
    (async () => {
      for (const selector of presses) {
        await wait(SETTLED_MS);
        if (stopped) {
          return;
        }
        const target = document.querySelector<HTMLElement>(selector);
        if (target) {
          bringIntoView(target);
          target.click();
        }
      }
    })();
    return () => {
      stopped = true;
    };
  });
</script>

<NewSessionChipsLive {again} scenario="project" />
