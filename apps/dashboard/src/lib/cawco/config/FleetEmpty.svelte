<script lang="ts">
  /**
   * A fleet list with nothing in it yet, filling its page with its figure: its one action asks a new session
   * for one (The Empty Starts Work Rule); with no machine online or its
   * agent signed out it says why, the page's own Add by hand, and Sign in.
   */
  import {
    EmptyState,
    type FigureScene,
  } from "#lib/components/ui/empty/index.js";
  import { askHeld, askLabel, askNewSession, FLEET_ASKS } from "../empty-asks";

  let {
    ask,
    scene,
    title,
    line,
    add,
  }: {
    ask: keyof typeof FLEET_ASKS;
    /** Its page's figure: the list it fills, empty. */
    scene: FigureScene;
    title: string;
    line: string;
    /** The way by hand: where it goes, and what it says. */
    add: { href: string; label: string };
  } = $props();

  const held = $derived(askHeld());
</script>

<EmptyState
  byHand={add}
  cant={held?.cant}
  {line}
  primary={{
    label: askLabel(FLEET_ASKS[ask].what),
    onclick: (anchor) => askNewSession(FLEET_ASKS[ask].words, anchor),
  }}
  {scene}
  secondary={held?.secondary}
  {title}
/>
