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
   * inline-chips-part) drawn whole at the frame's width and cut to the
   * element the call is about (crop-frame). Which option it draws is the
   * story's: its `beforeEach` writes the calls (review-calls.svelte.ts).
   */
  import { describeTool } from "#lib/components/features/tool-cards/descriptors.js";
  import CardsPart from "./cards-part.svelte";
  import CawPanelPart from "./caw-panel-part.svelte";
  import ComposerPart from "./composer-part.svelte";
  import CropFrame from "./crop-frame.svelte";
  import InlineChipsPart from "./inline-chips-part.svelte";
  import NewSessionPart from "./new-session-part.svelte";
  import SidebarPart from "./sidebar-part.svelte";
  import TopBarPart from "./top-bar-part.svelte";
  import TrayPart from "./tray-part.svelte";
  import TrayPullsPart from "./tray-pulls-part.svelte";

  let { part }: { part: CallPart } = $props();

  /** The first element under `stage` that `selector` names. */
  const one = (stage: HTMLElement, selector: string): Element | null =>
    stage.querySelector(selector);

  /** The smallest box round every element given; null while any is missing. */
  function around(...nodes: (Element | null | undefined)[]): DOMRect | null {
    if (nodes.some((node) => !node)) {
      return null;
    }
    const boxes = nodes.map((node) =>
      (node as Element).getBoundingClientRect()
    );
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return new DOMRect(left, top, right - left, bottom - top);
  }

  /** `box` widened to `wide`'s left and right edges. */
  const across = (
    box: DOMRect | null,
    wide: Element | null
  ): DOMRect | null => {
    if (!(box && wide)) {
      return null;
    }
    const edges = wide.getBoundingClientRect();
    return new DOMRect(edges.left, box.top, edges.width, box.height);
  };

  /** The first element under `stage` matching `selector` whose own words are `text`. */
  const said = (
    stage: HTMLElement,
    selector: string,
    text: string
  ): Element | null =>
    [...stage.querySelectorAll(selector)].find(
      (node) => node.textContent?.trim() === text
    ) ?? null;

  /** The @ menu's rows. */
  const options = (stage: HTMLElement): Element[] => [
    ...stage.querySelectorAll('[role="option"]'),
  ];

  const AREAS: Record<CallPart, (stage: HTMLElement) => DOMRect | null> = {
    // Recent's head, its sort and filter, and the first rows under it.
    recentHead: (stage) => {
      const recent = one(stage, '[data-slot="recent"]');
      const head = across(around(one(stage, "[data-filter-menu]")), recent);
      if (!(head && recent)) {
        return null;
      }
      // The head and the first two rows under it, to the second row's own foot.
      const rows = [
        ...recent.querySelectorAll("[data-recent-group], [data-bones-row]"),
      ].filter((row) => row.getBoundingClientRect().top >= head.bottom - 1);
      const foot = rows[1] ?? rows[0];
      return foot
        ? new DOMRect(
            head.left,
            head.top,
            head.width,
            foot.getBoundingClientRect().bottom - head.top
          )
        : head;
    },
    usage: (stage) => around(one(stage, '[data-slot="lines"]')),
    // The rail's foot: the avatar, Configure and the toggles beside it.
    railFoot: (stage) =>
      around(one(stage, '[data-slot="sidebar-settings"]')?.parentElement),
    // The screen's top band, from the rail's corner to the bar's end.
    topBar: (stage) => {
      const bar = one(stage, '[data-slot="top"]');
      const box = around(bar);
      return box && new DOMRect(0, box.top, box.right, box.height);
    },
    // Ask Caw in the bar, and his column's Needs you under it.
    askCaw: (stage) => {
      const ask = one(stage, '[aria-controls="caw-column"]');
      const column = one(stage, "#caw-column > *");
      const needs = said(stage, "#caw-column span", "Needs you");
      const box = around(ask, needs);
      const edges = column?.getBoundingClientRect();
      return box && edges
        ? new DOMRect(edges.left, box.top, box.right - edges.left, box.height)
        : null;
    },
    // The dialog's head: what stands before its title, the title, Close.
    newSessionHead: (stage) =>
      across(
        around(one(stage, '[data-slot="title"]')),
        one(stage, '[data-slot="prompt-sec"]')
      ),
    newSessionFoot: (stage) => around(one(stage, "[data-ns-footer]")),
    newSessionHeads: (stage) =>
      around(
        one(stage, '[data-slot="prompt-sec"]'),
        one(stage, '[data-slot="model"] [data-slot="head"]')
      ),
    cardWorking: (stage) =>
      around(stage.querySelectorAll("figure")[0]?.firstElementChild),
    cardNeedsMe: (stage) =>
      around(stage.querySelectorAll("figure")[3]?.firstElementChild),
    // The empty composer, its hint in the field.
    composerEmpty: (stage) =>
      around(stage.querySelector("figure")?.firstElementChild),
    // The @ menu's first two sessions.
    atSessions: (stage) => {
      const rows = options(stage);
      return around(rows[0], rows[1]);
    },
    // The @ menu's machine and project rows.
    atKinds: (stage) => {
      const titled = (title: string) =>
        options(stage).find(
          (row) =>
            row.querySelector('[data-slot="title"]')?.textContent?.trim() ===
            title
        );
      return around(titled("build-box"), titled("cockpit"));
    },
    // The tray's row of chips over the composer's top.
    tray: (stage) => around(one(stage, "[data-fold-row]")),
    trayPulls: (stage) => around(one(stage, "[data-fold-row]")),
    commitChip: (stage) => {
      const lines = [...stage.querySelectorAll("dd")];
      return around(lines.at(-1));
    },
    changeChip: (stage) => {
      const terms = [...stage.querySelectorAll("dt")];
      const at = terms.findIndex(
        (term) => term.textContent?.trim() === "Change"
      );
      return around(stage.querySelectorAll("dd")[at]);
    },
  };

  /** A shell call row as the transcript's tail draws it, for the commit chip to stand beside. */
  const shellCall = describeTool(
    "Bash",
    { command: "bun run check", description: "Run the repository's checks" },
    undefined,
    "success"
  );
</script>

<div class="flex flex-col items-start gap-space-3 bg-bg">
  <CropFrame area={AREAS[part]} room={part === "topBar" ? 0 : 8}>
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
  </CropFrame>
  {#if part === "commitChip"}
    <!-- The shell call row whose glyph the commit chip wears today. -->
    <div class="px-space-4 pb-space-3" style:--row="calc(var(--spacing) * 6)">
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
