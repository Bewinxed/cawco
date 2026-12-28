<script lang="ts">
  import type { BinaryUpdatePhase } from "@cawco/core/binary-updates";
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { PROBE_CAPABILITIES } from "@cawco/core/capabilities";
  import { detach } from "@cawco/core/detach";
  import { machineLabel } from "@cawco/core/machine-names";
  import { connectWords } from "@cawco/core/words/connect";
  import {
    workspaceNeedsDetails,
    workspaceNeedsRow,
    workspaceNeedsWords,
    workspaceViewWords,
  } from "@cawco/core/words/workspace-needs";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  /**
   * The machines as a list: every install under way or waiting on the
   * person first (connect/InstallRow: the place Add machine's work is
   * parked, one press back into its window), then each machine (its menu on
   * right-click or long-press: update, reload, log in, unlock, forget), a
   * machine being brought back drawn as its install's row in its own place,
   * then Add machine. With no machine yet it is the empty fleet's compact
   * form: one line and the two ways in, each opening Add machine on its
   * route. The list reflows as rows come and go (Nothing Jumps). Shown in
   * the wide bar's Machines popover and in the phone's sidebar; the popover
   * stays open under Add machine's window, so an install's row arrives in
   * it as the install starts and the window parks into it.
   */
  import {
    type MachinePresence,
    MachineRow,
    machineHue,
    machineIcon,
  } from "#lib/components/ui/machine-row/index.js";
  import { IconPlus } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { barGlass } from "./bar-glass.svelte";
  import InstallRow from "./connect/InstallRow.svelte";
  import { connect } from "./connect/installs.svelte";
  import { CONNECT_WAYS } from "./connect/ways";
  import { retryFleetItems } from "./fleet";
  import { signInsWaiting } from "./fleet-faults";
  import { home } from "./home/home-state.svelte";
  import { answeredOr } from "./hub/control";
  import { answerMachine, waitingMachines } from "./hub-auth.svelte";
  import ItemFaults from "./ItemFaults.svelte";
  import MachineMenu from "./MachineMenu.svelte";
  import { pausedWords } from "./machine-pause";
  import RowFault from "./RowFault.svelte";
  import SignInWaits from "./SignInWaits.svelte";
  import { boardStore, type Machine } from "./stores/board.svelte";
  import { machineControl } from "./stores/machines";
  import { cellFor } from "./updates/model";
  import { updates } from "./updates/updates.svelte";

  let {
    edges = false,
  }: {
    /**
     * Its rows run to its surface's edges (the sidebar, the machines card),
     * their words on its inset (`row-inset`), a bare glyph centred in the
     * column a machine's tile fills, so every row's words start on one edge.
     */
    edges?: boolean;
  } = $props();
  /** A row's own room: a list row running to its surface's edges, or a row with its own pads. */
  const rowPad = $derived(
    edges ? "row-inset gap-items" : "w-full gap-items px-items"
  );
  /** The glyph's box: at the edges the column a machine's tile fills, else the glyph's own. */
  const glyphBox = $derived(edges ? "w-lead" : "w-icon-16");

  /** Each machine the fleet lists that an install is bringing back: its row is that install's. */
  const returning = $derived(
    new Map(
      connect.band.flatMap((one) =>
        one.returning === null ? [] : [[one.returning, one] as const]
      )
    )
  );
  /** The installs with no machine row of their own to grow out of. */
  const newcomers = $derived(
    connect.band.filter(
      (one) =>
        one.returning === null ||
        !boardStore.machines.some(
          (machine) => machine.machineId === one.returning
        )
    )
  );

  /** The waiting machine an answer is on its way for, and the hub's refusal of the last. */
  let answering = $state<string | null>(null);
  let admitRefused = $state<string | undefined>(undefined);
  async function answer(machineId: string, admit: boolean) {
    answering = machineId;
    admitRefused = undefined;
    try {
      await answerMachine(machineId, admit);
    } catch (error) {
      admitRefused = failureWords(error);
    } finally {
      answering = null;
    }
  }

  const liveOn = (machineId: string): number =>
    boardStore.runningInstances.filter((row) => row.machineId === machineId)
      .length;
  /** The row's dot: down, up but in trouble, or fine. */
  function presenceOf(up: boolean, fault: string | undefined): MachinePresence {
    if (!up) {
      return "off";
    }
    return fault ? "away" : "online";
  }
  /*
   * Opened onto one machine (bar-glass `showMachine`): the list on screen
   * brings its row into view and focuses it, and the ask is spent. Each
   * list asks only after it has drawn; a hidden one (the sidebar while the
   * card shows them) has nothing on screen and leaves it to the other.
   */
  $effect(() => {
    const id = barGlass.machine;
    // Read so a list that was hidden looks again when the card changes.
    const card = barGlass.open;
    if (!id || boardStore.machines.length === 0 || card === undefined) {
      return;
    }
    if (!boardStore.machines.some((each) => each.machineId === id)) {
      // Gone from the fleet: nothing to open onto, and no later opening of
      // the machines should land on it.
      barGlass.machine = null;
      return;
    }
    const row = [
      ...document.querySelectorAll<HTMLElement>(
        `li[data-machine="${CSS.escape(id)}"] [data-slot="row"]`
      ),
    ].find((each) => each.checkVisibility());
    if (!row) {
      return;
    }
    barGlass.machine = null;
    row.focus({ preventScroll: true });
    bringIntoView(row);
  });

  const faultOf = (machineId: string): string | undefined =>
    home.exceptions.find((entry) => entry.machineId === machineId)?.text;

  /**
   * An update under way says where it stands on the machine's row, in the
   * Update cell's words, on the machine's word; one that failed says why
   * under the row, with Retry where a retry is the person's to make.
   */
  const MOVING = new Set<BinaryUpdatePhase>([
    "ready",
    "downloading",
    "installing",
    "waiting-sessions",
    "waiting-for-hub",
    "failed",
    "failed-rolled-back",
  ]);
  $effect(() => {
    if (!(updates.policy || updates.problem)) {
      detach(updates.loadPolicy(), "loadPolicy");
    }
  });
  function updateOf(machine: Machine) {
    const phase =
      machine.status === "online" ? machine.binaryUpdate?.phase : undefined;
    // A keeper kept from its restart stops every session start here, whatever the update's phase.
    if (!(
      updates.policy &&
      phase &&
      (MOVING.has(phase) || machine.binaryUpdate?.sessiondKept)
    )) {
      return null;
    }
    return cellFor(machine, updates.policy);
  }
  /**
   * What the machine lacks for a delegate's workspace, or why it can't make
   * one, as its report says (agent boundary/host-needs.ts), the command that
   * fixes it in a well of its own with Copy, under Show details where each
   * tool was looked for or what the refused program printed. On Fleet alone,
   * where the machines are what the page is about: nothing but a delegate
   * waits on it, a delegate's refusal says it whole, and in the sidebar it
   * stood as an alarm beside a session that ran without any of it.
   */
  function needsOf(machine: Machine) {
    const needs = machine.machineCapabilities?.items.find(
      (item) => item.id === "workspace"
    );
    if (edges || !needs || needs.available) {
      return null;
    }
    const missing = needs.missing ?? [];
    return {
      reason:
        needs.blocked?.why ?? workspaceNeedsRow(missing, needs.installCommand),
      command: needs.installCommand,
      details: needs.blocked?.said ?? workspaceNeedsDetails(missing),
      // A refused view is tried again at once on the person's word; the
      // machine's own looks notice a fix too.
      again: needs.blocked
        ? async () => {
            answeredOr(
              machine.machineId,
              await machineControl(machine.machineId, PROBE_CAPABILITIES, [])
            );
          }
        : undefined,
    };
  }
  function updateFault(machine: Machine) {
    const refused = updates.refusalOf(machine);
    if (refused) {
      return refused;
    }
    const cell = updateOf(machine);
    if (!cell?.fail) {
      return null;
    }
    const said = machine.binaryUpdate?.error;
    return {
      reason: said ? `${cell.text} ${said}` : cell.text,
      again: cell.buttons.includes("retry")
        ? () => updates.installNow(machine)
        : undefined,
    };
  }
</script>

{#if waitingMachines().length > 0}
  <!-- Machines waiting to be admitted (hub hub-auth.ts): first, as they wait
       on you. In a narrow list the answers take a line of their own under the
       machine, so nothing of what is being let in is cut. -->
  <ul
    data-slot="list"
    class="@container/waiting mx-0 mt-0 mb-groups flex list-none flex-col gap-0 p-0"
  >
    {#each waitingMachines() as machine (machine.machineId)}
      {const name = $derived(
        machineLabel(machine.hostname ?? machine.machineId)
      )}
      <li
        data-slot="row"
        class={[
          "row-fill press-tint flex min-h-control-sm items-center gap-y-items rounded-sm py-inside text-tx transition-control @max-phone/waiting:flex-wrap coarse:min-h-control-lg",
          rowPad,
        ]}
        data-waiting={machine.machineId}
      >
        <MachineRow
          hue={machineHue(0, false)}
          icon={machineIcon(machine.platform ?? "")}
          meta={["Waits to be admitted", machine.address]}
          {name}
          presence="away"
        />
        <div class="ms-auto flex-none @max-phone/waiting:basis-full">
          <ActRow
            likely={{
              "aria-label": `Admit ${name}`,
              disabled: answering !== null,
              label: "Admit",
              onclick: () => answer(machine.machineId, true),
              pending: answering === machine.machineId,
            }}
            other={{
              "aria-label": `Deny ${name}`,
              disabled: answering !== null,
              label: "Deny",
              onclick: () => answer(machine.machineId, false),
            }}
          />
        </div>
      </li>
    {/each}
  </ul>
  {#if admitRefused}
    <RowFault reason={admitRefused} />
  {/if}
{/if}
{#if newcomers.length > 0}
  <!-- Installs under way or waiting on the person: each one press back into its window. -->
  <ul
    data-slot="list"
    data-installs
    class="mx-0 mt-0 mb-items flex list-none flex-col gap-0 p-0"
    {...reflow()}
  >
    {#each newcomers as install, index (install.id)}
      <li data-install={install.id}>
        <InstallRow {index} {install} />
      </li>
    {/each}
  </ul>
{/if}
{#if boardStore.machines.length === 0}
  <!-- No machine yet: the empty fleet's two ways in, as rows. -->
  <p
    class={[
      "m-0 pb-items type-meta text-tx-2",
      edges ? "px-inset" : "px-items",
    ]}
  >
    Connect a machine to run sessions
  </p>
  <ul data-slot="list" class="m-0 flex list-none flex-col gap-0 p-0">
    {#each CONNECT_WAYS as way (way.route)}
      {const Icon = $derived(way.icon)}
      <li>
        <button
          data-slot="row"
          aria-haspopup="dialog"
          class={[
            "select-none row-fill flex min-h-control-sm items-center rounded-sm py-inside text-start text-tx transition-control coarse:min-h-control-lg press-tint focus-inset",
            rowPad,
          ]}
          onclick={(event) => connect.openNew(event.currentTarget, way.route)}
          type="button"
        >
          <span
            data-slot="glyph"
            class={["inline-grid flex-none place-items-center", glyphBox]}
            style:color={way.hue}><Icon class="size-icon-16" /></span
          >
          <span data-slot="words" class="flex min-w-0 flex-col">
            <span data-slot="name" class="type-label text-tx">{way.name}</span>
            <span data-slot="meta" class="type-meta text-tx-2">{way.meta}</span>
          </span>
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <!-- The fleet's servers waiting on a sign-in: once for the fleet, ahead of its machines. -->
  <SignInWaits names={signInsWaiting(boardStore.machines)} />
  <ul
    data-slot="list"
    class="m-0 flex list-none flex-col gap-0 p-0"
    {...reflow()}
  >
    {#each boardStore.machines as machine, index (machine.machineId)}
      {const up = $derived(machine.status === "online")}
      {const live = $derived(liveOn(machine.machineId))}
      {const fault = $derived(faultOf(machine.machineId))}
      {const update = $derived(updateOf(machine))}
      {const updateFailed = $derived(updateFault(machine))}
      {const needs = $derived(up ? needsOf(machine) : null)}
      {const back = $derived(returning.get(machine.machineId))}
      <li
        data-machine={machine.machineId}
        style:--fault-end={edges ? "var(--inset)" : "var(--spacing-items)"}
        style:--fault-indent={edges ? "var(--inset)" : "var(--spacing-items)"}
      >
        {#if back}
          <!-- A machine coming back: its own row grows into its install's, its name kept. -->
          <InstallRow {index} install={back} os={machine.os ?? ""} />
        {:else}
          <MachineMenu {machine}>
            <div
              data-slot="row"
              class={[
                "row-fill flex min-h-control-sm items-center rounded-sm py-inside text-tx transition-control coarse:min-h-control-lg press-tint focus-inset",
                rowPad,
              ]}
              tabindex="-1"
            >
              <MachineRow
                hue={machineHue(index, up)}
                icon={machineIcon(machine.os ?? "")}
                meta={[
                  `${live} live`,
                  pausedWords(machine),
                  fault,
                  update && !update.fail ? update.text : undefined,
                ]}
                name={machineLabel(machine.hostname)}
                presence={presenceOf(up, fault)}
              />
            </div>
          </MachineMenu>
          <RowFault again={updateFailed?.again} reason={updateFailed?.reason} />
          <!-- What a delegate's workspace needs here and the machine lacks: how to install it. -->
          <RowFault
            again={needs?.again}
            againLabel={workspaceViewWords.checkAgain}
            againPending={workspaceViewWords.checking}
            command={needs?.command}
            copyLabel={workspaceNeedsWords.copyCommand}
            data-workspace-needs
            details={needs?.details}
            reason={needs?.reason}
          />
          <!-- Its last fleet delta refused, in the machine's own words under Show details. -->
          <RowFault
            data-sync-fault
            details={machine.fleetSync?.state === "nacked"
              ? machine.fleetSync.error
              : undefined}
            reason={machine.fleetSync?.state === "nacked"
              ? "It refused the fleet's last change. CawCo sends it again on its own."
              : undefined}
          />
          <ItemFaults
            items={boardStore.fleetFaultsOf(machine.machineId)}
            retry={(ids) => retryFleetItems(machine.machineId, ids)}
          />
        {/if}
      </li>
    {/each}
  </ul>
  <button
    data-slot="row"
    data-add
    class={[
      "select-none mark-line row-fill press-tint focus-inset flex min-h-control-sm items-center rounded-sm py-inside text-start type-label text-tx-2 transition-control coarse:min-h-control-lg",
      rowPad,
    ]}
    onclick={(event) => connect.openNew(event.currentTarget)}
    type="button"
  >
    <span
      aria-hidden="true"
      class={["inline-grid flex-none place-items-center", glyphBox]}
      data-box><IconPlus class="size-icon-16" /></span
    >
    <span>{connectWords.addMachine}</span>
  </button>
{/if}
