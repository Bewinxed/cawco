<script lang="ts" module>
  import { detach } from "@cawco/core/detach";
  import {
    PREVIEW_ENTER_PATH,
    PREVIEW_PING_PATH,
  } from "@cawco/core/preview/routes";
  import {
    CONTROL_FOLDER_CHANGED,
    CONTROL_FOLDER_FILE_SIDES,
  } from "@cawco/core/session/controls";
  import { http } from "msw";
  import { CARRIED, FILES_OF, NOTES } from "#lib/cawco/files/files-fixture.js";
  import { standHub } from "#lib/cawco/hub/hub-fixture.js";
  import { partsHub, SESSIONS, seedParts } from "../fleet";
  import { type ChangeSet, changesOf, sidesOf } from "./change-fixture";
  import { ARTIFACTS, PICTURES_OF } from "./side-fixture";
  import type { SideScene } from "./side-scenario.svelte";
  import { sideScenario } from "./side-scenario.svelte";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /** The quiet session's folder: its machine's answer is the quiet one. */
  const QUIET_DIR = "/home/omar/src/usage-tracker";
  /**
   * A story whose change set is its own has the working session in a folder
   * of its own, so its read is its own whatever another story read.
   */
  const SET_OF: Partial<Record<SideScene, ChangeSet>> = {
    many: "big",
    clean: "clean",
    skills: "skills",
    narrow: "skills",
    roomy: "skills",
    wide: "wide",
    partway: "wide",
    unread: "unread",
    large: "large",
  };
  const dirOf = (scene: SideScene) =>
    `/home/omar/src/cockpit-row-grid-${scene}`;
  /** The change set each folder's machine answers with. */
  const SET_OF_DIR = new Map<string, ChangeSet>([
    [QUIET_DIR, "quiet"],
    ...Object.entries(SET_OF).map(([scene, set]): [string, ChangeSet] => [
      dirOf(scene as SideScene),
      set,
    ]),
  ]);
  /** How many of a folder's files the person has viewed. */
  const VIEWED = new Map([
    [dirOf("partway"), 172],
    [dirOf("narrow"), 4],
  ]);

  /** The preview the working session made: its app, served on this page's own port. */
  const ARTIFACT = "ar-rows";

  /**
   * No hub stands behind a states file: the page stands on the story's hub
   * (hub-fixture.ts), which answers what the pane reads of it: where the
   * preview is served (this page's own port, which serves its app's page,
   * routes/dev/sidebar-rows), the frame's reach check and pass, the bytes
   * of the file its agent attached, and the folder's changes as its
   * machine answers them. What the session made, as the hub lists it, is answered
   * as each story opens (files-fixture.ts `answerFilesOf`).
   */
  detach(
    standHub({
      control: (_machineId, method, args) => {
        if (method === CONTROL_FOLDER_CHANGED) {
          return SET_OF_DIR.get(String(args[0])) !== "clean";
        }
        if (method === CONTROL_FOLDER_FILE_SIDES) {
          return sidesOf(String(args[2]));
        }
        return null;
      },
      http: [
        http.get("*/api/instances/:id/changes", ({ params }) => {
          const dir = rowById(String(params.id))?.cwd ?? "";
          return Response.json(
            changesOf(SET_OF_DIR.get(dir) ?? "working", VIEWED.get(dir))
          );
        }),
        http.put(
          "*/api/instances/:id/viewed",
          () => new Response(null, { status: 204 })
        ),
        http.post(`*/api/artifacts/${ARTIFACT}/preview-address`, () =>
          Response.json({ port: Number(location.port) || 80 })
        ),
        http.all(`*${PREVIEW_PING_PATH}`, () => new Response("ok")),
        http.all(`*${PREVIEW_ENTER_PATH}`, () => new Response("ok")),
        http.post("*/api/preview-ticket", () =>
          Response.json({ ticket: "session-pane" })
        ),
        // The notes file's bytes, as the hub serves an attached file.
        NOTES.handler,
        ...FILES_OF,
        // Each artifact's picture.
        ...PICTURES_OF,
        // The parts' fleet as every part stands on it, its other reads
        // left in flight.
        ...(partsHub.http ?? []),
      ],
    }),
    "story hub"
  );
</script>

<script lang="ts">
  /**
   * A conversation's own pane (SideSplit, SessionSide) beside the
   * conversation in front, in the real Shell over the parts' fleet, a desk
   * window tall; at a phone's width the same pane is the sheet from the
   * conversation's bar. What the session has is seeded where the product
   * reads it (the preview's, the plan's and the delegates' stores, its row's
   * pull requests, the hub's lists of its artifacts and attachments, its
   * machine's read of its folder), and what the pane shows as it opens is
   * the story's situation (side-scenario). Every press does what it does in
   * the product.
   */
  import { onDestroy, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { barGlass } from "#lib/cawco/bar-glass.svelte.js";
  import { cawPanel } from "#lib/cawco/caw-panel.svelte.js";
  import { answerFilesOf } from "#lib/cawco/files/files-fixture.js";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import {
    type PanePreview,
    setPaneFleet,
  } from "#lib/cawco/preview/pane-fleet.js";
  import Shell from "#lib/cawco/Shell.svelte";
  import {
    keepPane,
    SIDE_WIDTHS,
    sideKeepOf,
    sideToggles,
  } from "#lib/cawco/session-side/side-state.svelte.js";
  import { keepSplit } from "#lib/cawco/side/kept-split.svelte.js";
  import { patchBoardRows, rowById } from "#lib/cawco/stores/board.svelte.js";
  import { plansState } from "#lib/cawco/stores/plans.svelte.js";
  import { previewsState } from "#lib/cawco/stores/previews.svelte.js";
  import { workItemsState } from "#lib/cawco/stores/work-items.svelte.js";
  import { relayInFrames } from "#lib/cawco/workspace/fixtures/frame-relay.js";
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { delegatesOf, PULLS, planOf } from "./side-fixture";

  // What the app's layout gives the pages under it: the fleet a preview reads.
  setPaneFleet(fleetPane);
  const scene = untrack(() => sideScenario.scene);
  const quiet = scene === "quiet";
  const phone = new MediaQuery(DRAWER_QUERY, false);
  // A quiet session is a conversation of its own, "Usage tracker cleanup"
  // (fleet.ts `SESSIONS.idle`), in a folder of its own: what the hub and
  // its machine answer for it is its own, whatever the other stories hold.
  const ID = quiet ? SESSIONS.idle : SESSIONS.working;
  const DELEGATES = delegatesOf(ID);

  // What the session has, where the product reads it.
  const row = rowById(ID);
  if (row) {
    patchBoardRows(
      [
        {
          ...row,
          ...(quiet ? { cwd: QUIET_DIR } : {}),
          ...(SET_OF[scene] ? { cwd: dirOf(scene) } : {}),
          pulls: quiet ? [] : PULLS,
          turnEndedAt: Date.now(),
        },
        ...(quiet
          ? []
          : DELEGATES.map((work) => ({
              ...row,
              id: work.instanceId,
              sessionId: work.instanceId,
              title: work.title,
              parentInstanceId: ID,
              workItemId: work.id,
              origin: "delegate" as const,
              pulls: [],
              status:
                work.state === "done"
                  ? ("sleeping" as const)
                  : ("running" as const),
            }))),
      ],
      []
    );
  }
  plansState.plans[ID] = { rev: 1, plan: planOf(quiet) };
  answerFilesOf(
    ID,
    quiet ? [] : ARTIFACTS,
    quiet ? { ...CARRIED, attachments: [] } : CARRIED
  );
  for (const work of quiet ? [] : DELEGATES) {
    workItemsState.workItems[work.id] = work;
  }
  if (!quiet) {
    const port = Number(location.port) || 80;
    previewsState.previews[ID] = {
      kind: "preview",
      instanceId: ID,
      artifact: {
        id: ARTIFACT,
        kind: "preview",
        name: "sidebar-rows",
        title: "Sidebar rows on the kit's grid",
        ask: "",
      },
      artifacts: [ARTIFACT],
      origin: location.origin,
      port,
      revision: "sidebar-rows-1",
      show: "sidebar-rows-1",
      source: {
        port,
        path: "/dev/sidebar-rows",
        serve: { command: "bun run dev", cwd: "apps/dashboard" },
      },
      state: "open",
    } as PanePreview;
  }
  // The pane as the story opens it.
  const TAB = {
    open: "files",
    preview: "preview",
    diff: "changes",
    many: "changes",
    clean: "changes",
    skills: "changes",
    narrow: "changes",
    roomy: "changes",
    wide: "changes",
    partway: "changes",
    unread: "changes",
    large: "changes",
    quiet: "files",
    collapsed: "files",
    split: "files",
    caw: "files",
  } as const;
  // The pane as wide as the story has it: 400 px, 700 px, or as it opens.
  const SHARE: Partial<Record<SideScene, number>> = { narrow: 34, roomy: 59.5 };
  keepSplit(sideKeepOf(ID, "changes"), {
    share: SHARE[scene] ?? SIDE_WIDTHS.changes,
  });
  keepPane(ID, {
    tab: TAB[scene],
    ...(scene === "collapsed" || scene === "split"
      ? { away: true as const }
      : {}),
  });

  $effect.pre(() => {
    untrack(() => {
      for (const id of [SESSIONS.asking, SESSIONS.unread, SESSIONS.long]) {
        workspace.reveal(id);
      }
      workspace.reveal(ID);
      if (scene === "split") {
        workspace.split(workspace.focusedLeafId, "left", ID);
      }
    });
  });
  // Caw's panel floats over the screen only in its own situation; every
  // other story shuts the shell's card.
  $effect(() => {
    untrack(() => {
      const floats = scene === "caw";
      // A desk's Caw floats from Ask Caw; a phone's opens from his head on the glass.
      cawPanel.open = floats && !phone.current;
      if (floats && phone.current) {
        barGlass.show("caw");
      } else {
        barGlass.shut();
      }
    });
  });

  // On a phone the pane is the sheet, which rises when asked for: the story
  // asks as the conversation's bar item would, once its pane stands.
  let asked = false;
  $effect(() => {
    const pane = sideToggles.get(ID);
    // Before the conversation's pane is measured its pane reads open beside
    // it; the sheet it takes on a phone reads closed once it is.
    if (
      pane &&
      !pane.open &&
      !asked &&
      phone.current &&
      scene !== "collapsed" &&
      scene !== "split" &&
      scene !== "caw"
    ) {
      asked = true;
      untrack(() => pane.toggle());
    }
  });

  // What this drawing seeded goes with it: the client's stores outlive it.
  onDestroy(() => {
    delete previewsState.previews[ID];
    delete plansState.plans[ID];
    for (const work of DELEGATES) {
      delete workItemsState.workItems[work.id];
    }
  });
</script>

<!-- The frame is the window: the shell fills it, as it fills the page,
     below the room the stage's floating head takes over the window's top
     (`--stage-room`, read as a page reads a safe area's; 0px off the
     stage), so the bar and its tabs stand clear of the head and the scroll
     edge effect under it. The shell is fixed to the window's top at the
     window's height: this box holds it (layout containment), and moves it
     down and shortens it by the room. -->
<div
  class="flex h-dvh w-dvw min-w-0 contain-layout [&_[data-slot=app-shell]]:top-stage-room [&_[data-slot=app-shell]]:h-stage-window"
  {@attach relayInFrames}
>
  <Shell>
    {#snippet children()}{/snippet}
  </Shell>
</div>
