<script lang="ts">
  // house/row-primary-yields: a seat holding a claim that does not yield,
  // in each row of an each, is reported; one that yields, or that stands
  // in one row alone, is left.
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";

  const fixed = claimPrimary();
  const yielding = claimPrimary({ yields: true });
  const picked = $derived(Math.random() > 0.5 ? fixed : undefined);
  let open = $state(0);
  const rows = [{ id: "a" }, { id: "b" }];
</script>

{#snippet act()}
  <Button label="Save" seat={fixed} />
{/snippet}

{#snippet held()}
  {@render act()}
{/snippet}

{#each rows as row, index (row.id)}
  <Button label="Save" seat={fixed} />
  <Button label="Save" seat={picked} />
  <Button label="Save" seat={claimPrimary()} />
  <Button label="Save" seat={row.id ? fixed : yielding} />
  {@render held()}
  <Button label="Save" seat={yielding} />
  <Button label="Save" seat={claimPrimary({ yields: true })} />
  <Button label="Save" seat={row.id === "b" ? fixed : undefined} />
  {#if index === open && row.id}
    <Button label="Save" seat={fixed} />
  {/if}
  {#if index === row.id.length}
    <Button label="Save" seat={fixed} />
  {/if}
{:else}
  <Button label="Save" seat={fixed} />
{/each}

<Button
  label="Save"
  onclick={() => {
    open += 1;
  }}
  seat={fixed}
/>
