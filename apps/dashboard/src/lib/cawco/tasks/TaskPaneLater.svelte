<!--
  A task's pane (TaskPane), loaded with the first task opened beside a
  conversation: it brings the task's details, its outputs and their
  skeletons, which a conversation with no task beside it never draws.
  Awaited where it stands (Svelte's await in a component's script), so the
  server draws it in its first screen and the page hydrates it once its
  module is in, as it would have drawn it at once.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type TaskPane from "./TaskPane.svelte";

  const props: ComponentProps<typeof TaskPane> = $props();
  const { default: Pane } = await import("./TaskPane.svelte");
</script>

<Pane {...props} />
