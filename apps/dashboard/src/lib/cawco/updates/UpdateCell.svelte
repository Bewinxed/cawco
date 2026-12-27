<script lang="ts">
  import type { BinaryUpdatePolicy } from "@cawco/core/binary-updates";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * One machine's Update cell: the words `cellFor` gives and the buttons that
   * go with them. A change of row cross-fades the glyph in from the pop scale
   * and morphs the words into place; no row moves.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconClock, IconDownload } from "#lib/icons.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { type Cell, cellFor, type UpdateMachine } from "./model";
  import { updates } from "./updates.svelte";

  let {
    machine,
    policy,
    cell: given,
  }: {
    machine: UpdateMachine;
    policy: BinaryUpdatePolicy;
    /** A cell to draw as given, for the states page. */
    cell?: Cell;
  } = $props();

  const cell = $derived(given ?? cellFor(machine, policy));
  /** The machine's whole error, unfolded in place under the cell. */
  let reading = $state(false);
  const refused = $derived(updates.refusalOf(machine));
</script>

<!-- The clip the words morph in stands past them, so it never cuts the badge's
     ring or the box of a button hung from the column's edge. -->
<div
  class="-mx-inset -mt-edge-stroke overflow-hidden fold-bleed px-inset pt-edge-stroke"
  {@attach morph()}
>
  {#key cell.row}
    <div
      data-slot="swap"
      class="flex flex-wrap gap-items type-label motion-safe:animate-cell-swap motion-reduce:animate-fade-in motion-reduce:anim-dur-fast {cell.fail
        ? 'items-baseline-last'
        : 'items-center'}"
    >
      {#if cell.plain}
        <span class="type-meta text-tx-2">{cell.text}</span>
      {:else if cell.text}
        {#if cell.icon === "spinner"}
          <span class="mark-line inline-flex items-center mark-inside">
            <Spinner class="shrink-0" tone="muted" />
            <span data-slot="words">{cell.text}</span>
          </span>
        {:else}
          <Badge size="cell-tall" variant={cell.fail ? "destructive" : "ghost"}>
            {#if cell.fail}
              <!-- On the words' first line when they wrap (mark-cell). -->
              <span class="mark-cell">
                <span class="size-1.5 rounded-pill bg-danger"></span>
              </span>
            {:else if cell.icon === "clock"}
              <IconClock class="shrink-0" />
            {:else if cell.icon === "download"}
              <IconDownload class="shrink-0" />
            {/if}
            <span>{cell.text}</span>
          </Badge>
        {/if}
        {#if cell.meta}
          <span data-num data-slot="meta" class="num type-meta text-tx-2"
            >{cell.meta}</span
          >
        {/if}
        {#if cell.buttons.length > 0}
          <!-- A failure's stand on a line of their own under its words, from
               the column's edge; on a phone's wide line, beside them. -->
          <div
            data-slot="actions"
            class="flex flex-wrap items-center gap-items {cell.fail
              ? 'w-full @max-phone/table:w-auto @max-phone/table:ps-items'
              : ''}"
          >
            {#each cell.buttons as button (button)}
              {#if button === "retry"}
                <Button
                  margin="first-hang-start"
                  tone="muted"
                  label="Retry"
                  onclick={() => updates.installNow(machine)}
                  size="xs"
                  variant="ghost"
                />
              {:else if button === "error"}
                <Button
                  aria-expanded={reading}
                  margin="first-hang-start"
                  tone="muted"
                  label={reading ? "Hide the error" : "Read the error"}
                  onclick={() => {
                    reading = !reading;
                  }}
                  size="xs"
                  variant="ghost"
                />
              {:else if button === "cancel"}
                <Button
                  tone="muted"
                  label="Cancel"
                  onclick={() => updates.cancel(machine)}
                  size="xs"
                  variant="ghost"
                />
              {:else}
                <Button
                  label="Install now"
                  onclick={() => updates.installNow(machine)}
                  size="xs"
                  variant="neutral"
                />
              {/if}
            {/each}
          </div>
        {/if}
      {/if}
    </div>
  {/key}
  {#if reading && cell.buttons.includes("error")}
    <Unfold
      ><pre
        class={wellVariants({
          look: "code",
          class:
            "mt-items max-h-40 overflow-auto wrap-anywhere whitespace-pre-wrap",
        })}>{cell.error ??
          machine.binaryUpdate?.error ??
          "The machine did not say why."}</pre></Unfold
    >
  {/if}
  <RowFault again={refused?.again} reason={refused?.reason} />
</div>
