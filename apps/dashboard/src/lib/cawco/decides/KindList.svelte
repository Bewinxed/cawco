<script lang="ts">
  /**
   * Kinds of choice's kinds, one row each (KindRow), on one grid whose
   * columns every row shares; under the panel's small width a row's last
   * column goes under its name.
   */
  import type { WhoDecides } from "./decides.svelte";
  import KindRow from "./KindRow.svelte";

  let {
    who,
    named,
  }: {
    who: WhoDecides;
    /** The projects' names, by their ids. */
    named: (projects: string[]) => string[];
  } = $props();
</script>

<ul
  class="m-0 grid list-none grid-cols-(--kind-cols) gap-x-space-3 p-0 @max-sm/kinds:grid-cols-(--kind-cols-narrow)"
  style:--kind-cols="var(--spacing-lead) minmax(0, 1fr) auto auto"
  style:--kind-cols-narrow="var(--spacing-lead) minmax(0, 1fr) auto"
>
  {#each who.kinds as kind (kind.id)}
    <KindRow {kind} {named} {who} />
  {/each}
</ul>
