<script lang="ts" module>
  import { delegatesHere } from "#lib/cawco/session-side/delegates-here.svelte.js";
  import { SESSIONS, seedParts } from "../fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
  // The conversation's delegates are the pane's: the tray over its composer goes.
  delegatesHere.inPane = true;
</script>

<script lang="ts">
  /**
   * The session's own pane (SessionSide) beside the conversation in front,
   * in the real Shell over the parts' fleet, a desk window tall: the
   * pane in the trailing slot where Caw's column stood, its toggle at the
   * bar's trailing edge, Caw floating from the bar's Ask Caw; on a phone
   * the pane is the house bottom sheet from the bar's glass. `shape` is
   * the choice being shaped (the graph's directions): a tab per kind, or a
   * stack of cards that open in place. What the pane shows as it opens is
   * the story's situation (side-scenario). Every press does what it does
   * in the product; an artifact picked opens in the preview.
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { barGlass } from "#lib/cawco/bar-glass.svelte.js";
  import Shell from "#lib/cawco/Shell.svelte";
  import { cawFloat } from "#lib/cawco/session-side/caw-float.svelte.js";
  import SessionSide from "#lib/cawco/session-side/SessionSide.svelte";
  import type {
    SideKind,
    SideOpened,
  } from "#lib/cawco/session-side/side-data.js";
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { IconLayers, IconSidebarToggleLinear } from "#lib/icons.js";
  import SidebarRowsStandIn from "./SidebarRowsStandIn.svelte";
  import { FULL, QUIET } from "./side-fixture";
  import { sideScenario } from "./side-scenario.svelte";

  let {
    shape = "tabs",
  }: {
    /** The shape being shaped: a tab per kind, or a stack of cards. */
    shape?: "tabs" | "stack";
  } = $props();

  const scene = untrack(() => sideScenario.scene);
  const phone = new MediaQuery(DRAWER_QUERY, false);
  const OPENED: Record<string, SideOpened> = {
    preview: { kind: "preview" },
    diff: { kind: "diff", path: FULL.changes[0]?.path ?? "" },
  };
  const TAB: Record<string, SideKind> = {
    preview: "preview",
    diff: "changes",
    quiet: "changes",
  };

  /** What the mock hub holds: the session's things, and the artifact open in its preview. */
  const base = scene === "quiet" ? QUIET : FULL;
  let shownArtifact = $state<ArtifactSummary | null>(null);
  const data = $derived(
    shownArtifact && base.preview
      ? {
          ...base,
          preview: { ...base.preview, title: shownArtifact.title },
        }
      : base
  );

  // On a phone the sheet is down while Caw's panel hangs from the glass.
  let collapsed = $state(
    scene === "collapsed" || (scene === "caw" && untrack(() => phone.current))
  );
  let tab = $state<SideKind>(TAB[scene] ?? "changes");
  let opened = $state<SideOpened>(OPENED[scene] ?? null);

  $effect.pre(() => {
    untrack(() => {
      for (const id of [SESSIONS.asking, SESSIONS.unread, SESSIONS.long]) {
        workspace.reveal(id);
      }
      workspace.reveal(SESSIONS.working);
    });
  });
  // Caw's panel floats over the screen only in its own situation; the
  // glass's card is the page's one, so every other story shuts it.
  $effect(() => {
    untrack(() => {
      const floats = scene === "caw";
      // A desk's Caw floats from Ask Caw; a phone's hangs from his head on the glass.
      cawFloat.open = floats && !phone.current;
      barGlass.open = floats && phone.current ? "caw" : null;
    });
  });

  function pick(artifact: ArtifactSummary) {
    shownArtifact = artifact;
    tab = "preview";
    opened = shape === "tabs" ? null : { kind: "preview" };
  }
</script>

<!-- The frame is the window: the shell fills it, as it fills the page. -->
<div class="flex h-dvh w-dvw min-w-0 contain-layout">
  <Shell>
    {#snippet children()}{/snippet}
    {#snippet side()}
      <SessionSide
        {data}
        onartifact={pick}
        {shape}
        bind:collapsed
        bind:opened
        bind:tab
      >
        {#snippet page()}
          <SidebarRowsStandIn />
        {/snippet}
      </SessionSide>
    {/snippet}
    {#snippet sideToggle()}
      <!-- On the tabs' line, as the sidebar's own toggle stands in the
           leading corner (RailToggle), at the bar's trailing edge over the
           pane. -->
      <div
        class="flex h-top-bar items-center ps-space-1 pe-space-2 pt-top-bar-drop"
      >
        <Button
          aria-label={collapsed ? words.show : words.hide}
          onclick={() => {
            collapsed = !collapsed;
          }}
          size="icon-xs"
          tone="quiet"
          variant="ghost"
        >
          <IconSidebarToggleLinear away={collapsed} class="-scale-x-100" />
        </Button>
      </div>
    {/snippet}
    {#snippet sideItem()}
      <BarItem
        expanded={!collapsed}
        icon={IconLayers}
        label={words.label}
        onclick={() => {
          collapsed = !collapsed;
        }}
      />
    {/snippet}
  </Shell>
</div>
