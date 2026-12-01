<script lang="ts">
  /**
   * The command a tray hands the network's admin: a copy box where the page
   * may write the clipboard (`copy`), else the command alone, selectable
   * whole.
   */
  import CopyBox from "#lib/cawco/CopyBox.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";

  let { command, copy }: { command: string; copy: boolean } = $props();
</script>

{#if copy}
  <div class="flex min-w-0 [&>*]:min-w-0 [&>*]:flex-auto">
    <CopyBox label="Command for your admin" text={command} wrap />
  </div>
{:else}
  <code
    class={wellVariants({
      look: "code",
      class: "block min-w-0 whitespace-pre-wrap select-all",
    })}>{command}</code
  >
{/if}
