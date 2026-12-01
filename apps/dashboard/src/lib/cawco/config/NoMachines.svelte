<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import { connectWords } from "@cawco/core/words/connect";
  /**
   * A Configure page or group that is about machines, with none joined
   * yet: what is missing, why, and its one action, the way to fill it by
   * hand, Add machine (The Empty Starts Work Rule: where Caw can't start
   * it, the way to do it by hand). Filling its page (`fills`), it is the
   * panel's empty with the machines figure; in one section of a page or a
   * form, the section's glyph form.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { IconLaptop } from "#lib/icons.js";
  import { connect } from "../connect/installs.svelte";

  let {
    line,
    fills = false,
  }: {
    /** What happens once one joins ("This file lands on the first one that registers."). */
    line: string;
    /** It is all its page shows. */
    fills?: boolean;
  } = $props();
</script>

{#snippet action()}
  <Button
    aria-haspopup="dialog"
    label={connectWords.addMachine}
    onclick={(event) => connect.openNew(event.currentTarget)}
    variant="outline"
  />
{/snippet}

{#if fills}
  <EmptyState {action} {line} scene="machines" title={commonWords.noMachines} />
{:else}
  <EmptyState
    {action}
    icon={IconLaptop}
    {line}
    title={commonWords.noMachines}
  />
{/if}
