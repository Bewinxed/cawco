<script lang="ts">
  // house/one-primary: two claims that can stand at once on one surface are
  // reported, as is one in each row of an each; claims on exclusive
  // branches, one picked row, or a layer's own surface are left.
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import {
    Content as DialogContent,
    Root as DialogRoot,
  } from "#lib/components/ui/dialog/index.js";

  const claim = claimPrimary();
  const held = $derived(Math.random() > 0.5 ? claim : undefined);
  let open = $state(false);
  let mode = $state<"save" | "pair" | "link" | "done" | "rows" | "first">(
    "save"
  );
  let acting = $state("a");
  const rows = [{ id: "a" }, { id: "b" }];
</script>

<!-- Left: the page's own act, and every claim below stands apart from it. -->
<Button label="Save" primary={mode === "save" ? claim : undefined} />

<!-- Left: an if and its else. -->
{#if open}
  <Button label="Send" primary={mode === "pair" ? claim : undefined} />
{:else}
  <Button label="Back" primary={mode === "pair" ? claim : undefined} />
{/if}

<!-- Left: one discriminant's two values. -->
<Button label="Open link" primary={mode === "link" ? claim : undefined} />
<Button label="Done" primary={mode === "done" ? claim : undefined} />

<!-- Left: one row picked by its key, and by its index. -->
{#each rows as row, index (row.id)}
  <Button
    label="Sign in"
    primary={mode === "rows" && row.id === acting ? claim : undefined}
  />
  {#if mode === "first" && index === 0}
    {@render rowAct()}
  {/if}
{/each}

{#snippet rowAct()}
  <Button label="Answer" primary={claim} />
{/snippet}

<!-- Left: a dialog is a surface of its own. -->
<DialogRoot>
  <DialogContent>
    <Button label="Confirm" primary={claim} />
  </DialogContent>
</DialogRoot>

<!-- Reported: in each row, through a const and through a snippet rendered there. -->
{#snippet act()}
  <Button label="Retry" primary={held} />
{/snippet}
{#each rows as row (row.id)}
  <Button label="Save" primary={claim} />
  {@render act()}
  <Button label="Save" primary={row.id ? claim : undefined} />
{/each}

<!-- Reported: two claims with nothing between them. -->
<Button label="Start" primary={claim} />
