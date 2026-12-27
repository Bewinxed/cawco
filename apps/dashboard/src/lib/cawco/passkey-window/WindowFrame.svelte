<script lang="ts">
  /**
   * A window of the CawCo extension (apps/chrome-extension), which stands
   * outside the dashboard on the browser's own: whose it is, one thing said,
   * and what the person can do about it. Its words name an address or a site
   * in full, since that name is what they judge it by.
   */
  import type { Snippet } from "svelte";
  import cawcoIcon from "#lib/assets/brand/cawco-icon.png?inline";

  let {
    title,
    fact,
    children,
  }: {
    title: string;
    /** A quieter line under the title. */
    fact?: string | undefined;
    /** The acts, or what is waited for. */
    children?: Snippet;
  } = $props();
</script>

<main
  class="steps-in-page flex flex-col gap-groups p-inset text-tx"
  data-slot="passkey-window"
>
  <span class="flex items-center mark-inside">
    <img alt="" class="size-icon-20 rounded-xs" src={cawcoIcon} />
    <span class="wordmark">Caw&amp;Co</span>
  </span>
  <div class="flex flex-col gap-inside">
    <h1 class="m-0 type-title text-pretty wrap-anywhere">{title}</h1>
    {#if fact}
      <p class="m-0 type-body text-pretty wrap-anywhere text-tx-2">{fact}</p>
    {/if}
  </div>
  {@render children?.()}
</main>
