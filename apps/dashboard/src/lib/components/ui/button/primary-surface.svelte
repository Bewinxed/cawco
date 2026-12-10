<script lang="ts">
  /**
   * A surface given its seat in markup, where no component of its own
   * stands to give it (a board's specimen, drawn beside others): what it
   * holds claims one primary of its own (primary-seat.svelte.ts).
   */
  import type { Snippet } from "svelte";
  import { provideSeat } from "./primary-seat.svelte.js";

  let { children }: { children: Snippet } = $props();
  provideSeat();
</script>

{@render children()}
