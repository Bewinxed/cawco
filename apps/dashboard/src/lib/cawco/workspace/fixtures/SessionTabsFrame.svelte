<script lang="ts">
  /**
   * The session tab strip (PaneTabs) in a frame of its own (its states
   * file's): the real strip over the top of the pane it opens onto, on
   * placeholder sessions seeded into the client's stores as the working
   * area's frame seeds them. The first tab is the chosen one and works; a
   * tab `hovered` names stands under the pointer (the strip's own mark of
   * it, `data-ghosted`); a tab `waiting` names waits on you; the rest idle.
   */
  import { presentPermission } from "@cawco/core/permission-presentation";
  import type { InstanceRow } from "@cawco/core/protocol";
  import { onDestroy } from "svelte";
  import { adoptInstances } from "#lib/cawco/client.svelte.js";
  import {
    blankSession,
    sessionsState,
    takePulseFrame,
  } from "#lib/cawco/stores/sessions.svelte.js";
  import PaneTabs from "#lib/cawco/workspace/PaneTabs.svelte";
  import type { LeafNode } from "#lib/cawco/workspace/workspace.svelte.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { provideHangLayer } from "#lib/components/ui/hang-card/hang-layer.js";

  let {
    titles,
    hovered,
    waiting,
  }: {
    /** Each tab's session title, the first chosen. */
    titles: string[];
    /** The title of the tab under the pointer. */
    hovered?: string;
    /** The title of the tab waiting on you. */
    waiting?: string;
  } = $props();

  const drawing = $props.id();
  const uid = drawing.replaceAll(/[^a-z0-9]/giu, "");
  const idOf = (at: number) =>
    `5e5510a0-0000-4000-8000-${`${uid}${at}`.padStart(12, "0").slice(-12)}`;
  const now = Date.now();

  // svelte-ignore state_referenced_locally: a drawing seeds its sessions once, as it mounts.
  const ids = titles.map((_, at) => idOf(at));

  adoptInstances(
    // svelte-ignore state_referenced_locally: the same seeding, once.
    titles.map(
      (title, at) =>
        ({
          id: ids[at],
          cwd: "/home/you/cockpit",
          harness: "claude",
          kind: "mainline",
          launchDir: "known",
          machineId: "build-box-frankfurt-02",
          sessionId: null,
          status: "running",
          title,
          updatedAt: now,
        }) as InstanceRow
    )
  );
  // The chosen tab's session works; the rest idle.
  ids.forEach((id, at) => {
    const activity = at === 0 ? "working" : "idle";
    takePulseFrame({
      kind: "pulse",
      instanceId: id,
      pulse: {
        activity,
        at: now,
        busy: activity !== "idle",
        currentTool: null,
        instanceId: id,
        runningSubagents: 0,
      },
    });
  });

  // The waiting tab's session holds an ask parked for you, as a session
  // waiting on you does (asks `waiting`).
  // svelte-ignore state_referenced_locally: the same seeding, once.
  const asking = waiting === undefined ? -1 : titles.indexOf(waiting);
  const asker = ids[asking];
  if (asker) {
    const input = { command: "bun run --cwd apps/dashboard build" };
    const session = blankSession(asker);
    session.pending = [
      {
        heard: 0,
        input,
        instanceId: asker,
        presentation: presentPermission("Bash", input, {
          asker: "Claude Code",
          project: "cockpit",
          current: () => undefined,
          memory: () => undefined,
          projectName: () => undefined,
        }),
        requestId: `${asker}-ask`,
        toolName: "Bash",
      },
    ];
    sessionsState.sessions[asker] = session;
  }
  onDestroy(() => {
    if (asker) {
      delete sessionsState.sessions[asker];
    }
  });

  const layer = provideHangLayer(drawing);
  standOnPane();
  const leaf = $state<LeafNode>({
    id: `session-tabs-${uid}`,
    t: "l",
    tabs: ids,
    active: ids[0] ?? null,
  });

  /** Marks the hovered tab as the strip's highlight marks the tab under a pointer. */
  const hover = (node: HTMLElement) => {
    const at = hovered === undefined ? -1 : titles.indexOf(hovered);
    if (at < 0) {
      return;
    }
    const mark = () =>
      node
        .querySelectorAll('[data-slot="tab"]')
        [at]?.querySelector("[data-ff-tab]")
        ?.setAttribute("data-ghosted", "");
    const frame = requestAnimationFrame(mark);
    return () => cancelAnimationFrame(frame);
  };
</script>

<div
  class="@container/shell contain-layout relative flex h-40 w-full flex-col bg-bg-2 text-tx"
  data-hang-layer={layer.id}
  {@attach hover}
>
  <div
    data-slot="leaf"
    class="@container/leaf level-pane relative flex min-h-0 min-w-0 flex-auto flex-col overflow-hidden bg-(--ground)"
  >
    <PaneTabs {leaf} />
    <div class="flex flex-col gap-space-2 px-space-6 pt-space-4">
      <p class="m-0 type-body text-tx">
        The deploy to build-box finished, and all 14 checks passed.
      </p>
      <p class="m-0 type-body text-tx-2">
        Next I'll move the stop tray onto the kit's confirm.
      </p>
    </div>
  </div>
</div>
