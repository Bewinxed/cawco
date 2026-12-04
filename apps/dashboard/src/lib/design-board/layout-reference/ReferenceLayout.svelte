<script lang="ts">
  /**
   * The reference layout, CawCo's parts in its structure: a top bar across
   * the window (the sidebar's toggle, Back, Forward and Reload in one
   * glass at its start; Ask Caw at its end, which opens and closes the
   * right panel); the sidebar on the page's ground (ReferenceSidebar); the
   * project's page, the widest column, on a panel one step up
   * (ProjectSpread); and the right panel on the ground again, the page's
   * edge its line (ProjectAside).
   */
  import { previewWords } from "@cawco/core/words/preview";
  import { projectWords } from "@cawco/core/words/project";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import type { BoardRow } from "#lib/cawco/links.js";
  import type { ProjectRow } from "#lib/cawco/projects.js";
  import type { Machine } from "#lib/cawco/stores/board.svelte.js";
  import type { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import {
    IconChevronLeft,
    IconChevronRight,
    IconRefreshLinear,
    IconSidebarToggleLinear,
  } from "#lib/icons.js";
  import ProjectAside from "./ProjectAside.svelte";
  import ProjectSpread from "./ProjectSpread.svelte";
  import ReferenceSidebar from "./ReferenceSidebar.svelte";
  import type { SpreadProject } from "./reference-project";

  let {
    project,
    site,
    fleetLine,
    recent,
    projects,
    machines,
    now,
    rail,
    chat,
    topic,
    draft,
    onrail,
    onchat,
    ontopicoff,
    onsend,
    onstart,
  }: {
    project: SpreadProject;
    /** Where the project's work is live. */
    site: string;
    fleetLine: string;
    recent: BoardRow[];
    projects: { project: ProjectRow; running: number }[];
    machines: Machine[];
    now: number;
    /** The sidebar stands. */
    rail: boolean;
    /** The right panel stands. */
    chat: boolean;
    /** The project Caw's words are about, on his composer's chip. */
    topic: string | null;
    draft: ComposerDraft;
    /** Shows the sidebar, or puts it away. */
    onrail: () => void;
    /** Opens the right panel, or closes it. */
    onchat: () => void;
    ontopicoff: () => void;
    onsend: (text: string) => void;
    onstart: () => void;
  } = $props();
</script>

<div
  class="@container/shell flex size-full min-h-0 flex-col bg-bg-2 text-tx"
  data-slot="shell"
>
  <header
    class="flex h-top-bar flex-none items-center gap-space-2 px-space-2"
    data-slot="top"
  >
    <BarGlass form="group">
      <BarItem
        label={rail ? sidebarWords.hideSidebar : sidebarWords.showSidebar}
        onclick={onrail}
      >
        <IconSidebarToggleLinear
          away={!rail}
          class="rtl:-scale-x-100"
          data-slot="bar-symbol"
        />
      </BarItem>
      <BarItem icon={IconChevronLeft} keys="⌘[" label="Back" />
      <BarItem icon={IconChevronRight} keys="⌘]" label="Forward" />
      <BarItem icon={IconRefreshLinear} label={previewWords.reload} />
    </BarGlass>
    <div class="ms-auto">
      <BarGlass form="group">
        <BarItem
          form="words"
          label={projectWords.askCaw}
          onclick={onchat}
          pressed={chat}
          tip={false}>{projectWords.askCaw}</BarItem
        >
      </BarGlass>
    </div>
  </header>

  <div class="flex min-h-0 flex-1 pb-bar-inset">
    {#if rail}
      <aside class="flex w-rail flex-none" data-slot="rail">
        <ReferenceSidebar
          {fleetLine}
          {machines}
          {now}
          onhide={onrail}
          {onstart}
          {projects}
          {recent}
          selected={project.id}
        />
      </aside>
    {/if}
    <!-- The page, one step up off the ground, scrolling inside its panel. -->
    <Elevated as="section" class="min-w-0 flex-1" flush look="panel">
      <div class="h-full overflow-y-auto" data-slot="page">
        <ProjectSpread onask={onchat} {onstart} {project} {site} />
      </div>
    </Elevated>
    {#if chat}
      <aside class="flex w-76 flex-none" data-slot="aside">
        <ProjectAside
          changes={project.changes}
          {draft}
          {onsend}
          {ontopicoff}
          {topic}
        />
      </aside>
    {/if}
  </div>
</div>
