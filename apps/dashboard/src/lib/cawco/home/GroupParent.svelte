<script lang="ts">
  /**
   * A group of the sidebar's lists (Recent's day, project, area or machine,
   * its Older's part of the time or its sessions over a week old; Projects'
   * area or machine) as a tree parent: its own tree mark (a day or a part of
   * the time the calendar, an area the layers, a machine its OS mark, a project its
   * ProjectMark) and its name, the rows under it hung from that mark by the
   * rail's nesting lines (tree-lines.ts). A day, an area or a machine has
   * no page: its row is the switch that folds them. A project's group is
   * the project's row too: its body opens the project (project-press.ts),
   * as its row in Projects does, and its mark is the switch that folds the
   * sessions under it. A project's group stands as its folder, in its hue,
   * folded or open, the chevron taking its place only while the row is
   * reached. A group of Older says, folded, what it keeps out of sight: how
   * many sessions at its row's end (`trail`), and on its mark whether one
   * needs the person or failed (`status`). It is the row's
   * own box a regroup moves (`data-regroup`), a parent the regroup makes
   * fading in where it stands and one it removes fading out where it stood
   * (motion/share `regroup`).
   *
   * A project's group in Recent is that project said again, so it answers
   * to the project's menu (FolderMenu: right-click on a desk, a long press
   * under a finger), as its row in Projects does; an end asked from it
   * unfolds under this row (`endAt`).
   */
  import type { Snippet } from "svelte";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import { IconCalendar, IconLayers } from "#lib/icons.js";
  import { landRegroup } from "../../platform/motion/share.svelte";
  import FolderMenu from "../FolderMenu.svelte";
  import { markHue } from "../mark";
  import OsMark from "../OsMark.svelte";
  import ProjectMark from "../ProjectMark.svelte";
  import { inRailSheet, openProjectPress } from "../project-press";
  import { folderOf } from "../projects";
  import RailProjectEnd from "../RailProjectEnd.svelte";
  import { newSession } from "../spawn/new-session.svelte";
  import { projectsStore } from "../stores/projects.svelte";
  import TreeMark from "../TreeMark.svelte";
  import { projectHref } from "../workspace/tabs";
  import { grouping } from "./grouping.svelte";
  import { machineOs, type RecentGroup } from "./recent.svelte";

  let {
    by,
    label,
    path,
    fold = path,
    groupKey,
    count,
    endAt,
    status,
    trail,
  }: {
    by: RecentGroup["by"];
    label: string;
    /** Its path in its list: its key for a regroup's flight. */
    path: string;
    /** Its fold's name (grouping.svelte.ts), its path unless groups share one. */
    fold?: string;
    /** Its key at its level: a project's id (its hue), a machine's (its mark). */
    groupKey: string;
    /** The rows it holds: said on its mark while they are folded. */
    count: number;
    /** Where an end asked from a project group's menu unfolds (project-end.svelte.ts): under this row. */
    endAt?: string;
    /** A session folded away in it needs the person, or failed: its mark's dot. */
    status?: "attn" | "fail";
    /** What stands at its row's end, in the ages' column. */
    trail?: Snippet;
  } = $props();

  const open = $derived(!grouping.folded(fold));
  const regroupKey = $derived(`regroup:group:${path}`);
  /** The project a project group stands for; none for the sessions in no project. */
  const project = $derived(
    by === "project" && groupKey ? projectsStore.project(groupKey) : undefined
  );
  /** The row: an end's tray hands the focus back to it. */
  let rowEl = $state<HTMLElement | null>(null);
  /** Whether its rail is the phone's sheet, where its link is followed. */
  const inSheet = inRailSheet();
</script>

{#snippet name()}
  <span class="min-w-0 flex-auto overflow-clip text-ellipsis whitespace-nowrap"
    >{label}</span
  >
{/snippet}

<!-- A project's group is a link to its page, its mark the switch; any other
     group is a disclosure, so a button. Either is the rail's list row (the
     kit's Sidebar.MenuButton `row="list"`, a project's row in Projects
     too); under a finger it is the touch floor tall. -->
{#snippet row()}
  <Sidebar.MenuButton isActive={false} row="list">
    {#snippet child({ props })}
      {#if project}
        <a
          {...props}
          bind:this={rowEl}
          class="{props.class} text-tx"
          data-regroup={regroupKey}
          data-regroup-parent
          href={projectHref(project.id)}
          onclick={(event) => openProjectPress(event, project.id, inSheet())}
          style:--mark-hit-gap="var(--spacing-items)"
          {@attach landRegroup(() => regroupKey)}
        >
          <ProjectMark
            chevronOnReach
            holds="sessions"
            hue={markHue(folderOf(project))}
            name={label}
            ontoggle={() => grouping.toggle(fold)}
            {open}
            {status}
          />
          {@render name()}
          {@render trail?.()}
        </a>
      {:else}
        <button
          {...props}
          bind:this={rowEl}
          aria-expanded={open}
          class="{props.class} text-tx"
          data-regroup={regroupKey}
          data-regroup-parent
          onclick={() => grouping.toggle(fold)}
          type="button"
          {@attach landRegroup(() => regroupKey)}
        >
          {#if by === "project"}
            <ProjectMark
              chevronOnReach
              name={label}
              {open}
              rowToggles
              {status}
            />
          {:else}
            <!-- A bare glyph, open or folded, as the rail's own glyphs
                 stand: a bare mark keeps its face whatever it holds
                 (TreeMark), and its count names its switch. -->
            <TreeMark
              count={open ? 0 : count}
              countIsStatus
              {open}
              rowToggles
              {status}
            >
              {#snippet face()}
                {#if by === "machine"}
                  <OsMark class="size-icon-16" os={machineOs(groupKey)} />
                {:else if by === "area"}
                  <IconLayers aria-hidden="true" class="size-icon-16" />
                {:else}
                  <IconCalendar aria-hidden="true" class="size-icon-16" />
                {/if}
              {/snippet}
            </TreeMark>
          {/if}
          {@render name()}
          {@render trail?.()}
        </button>
      {/if}
    {/snippet}
  </Sidebar.MenuButton>
{/snippet}

{#if project && endAt}
  <FolderMenu
    cwd={folderOf(project)}
    {endAt}
    onnew={() => newSession({ projectId: project.id })}
    {project}
  >
    {@render row()}
  </FolderMenu>
  <!-- An end asked from this row's menu, under it; its stops park under
       the project's own row in Projects. -->
  <RailProjectEnd at={endAt} opener={() => rowEl} projectId={project.id} />
{:else}
  {@render row()}
{/if}
