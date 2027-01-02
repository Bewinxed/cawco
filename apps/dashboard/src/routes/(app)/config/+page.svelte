<script lang="ts">
  import ConfigRail from "#lib/cawco/config/ConfigRail.svelte";
  import { edgePull } from "#lib/cawco/edge-pull.js";
</script>

<svelte:head><title>Configure</title></svelte:head>

<div
  data-slot="list"
  class="min-h-0 flex-auto overflow-y-auto fold-room-0"
  {@attach edgePull}
>
  <ConfigRail variant="list" />
</div>
