<script lang="ts">
  /**
   * A fleet list with nothing in it yet, filling its page with its figure: its one action asks a new session
   * for one (The Empty Starts Work Rule); with no machine online it says
   * why, and the page's own Add by hand.
   */
  import {
    EmptyState,
    type FigureScene,
  } from "#lib/components/ui/empty/index.js";
  import {
    askLabel,
    askNewSession,
    FLEET_ASKS,
    NO_SESSION_CAN_START,
    sessionCanStart,
  } from "../empty-asks";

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
</script>

<EmptyState
  byHand={add}
  cant={sessionCanStart() ? undefined : NO_SESSION_CAN_START}
  {line}
  primary={{
    label: askLabel(FLEET_ASKS[ask].what),
    onclick: (anchor) => askNewSession(FLEET_ASKS[ask].words, anchor),
  }}
  {scene}
  {title}
/>
