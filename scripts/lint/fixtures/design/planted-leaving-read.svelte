<!-- Planted: what is read of a leaving block from state already gone, then
     what house/leaving-read lets stand. -->
<script lang="ts">
  import { rise } from "#lib/platform/arrives.js";

  let {
    note,
    shown,
    pace,
  }: {
    note: { wait: number } | null;
    shown: { kind: string; wait: number } | undefined;
    pace: { wait: number };
  } = $props();
  let held = $state<HTMLElement>();
</script>

{#snippet bar(of: { el: HTMLElement | undefined })}
  <div bind:this={of.el}>bar</div>
{/snippet}

{#if note}
  <p out:rise={{ duration: note.wait }}>note</p>
  <p transition:rise={{ delay: note.wait }}>note</p>
{/if}
{#if shown?.kind === "fail"}
  <p out:rise={{ duration: shown.wait }}>fail</p>
{/if}

{#snippet kept(of: { wait: number })}
  <div bind:this={held}>{of.wait} {held?.id}</div>
{/snippet}

{#if note}
  <p in:rise={{ duration: note.wait }}>come</p>
  <p out:rise={{ duration: pace.wait }}>go</p>
{/if}
{@render bar({ el: undefined })}
{@render kept(pace)}
