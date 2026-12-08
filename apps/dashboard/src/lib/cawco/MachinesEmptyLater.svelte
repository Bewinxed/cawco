<!--
  The empty fleet's guide (MachinesEmpty), loaded with the first fleet that
  has no machine online: it brings the empty state's figures, which a fleet
  with a machine never draws. Awaited where it stands (Svelte's await in a
  component's script), so the server draws it in its first screen and the
  page hydrates it once its module is in, as it would have drawn it at once.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type MachinesEmpty from "./MachinesEmpty.svelte";

  const props: ComponentProps<typeof MachinesEmpty> = $props();
  const { default: Empty } = await import("./MachinesEmpty.svelte");
</script>

<Empty {...props} />
