<script lang="ts">
  /**
   * A thing named in words, as the chip alone: its kind's glyph and the
   * words it was named by, with nothing to press, as a message field draws
   * it while it is written (MentionField). It stands where the live chip
   * (references.ts) can't: in a row that is itself one press (SaidWords),
   * and in an artifact's own tab, which holds no store to open it from.
   */
  import { Chip } from "#lib/components/ui/chip/index.js";
  import FindGlyph from "./find/FindGlyph.svelte";
  import { referenceGlyph } from "./find/find-rows";
  import type { ElementProps } from "./markdown-fleet";

  let { kind, label = "" }: ElementProps = $props();

  /** A mention's label opens with its "@", which the glyph says. */
  const name = $derived(label.startsWith("@") ? label.slice(1) : label);
</script>

{#snippet lead()}
  <FindGlyph class="size-full" glyph={referenceGlyph(kind)} lead />
{/snippet}
<Chip data-reference-name={kind} {lead} {name} variant="inline" />
