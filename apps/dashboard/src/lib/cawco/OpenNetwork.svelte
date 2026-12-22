<script lang="ts">
  /**
   * The way from a hub that answers on its own computer alone to one other
   * devices reach (hub open-network.ts): what it opens and what each device
   * meets, said before the press that does it. It stands wherever a second
   * device or machine is added: Configure › Devices, and Add machine's
   * command way.
   */
  import { detach } from "@cawco/core/detach";
  import { listensWords } from "@cawco/core/words/listens";
  import { onMount } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import ErrorText from "./ErrorText.svelte";
  import { network, openToNetwork, readNetwork } from "./open-network.svelte";

  /** `line`: why it stands here. */
  let { line }: { line: string } = $props();

  /** The press that opens; the one before it only says what that does. */
  const primary = claimPrimary();
  let asking = $state(false);

  onMount(() => {
    detach(readNetwork(), "readNetwork");
  });

  const SCHEME = /^https?:\/\//u;
</script>

<div data-slot="open-network" class="flex flex-col gap-items">
  <div class="flex flex-wrap items-center gap-items">
    <p class="m-0 min-w-0 flex-1 type-body text-pretty text-tx">{line}</p>
    {#if !asking}
      <Button
        class="flex-none"
        label={listensWords.open}
        onclick={() => {
          asking = true;
        }}
        size="sm"
        variant="neutral"
      />
    {/if}
  </div>
  {#if asking}
    <Unfold
      ><div
        class={elevatedVariants({
          look: "inset",
          class: "flex max-w-measure flex-col gap-items",
        })}
      >
        {#if network.addresses?.length === 0}
          <p class="m-0 type-body text-pretty text-tx">
            {listensWords.noNetwork}
          </p>
        {:else}
          <p class="m-0 type-body text-tx">{listensWords.opensOn}</p>
          <ul class="flex min-h-lh flex-col gap-inside">
            {#each network.addresses ?? [] as address (address.url)}
              <li>
                <Facts>
                  <span class="type-code text-tx"
                    >{address.url.replace(SCHEME, "")}</span
                  >
                  <span>{address.label}</span>
                </Facts>
              </li>
            {/each}
          </ul>
        {/if}
        <p class="m-0 type-body text-pretty text-tx-2">{listensWords.pairs}</p>
        <div class="flex justify-end gap-items">
          <Button
            disabled={network.opening}
            label="Cancel"
            onclick={() => {
              asking = false;
            }}
            size="sm"
            variant="ghost"
          />
          <Button
            failed={network.problem !== null}
            label={listensWords.open}
            onclick={openToNetwork}
            pending={network.opening}
            pendingLabel={listensWords.opening}
            {primary}
            size="sm"
          />
        </div>
      </div></Unfold
    >
  {/if}
  {#if network.problem}
    <Unfold
      ><ErrorText
        class="type-meta text-danger"
        message={network.problem}
        title={listensWords.notOpened}
      /></Unfold
    >
  {/if}
</div>
