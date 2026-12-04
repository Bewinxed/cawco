<script lang="ts">
  /**
   * What every route stands on, the app's and the bare ones alike (an
   * artifact in its own tab, a custom view), and nothing more: the owner,
   * "an artifact shouldn't load anything that is not needed for the
   * preview/artifact, no unnecessary connections etc". The app's socket, its
   * upkeep and its toasts are the `(app)` group's layout, with the Shell.
   */
  // The styles and tokens every route draws in.
  import "../app.css";
  // The theme every route draws in, light or dark, before its first paint.
  import "#lib/theme.svelte.js";
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import ScreenEdges from "#lib/cawco/ScreenEdges.svelte";
  import { endSkeletonHydrationCheck } from "#lib/components/ui/skeleton/hydration-check.js";
  import {
    setSkeletonLayers,
    setSkeletonShapes,
  } from "#lib/components/ui/skeleton/shape.js";
  import { TooltipProvider } from "#lib/components/ui/tooltip/index.js";
  import { watchEdgeFades } from "#lib/platform/motion/fade-runs.svelte.js";
  import { trackKeyed } from "#lib/platform/motion/keyed.svelte.js";
  import { trackVisibleViewport } from "#lib/platform/visible-viewport.svelte.js";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  // Every skeleton under any route draws the shape its slot last showed,
  // in the layer its box last fitted, as the server read them
  // (+layout.server.ts).
  setSkeletonShapes(() => data.skeletonShapes);
  setSkeletonLayers(() => data.skeletonLayers);

  // Effects flush only once the whole tree has hydrated, so every handler is
  // attached before the taps app.html held are replayed: app.html holds them
  // on every route.
  onMount(() => window.releaseHeldTaps());
  // Hydration is over: a skeleton it changed has been reported (dev only).
  onMount(endSkeletonHydrationCheck);
  // Bottom sheets rest on the keyboard, and a focused field stays in view: a
  // pin's reply and a page's place picker are fields on a phone too.
  onMount(trackVisibleViewport);
  // What a key starts lands at once (DESIGN.md, The Frequency Rule).
  onMount(trackKeyed);
  // Each edge fade stands only on a scroller that runs past its box.
  onMount(() => watchEdgeFades());
</script>

<!-- The screen's edges, in the page's own top and bottom colours, before
     anything a route draws: straight in the body, so no transformed box
     ever holds them. -->
<ScreenEdges />
<!-- The app's one tooltip provider, around every route, so every tooltip
     shares its delay and its skip and no caller supplies one. -->
<TooltipProvider>
  {@render children()}
</TooltipProvider>
