<script lang="ts">
  import type { FleetReportSection } from "@cawco/core/fleet";
  import { harnessLabel } from "@cawco/core/harness/kinds";
  import { machineLabel } from "@cawco/core/machine-names";
  import { commonWords } from "@cawco/core/words/common";
  import { Button } from "#lib/components/ui/button/index.js";
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import {
    MachineRow,
    machineHue,
    machineIcon,
  } from "#lib/components/ui/machine-row/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { IconInfo, IconRefresh, IconWarningTriangle } from "#lib/icons.js";
  /**
   * Where one row has landed: "2/2 machines" on the row, and machine by
   * machine in the popover. A machine that refused it opens the full fault —
   * the same reading, remedy and retry the row's own alert gives — rather than
   * the raw string the machine printed.
   *
   * The chip's live mark gives way (the house glyph swap) between refused, landed everywhere and a
   * sync on its way (--duration-fast) while its tint turns over --duration-slow.
   */
  import { failureWords } from "#lib/platform/hub-read.js";
  import AddMachineLink from "../connect/AddMachineLink.svelte";
  import FleetFault from "../FleetFault.svelte";
  import { syncFleet } from "../fleet";
  import { rowCauseOf, serverDownLine } from "../fleet-faults";
  import { machineOs } from "../machine";
  import type { Machine } from "../stores/board.svelte";

  let {
    machines,
    kind,
    name,
    what,
    syncing = false,
  }: {
    machines: Machine[];
    /** Which record of the machine's report this row lives in. */
    kind: FleetReportSection;
    /** The row's key in that record; ignored for the singular memory row. */
    name: string;
    what: string;
    /** A sync of the whole fleet was asked for and has not answered yet. */
    syncing?: boolean;
  } = $props();

  const stateOf = (machine: Machine) =>
    kind === "memory" ? machine.fleet?.memory : machine.fleet?.[kind]?.[name];

  const applied = $derived(
    machines.filter((machine) => stateOf(machine)?.state === "applied").length
  );
  const failed = $derived(
    machines.filter((machine) =>
      ["failed", "needs-auth"].includes(stateOf(machine)?.state ?? "")
    ).length
  );

  const SAID: Record<string, string> = {
    applied: "Has it",
    failed: "Refused it",
    removed: "Taken off",
    "needs-auth": "Needs sign-in",
    unsupported: "Not supported",
    disabled: "Disabled",
    pending: "Connecting",
  };

  /** The chip's live mark for each of its glyphs. */
  const GLYPH = { busy: "working", done: "done", fail: "failed" } as const;

  const mark = $derived.by((): "fail" | "done" | "busy" | "none" => {
    if (syncing) {
      return "busy";
    }
    if (failed > 0) {
      return "fail";
    }
    return machines.length > 0 && applied === machines.length ? "done" : "none";
  });

  let asked = $state<Record<string, boolean>>({});

  /** Why a machine's last sync request failed, said under its row; its button shows no check. */
  let refused = $state<Record<string, string>>({});

  async function resync(machine: Machine) {
    asked[machine.machineId] = true;
    delete refused[machine.machineId];
    try {
      await syncFleet(machine.machineId);
    } catch (error) {
      refused[machine.machineId] = failureWords(error);
    } finally {
      delete asked[machine.machineId];
    }
  }
</script>

<Popover.Root>
  <Popover.Trigger
    aria-label="{what}: on {applied} of {machines.length} machines{failed > 0
      ? `, ${failed} refused`
      : ''}"
    class="flex-none"
    data-fail={failed > 0 ? "" : undefined}
    look="state"
  >
    <span
      data-slot="glyph"
      aria-hidden="true"
      class="group inline-grid w-icon-16 flex-none glyph-none:w-0 glyph-none:-me-inside motion-safe:transition-[width,margin] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
      data-box
      data-glyph={mark}
    >
      <GlyphSwap shows={mark === "none" ? null : mark}>
        {#snippet glyph(shown)}
          <LiveDot status={GLYPH[shown]} />
        {/snippet}
      </GlyphSwap>
    </span>
    <!-- A machine catching up ticks the count over rather than swapping it. -->
    <span data-slot="count" class="num text-inherit"
      ><MorphText steady text="{applied}/{machines.length}" /></span
    >
    <span>machines</span>
  </Popover.Trigger>
  <Popover.Content
    align="end"
    class="max-w-layer-room"
    gap="items"
    height="available"
    overflow="scroll"
    width="widest"
  >
    {#if machines.length === 0}
      <p class="type-meta py-items text-tx-2">
        <AddMachineLink>{commonWords.noMachines}</AddMachineLink>. This lands on
        the first one that registers.
      </p>
    {/if}
    {#each machines as machine, index (machine.machineId)}
      {const item = $derived(stateOf(machine))}
      {const online = $derived(machine.status === "online")}
      <div data-slot="machine" class="flex flex-col gap-items">
        <div class="flex min-h-control-lg items-center gap-items py-items">
          <MachineRow
            hue={machineHue(index, online)}
            icon={machineIcon(machine.os)}
            meta={[
              SAID[item?.state ?? ""] ?? "Not reported",
              machineOs(machine.os).label,
              !online && "offline",
            ]}
            name={machineLabel(machine.hostname)}
            presence={online ? "online" : "off"}
          >
            {#snippet trailing()}
              {#if item?.state === "failed"}
                <LiveDot data-slot="mark" status="failed" />
              {:else if item?.state === "applied"}
                <LiveDot data-slot="mark" status="done" />
              {:else}
                {const syncing = $derived(asked[machine.machineId] === true)}
                <Button
                  aria-label="Sync {machineLabel(machine.hostname)}"
                  data-slot="sync"
                  disabled={!online}
                  failed={refused[machine.machineId] !== undefined}
                  icon={IconRefresh}
                  label="Sync"
                  onclick={() => resync(machine)}
                  pending={syncing}
                  pendingLabel="Syncing…"
                  size="xs"
                  variant="ghost"
                />
              {/if}
            {/snippet}
          </MachineRow>
        </div>
        {#if kind === "mcp"}
          {#each Object.entries(machine.fleet?.mcpByHarness ?? {}) as [harness, rows] (harness)}
            {const runtime = $derived(rows?.[name])}
            {const down = $derived(
              runtime?.state === "failed"
                ? serverDownLine(runtime.detail)
                : undefined
            )}
            {#if runtime}
              <p
                data-slot="note"
                class="flex items-start gap-items pt-0 pb-items type-meta wrap-anywhere text-tx-2"
              >
                <span
                  >{harnessLabel(harness)}: {SAID[runtime.state]}{runtime.detail
                    ? `. ${down ?? runtime.detail}`
                    : ""}</span
                >
              </p>
            {/if}
          {/each}
        {/if}
        {#if refused[machine.machineId]}
          <p
            data-rollout-chip-refused
            data-slot="note"
            class="mark-line flex items-start gap-items pt-0 pb-items type-meta wrap-anywhere text-danger animate-fade-in"
            role="alert"
          >
            <span class="mark-cell"
              ><IconWarningTriangle class="size-icon-16 flex-none" /></span
            >
            <span>{refused[machine.machineId]}</span>
          </p>
        {/if}
        {#if item?.state === "failed"}
          <FleetFault
            group={{
              origin: "machine",
              cause: rowCauseOf(kind, item.detail),
              scope: kind,
              machineId: machine.machineId,
              faults: [
                {
                  origin: "machine",
                  scope: kind,
                  key: kind === "memory" ? "" : name,
                  machineId: machine.machineId,
                  detail: item.detail,
                  cause: rowCauseOf(kind, item.detail),
                },
              ],
            }}
            {machines}
          />
        {:else if item?.detail}
          <!-- A detail on a row that did not fail is a note, not an error. -->
          <p
            data-slot="note"
            class="mark-line flex items-start gap-items pt-0 pb-items type-meta wrap-anywhere text-tx-2"
          >
            <span class="mark-cell"
              ><IconInfo class="size-icon-16 flex-none" /></span
            >
            <span>{item.detail}</span>
          </p>
        {/if}
      </div>
    {/each}
  </Popover.Content>
</Popover.Root>
