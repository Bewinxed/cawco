<script lang="ts">
  /**
   * Home with no machine on the parts page: the real home (Home) in the
   * shell's content, light beside dark, over a fleet with its projects and
   * no machine, which its story's `beforeEach` writes in a runner of its
   * own (ShellParts.stories.ts): the home guides the reader to add one
   * (MachinesEmpty).
   */
  import Home from "#lib/cawco/home/Home.svelte";
  import SchemePair from "./SchemePair.svelte";
</script>

<SchemePair>
  {#snippet children()}
    <div
      class="flex h-190 max-h-dvh min-w-0 flex-col overflow-y-auto overscroll-contain bg-(--ground) contain-layout"
      data-slot="shell-content"
    >
      <Home variant="page" />
    </div>
  {/snippet}
</SchemePair>
