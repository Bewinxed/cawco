<script lang="ts" module>
  import { machineLabel } from "@cawco/core/machine-names";
  import { boardStore } from "../stores/board.svelte";

  /** Where a kept version came from, in words: the fleet's own row, or the machine whose edited copy an overwrite took off it. */
  export function versionSource(source: string): string {
    if (!source.startsWith("machine:")) {
      return "the fleet";
    }
    const machineId = source.slice("machine:".length);
    const machine = boardStore.machines.find(
      (row) => row.machineId === machineId
    );
    return machine ? machineLabel(machine.hostname) : machineId;
  }

  /** One superseded version as a history listing reads it, without its material. */
  export interface ListedVersion {
    createdAt: string;
    hash: string;
    id: number;
    name: string;
    /** `fleet` for the hub's own row; `machine:<machineId>` for a copy an overwrite took off it. */
    source: string;
  }
</script>

<script lang="ts">
  import { shortId } from "@cawco/core/short-id";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  /**
   * What a fleet row used to be, newest first, each one a click from being
   * the current one again. One list for every row that keeps a history and
   * has no compare of its own — a hook in its editor, a skill under its row —
   * so the two read and restore the same way.
   */
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import ShowAllVersions from "./ShowAllVersions.svelte";

  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const LATEST = 5;

  let {
    versions,
    failed,
    restoring,
    restoreFailed,
    onrestore,
  }: {
    versions: ListedVersion[];
    /** Why the list could not be read, when it could not. */
    failed?: string;
    /** The version whose restore is out. */
    restoring: number | null;
    /** The version whose last restore failed, and why: said under it. */
    restoreFailed: { id: number; reason: string } | null;
    onrestore: (version: ListedVersion) => void;
  } = $props();

  let allVersions = $state(false);
  const visibleVersions = $derived(
    allVersions ? versions : versions.slice(0, LATEST)
  );
</script>

<p data-slot="note" class="max-w-measure type-meta text-tx-2">
  Every save keeps what it replaced. Restoring writes an old version back as
  this one.
</p>
<!-- Rows that come and go (Show all, a restore's new version) go through
     reflow, what follows sliding. -->
<div class="flex flex-col gap-space-2" {@attach reflow()}>
  {#if failed}
    <p class="type-meta text-caution" role="alert">{failed}</p>
  {:else if versions.length === 0}
    <p data-slot="note" class="max-w-measure type-meta text-tx-2">
      Nothing has been saved over yet.
    </p>
  {:else}
    <!-- Rows on the card's own surface, parted by the hairline (DESIGN.md,
         The Frame Recesses Rule: no well inside the card). -->
    <ul class="flex flex-col m-0 p-0 list-none">
      {#each visibleVersions as version (version.id)}
        <li
          class="flex flex-wrap items-center justify-between gap-space-2 py-space-2 not-first:border-t not-first:border-t-ui"
          data-flip
          data-bones-row
        >
          <span class="flex flex-col gap-space-1">
            <span class="type-label text-tx">{version.name}</span>
            <Facts class="max-w-measure" data-slot="note">
              <span>{new Date(version.createdAt).toLocaleString()}</span>
              <span>from {versionSource(version.source)}</span>
              <code class="type-code leading-sm">{shortId(version.hash)}</code>
            </Facts>
          </span>
          <Button
            disabled={restoring !== null && restoring !== version.id}
            failed={restoreFailed?.id === version.id}
            label="Restore"
            onclick={() => onrestore(version)}
            pending={restoring === version.id}
            pendingLabel="Restoring…"
            size="sm"
            variant="neutral"
          />
          <RowFault
            class="basis-full"
            reason={restoreFailed?.id === version.id
              ? restoreFailed.reason
              : null}
          />
        </li>
      {/each}
    </ul>
    {#if versions.length > LATEST}
      <ShowAllVersions bind:all={allVersions} total={versions.length} />
    {/if}
  {/if}
</div>
