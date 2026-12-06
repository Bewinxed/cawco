<script lang="ts" module>
  import { page } from "$app/state";
  import { seedParts } from "../fleet";

  seedParts();
  // Home is the page in front: no conversation is open over it.
  Object.assign(page, {
    url: new URL("/", globalThis.location?.origin ?? "http://localhost/"),
  });
</script>

<script lang="ts">
  /**
   * Home, the queue first, in the app's shell (Shell, the real one), over the
   * parts page's fleet (fleet.ts, shape-fleet.ts): on a phone the top bar
   * over the page, on a desk the rail beside the detail area. A permission
   * answered on Home leaves after the hub's moment; Start session opens the
   * New session form. `waiting` is the situation no press reaches: how many
   * things stand waiting on the person; `again` starts the frame over.
   */
  import { MediaQuery } from "svelte/reactivity";
  import HomeQueue from "#lib/cawco/home/shapes/HomeQueue.svelte";
  import Shell from "#lib/cawco/Shell.svelte";
  import { newSession } from "#lib/cawco/spawn/new-session.svelte.js";
  import { NARROW_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { shapeFleet, type Waiting } from "./shape-fleet";

  let {
    waiting = "all",
    again = 0,
  }: {
    waiting?: Waiting;
    again?: number;
  } = $props();

  const narrow = new MediaQuery(NARROW_QUERY);

  /** What the mock hub holds: the asks it has taken an answer to. */
  let answered = $state<Set<string>>(new Set());
  $effect(() => {
    // A press on Start again, or a new situation: every ask stands again.
    void again;
    void waiting;
    answered = new Set();
  });

  const fleet = $derived(shapeFleet(waiting, answered));

  /** The hub takes the answer, and the ask leaves a moment later. */
  function answer(key: string): void {
    setTimeout(() => {
      answered = new Set([...answered, key]);
    }, 400);
  }
</script>

<!-- The frame is the window: the shell fills it, as it fills the page. -->
<div class="flex h-dvh w-dvw min-w-0">
  <Shell>
    {#key again}
      <HomeQueue
        {fleet}
        onanswer={answer}
        onstart={() => newSession()}
        wide={!narrow.current}
      />
    {/key}
  </Shell>
</div>
