<!--
  A comment's thread as a bottom sheet (ThreadSheet), loaded with the first
  thread a comment chip opens on a phone: it brings the kit's drawer (vaul),
  which a chip standing closed in a line of words never draws. Awaited where
  it stands (Svelte's await in a component's script), so the sheet rises
  once its module is in, as it would have risen at once.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type ThreadSheet from "./ThreadSheet.svelte";

  const props: ComponentProps<typeof ThreadSheet> = $props();
  const { default: Sheet } = await import("./ThreadSheet.svelte");
</script>

<Sheet {...props} />
