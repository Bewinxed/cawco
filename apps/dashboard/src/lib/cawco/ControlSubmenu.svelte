<script lang="ts">
  /**
   * Who directs a session, from its row's menu: "Hand to" and the sessions
   * that can take it, newest first, one PickRow each, as the menu's Account
   * rows are drawn (AccountSubmenu); or, on a session another took charge
   * of, "Take back". Either goes at once. The hub's refusal stays on the
   * session's row with Try again (session-acts). Nothing at all where no
   * other session could take it.
   *
   * A delegate's job reports to a session, so it is handed on and never
   * taken back. The sessions offered are those the person talks to, still
   * running or asleep, and none this one stands above: the hub refuses a
   * loop, so none is offered.
   */
  import { controllerOf } from "@cawco/core/controller";
  import { detach } from "@cawco/core/detach";
  import type { InstanceRow } from "@cawco/core/protocol";
  import { controlWords } from "@cawco/core/words/control";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.js";
  import { IconHandoff, IconUser } from "#lib/icons.js";
  import PickList from "./pick/PickList.svelte";
  import PickRow from "./pick/PickRow.svelte";
  import { onRow } from "./session-acts.svelte";
  import { sessionLabel } from "./session-name";
  import { sessionAgentMark } from "./session-status";
  import { boardStore } from "./stores/board.svelte";
  import { projectsStore } from "./stores/projects.svelte";
  import { directSession } from "./stores/row-acts.svelte";

  let { instance }: { instance: InstanceRow } = $props();

  const controller = $derived(controllerOf(instance));
  const taken = $derived(!instance.workItemId && controller !== null);

  /** Whether `row` stands under this session, by who directs it or by what started it. */
  const below = (row: InstanceRow): boolean => {
    for (const next of [
      controllerOf,
      (one: InstanceRow) => one.parentInstanceId ?? null,
    ]) {
      const seen = new Set<string>();
      let at = next(row);
      while (at && !seen.has(at)) {
        if (at === instance.id) {
          return true;
        }
        seen.add(at);
        const above = boardStore.rowOf(at);
        at = above ? next(above) : null;
      }
    }
    return false;
  };

  const takers = $derived(
    boardStore.listedInstances
      .filter(
        (row) =>
          row.id !== instance.id &&
          row.id !== controller &&
          !row.workItemId &&
          !row.continuedInto &&
          row.kind === "mainline" &&
          (row.status === "running" || row.status === "sleeping") &&
          !below(row)
      )
      .toSorted(
        (a, b) =>
          new Date(b.updatedAt ?? 0).getTime() -
          new Date(a.updatedAt ?? 0).getTime()
      )
  );

  const move = (to: string | null): void => {
    detach(
      onRow(
        instance.id,
        to ? controlWords.handing : controlWords.takingBack,
        () => directSession(instance.id, to),
        () => move(to)
      ),
      "directSession"
    );
  };

  /** Where it works, which tells two alike apart: its project, else its folder. */
  const place = (row: InstanceRow): string =>
    (row.projectId && projectsStore.project(row.projectId)?.name) ||
    (row.cwd.split("/").findLast(Boolean) ?? "");
</script>

{#if taken}
  <ContextMenu.Item onSelect={() => move(null)}>
    <IconUser />
    <span>{controlWords.takeBack}</span>
  </ContextMenu.Item>
{:else if takers.length > 0}
  <ContextMenu.Sub>
    <ContextMenu.SubTrigger gap="item">
      <IconHandoff class="size-icon-16" />
      <span>{controlWords.handTo}</span>
    </ContextMenu.SubTrigger>
    <ContextMenu.SubContent width="wide">
      <PickList label={controlWords.handTo} menu={{ value: "" }}>
        {#each takers as row (row.id)}
          {const mark = $derived(sessionAgentMark(row.id))}
          <PickRow
            detail={place(row)}
            name={sessionLabel(row.id)}
            onpick={() => move(row.id)}
            picked={false}
            value={row.id}
          >
            {#snippet lead()}
              <AgentMark
                agent={mark.agent ?? ""}
                bare
                size="dot"
                state={mark.state}
              />
            {/snippet}
          </PickRow>
        {/each}
      </PickList>
    </ContextMenu.SubContent>
  </ContextMenu.Sub>
{/if}
