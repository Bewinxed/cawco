<script lang="ts" module>
  import { Asker, type AskHereRequest, type AskItem } from "./ask-here.svelte";
  import { projectsStore } from "./stores/projects.svelte";

  /** One question about the machines at a time, under the row it is about. */
  const machineAsks = new Asker<AskHereRequest>();
</script>

<script lang="ts">
  import { machineLabel } from "@cawco/core/machine-names";
  import { startedUnderOf } from "@cawco/core/project-membership";
  import { startedInOf } from "@cawco/core/protocol";
  import { resolveSessionTitle } from "@cawco/core/title";
  import { awaySendWords } from "@cawco/core/words/held-sends";
  import { machineWords } from "@cawco/core/words/machine";
  import type { Snippet } from "svelte";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.js";
  import {
    IconDownload,
    IconKey,
    IconPause,
    IconPlay,
    IconPlus,
    IconTrash,
  } from "#lib/icons.js";
  import { goto } from "$app/navigation";
  import AskHere from "./AskHere.svelte";
  /**
   * Right-click on a machine's heading — what you can do to the box, not to
   * a session. What it asks stands under the row (`AskHere`).
   */
  import ContextMenuCopyItem from "./ContextMenuCopyItem.svelte";
  import { pauseChoices } from "./machine-pause";
  import { cawOf, sessionStatus, statusWord } from "./session-status";
  import { boardStore, type Machine } from "./stores/board.svelte";

  import { keptSends, pauseMachine, removeMachine } from "./stores/machines";
  import UnlockKeychain from "./UnlockKeychain.svelte";
  import { updates } from "./updates/updates.svelte";

  let { machine, children }: { machine: Machine; children: Snippet } = $props();

  /** Only macOS has a keychain that locks; offering it elsewhere is noise. */
  const isMac = $derived(/darwin|mac/iu.test(machine.os));
  /**
   * The keychain workaround is offered only to the machine that is actually
   * stuck behind one. Signing an account in is Configure → Accounts' work.
   */
  const stuck = $derived(machine.auth === "unreadable-credentials");
  let unlocking = $state(false);
  /**
   * What the machine reports about its update: "Install update now" while a
   * build waits (it queues until the machine is idle). Everything after the
   * press, a failure included, is said on the machine's row (MachinesList).
   */
  const phase = $derived(
    machine.status === "online" ? machine.binaryUpdate?.phase : undefined
  );

  const count = (n: number, noun: string) =>
    `${n} ${noun}${n === 1 ? "" : "s"}`;

  /** Its sessions, each under the one that started it, each with its last word. */
  const sessionsOn = (machineId: string): AskItem[] =>
    boardStore.instances
      .filter((row) => row.machineId === machineId)
      .map((row) => {
        const status = sessionStatus(row);
        return {
          id: row.id,
          parentId: startedUnderOf(row),
          title: resolveSessionTitle({
            title: row.title,
            cwd: startedInOf(row),
            id: row.id,
          }),
          lead: {
            kind: "session" as const,
            agent: row.harness,
            status,
            caw: cawOf(row.id),
          },
          status: statusWord(row, status),
        };
      });

  /**
   * Forgets a machine the fleet no longer has — offered only while it is
   * offline, because a connected agent would register straight back. The
   * question stands under the machine's row, in the page (nothing elsewhere
   * breaks while it does): its sessions are what the removal reaches, named;
   * what stays is said too: spend happened, and the machine itself is
   * untouched.
   */
  async function askRemove() {
    const { machineId, hostname } = machine;
    // Every project keeps its folder on the hub: only its places here go.
    const projects = projectsStore.projects.filter((row) =>
      row.places.some((place) => place.machineId === machineId)
    ).length;
    const sessions = sessionsOn(machineId).length;
    const waiting = await keptSends("machine", machineId);
    const removed =
      sessions > 0
        ? `${sessions === 1 ? "Its session is" : "Its sessions are"} removed from the fleet`
        : "It has no sessions to remove";
    await machineAsks.ask({
      at: machineId,
      title: `Remove ${machineLabel(hostname)}?`,
      body: [
        ...(waiting ? [awaySendWords.goWithIt(waiting)] : []),
        `${removed}${projects ? `, and ${count(projects, "project")} ${projects === 1 ? "loses its folders" : "lose their folders"} on it; the projects stay` : ""}. Its spend history stays. If its agent starts again, it rejoins the fleet.`,
      ],
      confirmLabel: "Remove machine",
      destructive: true,
      items: () => sessionsOn(machineId),
      pendingLabel: "Removing…",
      run: () => removeMachine(machineId),
    });
  }

  // Back online, it would register straight back: the question goes.
  $effect(() => {
    if (
      machine.status === "online" &&
      machineAsks.pending?.at === machine.machineId
    ) {
      machineAsks.dismiss();
    }
  });
</script>

<ContextMenu.Root>
  <ContextMenu.Trigger>
    {@render children()}
  </ContextMenu.Trigger>

  <ContextMenu.Content>
    <!-- The board reads `spawn` out of the query and preselects it. -->
    <ContextMenu.Item
      onSelect={() => goto(`/session?spawn=${machine.machineId}`)}
    >
      <IconPlus />
      <span>New session here</span>
    </ContextMenu.Item>
    {#if isMac && stuck}
      <ContextMenu.Item
        onSelect={() => {
          unlocking = true;
        }}
      >
        <IconKey />
        <span>{machineWords.unlockKeychain}</span>
      </ContextMenu.Item>
    {/if}
    {#if phase === "available"}
      <ContextMenu.Item onSelect={() => updates.installNow(machine)}>
        <IconDownload />
        <span>Install update now</span>
      </ContextMenu.Item>
    {/if}
    <!-- Nothing CawCo starts runs there until the time: turns stop, work
         for it waits, and it resumes by itself (hub machine-pause.ts). -->
    {#if machine.pausedUntil}
      <ContextMenu.PendingItem
        icon={IconPlay}
        label="Resume now"
        pendingLabel="Resuming…"
        run={() => pauseMachine(machine.machineId, null)}
      />
    {/if}
    <ContextMenu.Sub>
      <!-- The kit's sub-trigger is the one menu row without the item's gap. -->
      <ContextMenu.SubTrigger gap="item">
        <IconPause class="size-icon-16" />
        <span>{machineWords.pauseUntil}</span>
      </ContextMenu.SubTrigger>
      <!-- Each end says its clock beside it: no sums before choosing. -->
      <ContextMenu.SubContent min="standard">
        {#each pauseChoices(new Date()) as choice (choice.label)}
          <ContextMenu.PendingItem
            label={choice.label}
            pendingLabel="Pausing…"
            run={() => pauseMachine(machine.machineId, choice.until)}
          >
            <ContextMenu.Shortcut>{choice.clock}</ContextMenu.Shortcut>
          </ContextMenu.PendingItem>
        {/each}
      </ContextMenu.SubContent>
    </ContextMenu.Sub>

    <ContextMenu.Separator />

    <ContextMenuCopyItem text={machine.machineId} what="Machine id">
      {machineWords.copyMachineId}
    </ContextMenuCopyItem>
    <ContextMenuCopyItem text={machine.hostname} what="Hostname">
      Copy hostname
    </ContextMenuCopyItem>
    {#if machine.status !== "online"}
      <ContextMenu.Separator />
      <ContextMenu.Item onSelect={askRemove} variant="destructive">
        <IconTrash />
        <span>Remove machine…</span>
      </ContextMenu.Item>
    {/if}
  </ContextMenu.Content>
</ContextMenu.Root>
<AskHere
  asker={machineAsks}
  at={machine.machineId}
  data-slot="machine-menu-ask"
/>

{#if isMac}
  <UnlockKeychain {machine} bind:open={unlocking} />
{/if}
