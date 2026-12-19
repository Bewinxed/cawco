<script lang="ts">
  /**
   * What every route stands on, the app's and the bare ones alike (an
   * artifact's own tab at `/preview/<id>`, a custom view), and nothing more:
   * the owner, "an artifact shouldn't load anything that is not needed for
   * the preview/artifact, no unnecessary connections etc". The app's
   * socket, its upkeep and its toasts are the `(app)` group's layout, with
   * the Shell. An artifact's link, `/artifact/<id>`, loads none of this: it
   * sends the browser on to the artifact's own address.
   */
  // The styles and tokens every route draws in.
  import "../app.css";
  // The theme every route draws in, light or dark, before its first paint.
  import "#lib/theme.svelte.js";
  import { detach } from "@cawco/core/detach";
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import ScreenEdges from "#lib/cawco/ScreenEdges.svelte";
  import { FIRST_MEASURE_HTML } from "#lib/cawco/transcript/first-measure.generated.js";
  import { TooltipProvider } from "#lib/components/ui/tooltip/index.js";
  import { followLinksWith } from "#lib/components/ui/top-layer.js";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { watchEdgeFades } from "#lib/platform/motion/fade-runs.svelte.js";
  import { trackKeyed } from "#lib/platform/motion/keyed.svelte.js";
  import { heardClick, heardTouch } from "#lib/platform/pair-touch.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";

  let { children }: { children: Snippet } = $props();

  // One device pixel as a CSS length (design.css `--dpx`), true at any
  // ratio for as long as the app stands: the tree's lines, the marks' rims
  // and the dot-matrix grids are drawn in whole ones.
  keepDevicePixel();

  // Effects flush only once the whole tree has hydrated, so every handler is
  // attached before the taps app.html held are replayed: app.html holds them
  // on every route.
  onMount(() => window.releaseHeldTaps());
  // What a key starts lands at once (DESIGN.md, The Frequency Rule).
  onMount(trackKeyed);
  // Each edge fade stands only on a scroller that runs past its box.
  onMount(() => watchEdgeFades());
  // A link pressed in a float (a sheet, a dialog) goes by the router, as
  // one on the page does: the float stops its presses at its edge.
  onMount(() =>
    followLinksWith((url, replace) => {
      detach(goto(url, { replace }), "goto");
    })
  );
</script>

<!-- Svelte listens on the document for each kind of event a component
     hears, from when its module loads, and the first listener there of a
     pointer, touch or wheel kind restyles the whole page in WebKit, where it
     hit-tests by region (Document::invalidateEventListenerRegions). The rest
     are heard from the page's start; `pointerout` came with the composer, as
     the first session opened, so it is held here from the start too. -->
<!-- A touch a second finger joins lifts into no click (pair-touch.ts):
     heard in the capture, ahead of every handler under it. -->
<svelte:document
  onclickcapture={heardClick}
  onpointerout={() => undefined}
  ontouchstartcapture={heardTouch}
/>
<!-- The screen's edges, in the page's own top and bottom colours, before
     anything a route draws: straight in the body, so no transformed box
     ever holds them. -->
<ScreenEdges />
<!-- The app's one tooltip provider, around every route, so every tooltip
     shares its delay and its skip and no caller supplies one. -->
<TooltipProvider>
  {@render children()}
</TooltipProvider>
<!-- What only layout knows of the composer's stack, measured on the
     server's page before it is drawn and handed to the page as it hydrates
     (composer stack's first-measure.ts): last, so all it measures is parsed,
     and before the end, so the first frame waits for it. The server's
     alone: the page has run it by the time it hydrates. -->
{#if !browser}
  {@html FIRST_MEASURE_HTML}
{/if}
<!-- The end of what the server draws, ahead of the page's data: the first
     frame waits for it (app.html, `rel="expect"`). -->
<span hidden id="page-drawn"></span>
