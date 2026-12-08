<!--
  A Preview in the one page: the option's well (Well.svelte, unchanged)
  holding a `<slot>` named for the story, where the page's light-DOM child of
  that name (the project's real component) draws. `width` is the program's
  own word for the story's width (core decisions-library `Preview.width`),
  told to the card as today's Preview tells it, so the card lays its options
  out by it; nothing is measured.
-->
<script lang="ts">
  import Well from "$lib/cawco/decisions/host/Well.svelte";
  import type { OpenUIRenderProps } from "$lib/cawco/views/openui/OpenUiRenderer.svelte";
  import { slotOf } from "./slot-name";

  let {
    props,
  }: OpenUIRenderProps<{
    artifact: unknown;
    caption?: unknown;
    stories?: unknown;
    width?: unknown;
  }> = $props();

  const story = $derived(
    Array.isArray(props.stories) ? String(props.stories[0] ?? "") : ""
  );
  const name = $derived(slotOf(String(props.artifact ?? ""), story));
  const width = $derived(
    typeof props.width === "number" ? props.width : undefined
  );
</script>

<Well
  caption={typeof props.caption === "string" ? props.caption : undefined}
  picture={width}
>
  <!-- A DOM slot: Svelte's own `<slot>` is its legacy content slot. -->
  <svelte:element this={"slot"} {name}></svelte:element>
</Well>
