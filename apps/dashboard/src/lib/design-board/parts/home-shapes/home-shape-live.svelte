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
   * Home in the app's shell (Shell, the real one), over the parts page's
   * fleet (fleet.ts, shape-fleet.ts): on a desk the rail beside the Board,
   * on a phone the top bar over the Tabs (Home picks by the app's narrow
   * line). A thing answered on Home leaves after the hub's moment; Start
   * session opens the New session form. A preview's directions are drawn
   * by their stand-in (PricingHeroStandIn), where the product draws the
   * graph's stage page. How many things wait is the story's situation
   * (home-scenario), set before it mounts. Its layers (a dialog Home
   * opens: a design's directions large, a change full size) stand in its
   * frame (bits-ui `BitsConfig` `defaultPortalTo`, the frame `contain:
   * layout`, as the kit's popover frame does), so they draw at the
   * frame's width and over its screen: portalled to the stage's page, a
   * dialog answered the page's width rules and stood under the frame,
   * its scrim alone drawn over Home.
   */
  import { BitsConfig } from "bits-ui";
  import Home from "#lib/cawco/home/shapes/Home.svelte";
  import Shell from "#lib/cawco/Shell.svelte";
  import { newSession } from "#lib/cawco/spawn/new-session.svelte.js";
  import { homeScenario } from "./home-scenario.svelte";
  import PricingHeroStandIn from "./PricingHeroStandIn.svelte";
  import { shapeFleet } from "./shape-fleet";

  /** What the mock hub holds: the asks it has taken an answer to. */
  let answered = $state<Set<string>>(new Set());

  const fleet = $derived(shapeFleet(homeScenario.waiting, answered));
  /** Where the frame's layers stand. */
  let layer = $state<HTMLElement | null>(null);

  /** The hub takes the answer, and the ask leaves a moment later. */
  function answer(key: string): void {
    setTimeout(() => {
      answered = new Set([...answered, key]);
    }, 400);
  }
</script>

<!-- The frame is the window: the shell fills it, as it fills the page. -->
<div class="flex h-dvh w-dvw min-w-0 contain-layout">
  <BitsConfig defaultPortalTo={layer ?? undefined}>
    <Shell homePage>
      <Home {fleet} onanswer={answer} onstart={() => newSession()}>
        {#snippet drawing(_pick, direction)}
          <PricingHeroStandIn {direction} />
        {/snippet}
      </Home>
    </Shell>
  </BitsConfig>
  <div bind:this={layer}></div>
</div>
