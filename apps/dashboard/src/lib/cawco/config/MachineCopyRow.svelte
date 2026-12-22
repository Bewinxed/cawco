<script lang="ts">
  import { machineLabel } from "@cawco/core/machine-names";
  import { memoryWords as words } from "@cawco/core/words/memory";
  import MachineAway from "#lib/cawco/MachineAway.svelte";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  /**
   * One machine in an editor's Per machine list: its row, and when its copy
   * drifted, Compare, Adopt this copy and Send ours; why a settle was
   * refused or waits for the machine; what it reported failing; and its
   * copy folded open under it, read and diffed against ours.
   */
  import type { Fact } from "#lib/components/ui/facts/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import {
    MachineRow,
    machineHue,
    machineIcon,
  } from "#lib/components/ui/machine-row/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import type { Machine } from "../stores/board.svelte";
  import type { MachineCopies } from "./machine-copies.svelte";

  let {
    copies,
    machine,
    index,
    slot,
    meta,
    acts,
    drifted,
    detail,
    oncompare,
    onadopt,
    onsend,
    reading,
    noCopy,
    diff,
    foldSlot,
    swapSlot,
  }: {
    copies: MachineCopies;
    machine: Machine;
    /** Its place in the list, which picks its hue. */
    index: number;
    /** The row's data-slot. */
    slot: string;
    /** Where its copy stands, its OS, and whether it is online: each a fact of its own (ui/facts). */
    meta: readonly Fact[];
    /** Its settles stand: Adopt this copy, and when it `drifted`, Compare and Send ours. */
    acts: boolean;
    drifted: boolean;
    /** What it reported failing, drawn under its row. */
    detail: string | undefined;
    oncompare: () => void;
    onadopt: () => void;
    onsend: () => void;
    /** What its copy says while it is read, and when it has none. */
    reading: string;
    noCopy: string;
    /** Ours, the file it diffs as, and what ours is keyed on (its hash). */
    diff: { filePath: string; oldContent: string; hash: string };
    foldSlot?: string;
    swapSlot?: string;
  } = $props();

  const at = $derived(machine.machineId);
  const online = $derived(machine.status === "online");
  const comparingThis = $derived(copies.comparing === at);
  const settle = $derived(copies.settling[at]);
</script>

<li
  data-slot={slot}
  class="flex flex-col gap-items py-items not-first:border-t not-first:border-t-ui"
>
  <div class="relative flex flex-wrap items-center gap-x-items gap-y-items">
    <MachineRow
      hue={machineHue(index, online)}
      icon={machineIcon(machine.os)}
      {meta}
      name={machineLabel(machine.hostname)}
      presence={online ? "online" : "off"}
    />
    {#if acts}
      <span
        data-slot="acts"
        class="flex flex-wrap gap-items"
        in:crossIn
        out:crossOut
      >
        {#if drifted}
          <Button
            disabled={!online}
            onclick={oncompare}
            size="sm"
            aria-expanded={comparingThis}
          >
            {comparingThis ? words.hide : words.compare}
          </Button>
        {/if}
        <Button
          disabled={!online || settle === "push"}
          failed={at in copies.settleFailed}
          label={words.adoptCopy}
          onclick={onadopt}
          pending={settle === "adopt"}
          pendingLabel={words.adopting}
          size="sm"
          variant="neutral"
        />
        {#if drifted}
          <Button
            disabled={!online || settle === "adopt"}
            failed={at in copies.settleFailed}
            label={words.sendOurs}
            onclick={onsend}
            pending={settle === "push"}
            pendingGlyph="sending"
            pendingLabel={words.sending}
            size="sm"
            variant="neutral"
          />
        {/if}
      </span>
    {/if}
  </div>
  <RowFault reason={copies.settleFailed[at]} />
  <MachineAway away={copies.waits.away(`settle:${at}`)} />
  {#if detail}
    <Unfold
      ><pre
        class={wellVariants({
          look: "code",
          class: "max-h-24 overflow-auto wrap-anywhere whitespace-pre-wrap",
        })}>{detail}</pre></Unfold
    >
  {/if}
  {#if comparingThis}
    <!-- Its copy folds open under its row; reading cross-fades to what was
         read as the box follows. -->
    <Unfold
      ><div data-slot={foldSlot} class="flex flex-col gap-items">
        <div
          data-slot={swapSlot}
          class="relative flex flex-col"
          {@attach morph()}
        >
          {#if copies.waits.away(`peek:${at}`)}
            <MachineAway away={copies.waits.away(`peek:${at}`)} />
          {:else if copies.peeking[at]}
            <p
              data-slot="note"
              class="mark-line flex items-center mark-inside type-meta max-w-measure text-tx-2"
              role="status"
              in:crossIn
              out:crossOut
            >
              <LiveDot status="loading" /><span>{reading}</span>
            </p>
          {:else if copies.unread[at]}
            <p
              class="type-meta text-caution"
              role="alert"
              in:crossIn
              out:crossOut
            >
              {copies.unread[at]}
            </p>
          {:else if copies.copies[at] === null}
            <p
              data-slot="note"
              class="type-meta max-w-measure text-tx-2"
              in:crossIn
              out:crossOut
            >
              {noCopy}
            </p>
          {:else if copies.copies[at] !== undefined}
            <div in:crossIn out:crossOut>
              {#key `${at}:${diff.hash}`}
                <DiffView
                  filePath={diff.filePath}
                  newContent={copies.copies[at] ?? ""}
                  oldContent={diff.oldContent}
                />
              {/key}
            </div>
          {/if}
        </div>
      </div></Unfold
    >
  {/if}
</li>
