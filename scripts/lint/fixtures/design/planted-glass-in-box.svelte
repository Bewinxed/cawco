<!-- Glasses with no box round them, each where house/glass-in-box must
     report it, then what it lets stand. -->
<script lang="ts">
  import { Tabs } from "bits-ui";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";

  let { open }: { open: boolean } = $props();
</script>

{#snippet close()}
  <BarGlass form="group" />
{/snippet}

<div class="contents">
  {#if open}
    <BarGlass form="group" />
  {/if}
</div>
<div class={["hidden", open && "phone:contents"]}>
  <div data-glass></div>
  {@render close()}
</div>
<Tabs.Root class="contents">
  <Tabs.List>
    {#snippet child({ props })}
      <BarGlass {...props} form="segments" />
    {/snippet}
  </Tabs.List>
</Tabs.Root>

<div class="contents">
  <div class="flex"><BarGlass form="group" /></div>
</div>
<Tabs.Root>
  <Tabs.List>
    {#snippet child({ props })}
      <BarGlass {...props} form="segments" />
    {/snippet}
  </Tabs.List>
</Tabs.Root>
<BarGlass form="group"><span class="contents"></span></BarGlass>
