<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import CopyButton from "#lib/components/ui/copy-button/copy-button.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  /**
   * Show details (gradual revelation): a ghost text link that unfolds, in
   * the tray, the state's few facts, drawn by their marks, and on a failure
   * what came back word for word, in a well that selects whole, with Copy
   * where this page has a clipboard. Its foot ends the work, the only thing
   * that does: Stop while it sets up, Remove once live, each asked in place
   * with its cost named before the press (DESIGN.md, Voice).
   *
   * `part`: the link alone (it stands in the actions' row on a desk), the
   * fold alone (under that row), or both, the link over its fold.
   */
  import FactList from "../../FactList.svelte";
  import { hasClipboard } from "./FlowObject.svelte";
  import type { AddressFlow } from "./flow.svelte";
  import { factsFor, rawFor } from "./flow-words";

  let {
    flow,
    part = "both",
    open = $bindable(false),
    foldId,
  }: {
    flow: AddressFlow;
    part?: "link" | "fold" | "both";
    open?: boolean;
    /** The fold's id, one for the link and the fold where they stand apart. */
    foldId: string;
  } = $props();
  const clipboard = hasClipboard();
  const removing = $derived(flow.step === "done");
  const failed = $derived(flow.step === "failed");
  const cost = $derived(
    removing
      ? `Remove the word address? ${flow.name} leaves ${flow.facts.domain} and ${flow.address} stops answering. Its entry stays in the machines list as offline until an admin deletes it.`
      : `Stop setting up? ${flow.name} signs out. Anything it joined stays in the machines list as offline until an admin deletes it.`
  );
</script>

<!-- The fold opens and closes on the house's fold (`Unfold`), the tray's
     box following it frame by frame (motion/morph). -->
{#snippet foldOut()}
  {#if open}
    <Unfold
      ><div id={foldId} class="grid min-w-0 gap-items pt-items text-start">
        <FactList cell="w-icon-16" facts={factsFor(flow)} />
        {#if failed}
          <div class="grid min-w-0 gap-inside">
            <span class="type-label text-tx-2">What came back</span>
            <pre
              class={wellVariants({
                look: "code",
                class:
                  "focus-inset max-h-48 overflow-auto wrap-anywhere whitespace-pre-wrap select-all",
              })}
              data-slot="raw">{rawFor(flow)}</pre>
            {#if clipboard}
              <span class="flex justify-end">
                <CopyButton size="xs" text={rawFor(flow)} variant="ghost"
                  >Copy</CopyButton
                >
              </span>
            {/if}
          </div>
        {/if}
        {#if !(failed && flow.cause === "unsupported")}
          <div class="grid gap-items border-t border-t-ui pt-items">
            {#if flow.stopping}
              <Unfold
                ><p class="m-0 type-body text-pretty text-tx">
                  {cost}
                </p></Unfold
              >
              <span class="flex flex-wrap justify-end gap-items">
                <Button
                  label="Cancel"
                  onclick={() => {
                    flow.stopping = false;
                  }}
                  size="sm"
                  variant="neutral"
                />
                <Button
                  data-stop="confirm"
                  label={removing
                    ? "Remove the word address"
                    : "Stop and sign out"}
                  onclick={() => flow.stop()}
                  size="sm"
                  variant="destructive"
                />
              </span>
            {:else}
              <span class="flex justify-start">
                <Button
                  data-stop="ask"
                  label={removing
                    ? "Remove the word address"
                    : "Stop setting up"}
                  onclick={() => {
                    flow.stopping = true;
                  }}
                  size="xs"
                  tone="muted"
                  variant="ghost"
                />
              </span>
            {/if}
          </div>
        {/if}
      </div></Unfold
    >
  {/if}
{/snippet}

{#if part === "fold"}
  {@render foldOut()}
{:else}
  <div class="grid min-w-0" data-slot="tray-details">
    <!-- At the tray's leading edge: the ghost button's pad hangs outside it, so its words stand on the edge. -->
    <span class="flex justify-start">
      <Button
        aria-controls={foldId}
        aria-expanded={open}
        class="-ms-items"
        data-tray-details
        label={open ? "Hide details" : "Show details"}
        onclick={() => {
          open = !open;
        }}
        size="xs"
        tone="muted"
        variant="ghost"
      />
    </span>
    {#if part === "both"}
      {@render foldOut()}
    {/if}
  </div>
{/if}
