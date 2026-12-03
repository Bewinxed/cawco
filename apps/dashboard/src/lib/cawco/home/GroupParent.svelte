<script lang="ts">
  /**
   * A group of the sidebar's lists (Recent's day, project, area or machine;
   * Projects' area or machine) as a tree parent: its own tree mark (a day
   * the calendar, an area the layers, a machine its OS mark, a project its
   * ProjectMark) and its name, the rows under it hung from that mark by the
   * rail's nesting lines (tree-lines.ts). A day, an area or a machine has
   * no page: its row is the switch that folds them. A project's group is
   * the project's row too: its body opens the project (project-press.ts),
   * as its row in Projects does, and its mark is the switch that folds the
   * sessions under it. Folded, the mark shows how many it holds. It is the row's
   * own box a regroup moves (`data-regroup`), a parent the regroup makes
   * fading in where it stands and one it removes fading out where it stood
   * (motion/share `regroup`).
   *
   * A project's group in Recent is that project said again, so it answers
   * to the project's menu (FolderMenu: right-click on a desk, a long press
   * under a finger), as its row in Projects does; an end asked from it
   * unfolds under this row (`endAt`).
   */
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import { IconCalendar, IconLayers } from "#lib/icons.js";
  import { landRegroup } from "../../platform/motion/share.svelte";
  import FolderMenu from "../FolderMenu.svelte";
  import { markColour, markHue } from "../mark";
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
  import { machineOs, projectHue } from "./recent.svelte";

  let {
    by,
    label,
    path,
    groupKey,
    count,
    endAt,
  }: {
    by: "day" | "project" | "area" | "machine";
    label: string;
    /** Its path in its list: its fold's name, and its key for a regroup's flight. */
    path: string;
    /** Its key at its level: a project's id (its hue), a machine's (its mark). */
    groupKey: string;
    /** The rows it holds: said on its mark while they are folded. */
    count: number;
    /** Where an end asked from a project group's menu unfolds (project-end.svelte.ts): under this row. */
    endAt?: string;
  } = $props();

  const open = $derived(!grouping.folded(path));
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
     too), which the rail's hover ghost lands on as on any row
     (`data-rail-row`); under a finger it is the touch floor tall. -->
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
          style:--mark-hit-gap="var(--spacing-space-2)"
          {@attach landRegroup(() => regroupKey)}
        >
          <ProjectMark
            count={open ? 0 : count}
            holds="sessions"
            hue={projectHue(groupKey)}
            name={label}
            ontoggle={() => grouping.toggle(path)}
            {open}
          />
          {@render name()}
        </a>
      {:else}
        <button
          {...props}
          bind:this={rowEl}
          aria-expanded={open}
          class="{props.class} text-tx"
          data-regroup={regroupKey}
          data-regroup-parent
          onclick={() => grouping.toggle(path)}
          type="button"
          {@attach landRegroup(() => regroupKey)}
        >
          {#if by === "project"}
            <ProjectMark
              count={open ? 0 : count}
              hue={projectHue(groupKey)}
              name={label}
              {open}
              rowToggles
            />
          {:else}
            <!-- A bare glyph while it is open, as the rail's own glyphs
                 stand; folded, its count stands on a tile in its own hue,
                 with the deck behind. -->
            <TreeMark
              count={open ? 0 : count}
              countIsStatus
              fill={open ? undefined : markColour(markHue(path))}
              {open}
              rowToggles
            >
              {#snippet face()}
                {#if by === "machine"}
                  <OsMark class="size-icon-sm" os={machineOs(groupKey)} />
                {:else if by === "area"}
                  <IconLayers aria-hidden="true" class="size-icon-sm" />
                {:else}
                  <IconCalendar aria-hidden="true" class="size-icon-sm" />
                {/if}
              {/snippet}
            </TreeMark>
          {/if}
          {@render name()}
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
