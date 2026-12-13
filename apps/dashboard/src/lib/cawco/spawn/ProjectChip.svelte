<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  import { chipParts, chipVariants } from "#lib/components/ui/chip/index.js";
  /** Project chip + popover (§1.4, §2.7): pick, clear, or create a project (ProjectList). */
  import {
    IconCloseTab as Clear,
    IconChevronDown as Down,
    IconToolFiles as Files,
  } from "#lib/icons.js";
  import NsPopover from "./NsPopover.svelte";
  import type { ProjectItem } from "./ns-types";
  import ProjectList from "./ProjectList.svelte";

  let {
    projects,
    projectId,
    home,
    open,
    onchange,
    onpick,
    onclear,
    oncreate,
  }: {
    projects: ProjectItem[];
    projectId: string | undefined;
    /** The chosen machine's home folder, absolute: a new project's folder is offered under it. */
    home: string | undefined;
    open: boolean;
    onchange: (open: boolean) => void;
    onpick: (project: ProjectItem) => void;
    onclear: () => void;
    oncreate: (draft: { name: string; path: string }) => Promise<void>;
  } = $props();
  const project = $derived(projects.find((row) => row.id === projectId));
</script>

<NsPopover
  gap={2}
  id="session-project"
  label={spawnWords.project.chip(project?.name ?? spawnWords.project.none)}
  {onchange}
  {open}
  rows="[data-fh]"
  selected={'[aria-pressed="true"]'}
  triggerClass={chipVariants({
    variant: "setting",
    tone: project ? undefined : "muted",
    // Never wider than its row: a long name ends in its ellipsis.
    class: "min-w-0",
  })}
>
  {#snippet trigger()}
    <Files class="text-label-orange" />
    {#key project?.id}
      <span data-slot="chip-label" class="ns-in"
        >{project?.name ?? spawnWords.project.none}</span
      >
    {/key}
    {#if project}
      <!-- Its hit area the house's: 24px under a mouse, 44px under a finger
           (DESIGN.md, The 24 Pointer Rule; The 44 Touch Rule), over the chip
           it ends: a layer over the trigger's own touch area (its
           `hitbox`, drawn after it), which covered it under a finger, so
           a tap on the ✕ opened the popover instead. -->
      <!-- A mark of the chip's (`mark-icon`), so it stands from the words as
           the chevron it replaces does. -->
      <!-- biome-ignore lint/a11y/useSemanticElements: the clear control sits inside the chip trigger, which is already a button; buttons cannot nest -->
      <span
        data-slot="clear"
        class={[
          chipParts.remove,
          "ns-check mark-icon hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area z-1 -mr-space-1 inline-flex size-space-4 items-center justify-center",
        ]}
        onclick={(event) => {
          event.stopPropagation();
          onclear();
        }}
        onkeydown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            onclear();
          }
        }}
        role="button"
        tabindex="0"
        title={spawnWords.project.clear}><Clear class="size-icon-16" /></span
      >
    {:else}
      <Down data-slot="chevron" />
    {/if}
  {/snippet}
  <ProjectList {home} {oncreate} {onpick} {open} {projectId} {projects} />
</NsPopover>
