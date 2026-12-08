<script lang="ts" module>
  /** Which part a parts-review call is about, each cut to that element as its card's screenshot was. */
  export type CallPart =
    | "recentHead"
    | "usage"
    | "railFoot"
    | "topBar"
    | "askCaw"
    | "newSessionHead"
    | "newSessionFoot"
    | "newSessionHeads"
    | "cardWorking"
    | "cardNeedsMe"
    | "composerEmpty"
    | "atSessions"
    | "atKinds"
    | "tray"
    | "trayPulls"
    | "commitChip"
    | "changeChip";
</script>

<script lang="ts">
  import DelegateTailView from "#lib/cawco/transcript/DelegateTailView.svelte";
  /**
   * One parts-review call's element, live: the parts page's own part
   * (sidebar-part, top-bar-part, caw-panel-part, new-session-part,
   * cards-part, composer-part, tray-part, tray-pulls-part,
   * inline-chips-part) drawn whole at the frame's width; each story names
   * the element its call is about (`parameters.crop`) and the stage cuts
   * the frame to it. Which option it draws is the story's: its
   * `beforeEach` writes the calls (review-calls.svelte.ts).
   */
  import { describeTool } from "#lib/components/features/tool-cards/descriptors.js";
  import CardsPart from "./cards-part.svelte";
  import CawPanelPart from "./caw-panel-part.svelte";
  import ComposerPart from "./composer-part.svelte";
  import InlineChipsPart from "./inline-chips-part.svelte";
  import NewSessionPart from "./new-session-part.svelte";
  import SidebarPart from "./sidebar-part.svelte";
  import TopBarPart from "./top-bar-part.svelte";
  import TrayPart from "./tray-part.svelte";
  import TrayPullsPart from "./tray-pulls-part.svelte";

  let { part }: { part: CallPart } = $props();

  /** A shell call row as the transcript's tail draws it, for the commit chip to stand beside. */
  const shellCall = describeTool(
    "Bash",
    { command: "bun run check", description: "Run the repository's checks" },
    undefined,
    "success"
  );
</script>

<div class="flex flex-col gap-space-3 bg-bg">
  {#if part === "recentHead" || part === "usage" || part === "railFoot"}
    <SidebarPart />
  {:else if part === "topBar"}
    <TopBarPart />
  {:else if part === "askCaw"}
    <CawPanelPart />
  {:else if part === "newSessionHead" || part === "newSessionFoot" || part === "newSessionHeads"}
    <NewSessionPart />
  {:else if part === "cardWorking" || part === "cardNeedsMe"}
    <CardsPart />
  {:else if part === "composerEmpty" || part === "atSessions" || part === "atKinds"}
    <ComposerPart />
  {:else if part === "tray"}
    <TrayPart />
  {:else if part === "trayPulls"}
    <TrayPullsPart />
  {:else}
    <InlineChipsPart />
  {/if}
  {#if part === "commitChip"}
    <!-- The shell call row whose glyph the commit chip wears today. -->
    <div
      class="self-start px-space-4 pb-space-3"
      data-sample="shell-call"
      style:--row="calc(var(--spacing) * 6)"
    >
      <DelegateTailView
        rows={[
          {
            key: "shell",
            row: {
              key: "shell",
              kind: "tool",
              icon: shellCall.icon,
              color: shellCall.color,
              verb: shellCall.label,
              arg: shellCall.object ?? shellCall.detail ?? "",
              code: true,
              live: false,
            },
          },
        ]}
      />
    </div>
  {/if}
</div>
