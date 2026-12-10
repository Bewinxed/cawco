<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { iconTileVariants } from "#lib/components/ui/icon-tile/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  /** Project chip + popover (§1.4, §2.7): pick, clear, or create a project. */
  import {
    IconAdd as Add,
    IconSuccess as Check,
    IconCloseTab as Clear,
    IconChevronDown as Down,
    IconToolFiles as Files,
    IconFolder as Folder,
  } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import NsPopover from "./NsPopover.svelte";
  import type { ProjectItem } from "./ns-types";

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
  /** Where a new project's folder is offered: `code` under the machine's home, sent absolute. */
  const codeDir = $derived(home ? `${home}/code` : undefined);
  let draft = $state<{ name: string; path: string } | null>(null);
  let creating = $state(false);
  let createError = $state("");
  const slug = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/gu, "-");
  $effect(() => {
    if (!open) {
      draft = null;
      createError = "";
    }
  });
  function onName(value: string) {
    if (!draft) {
      return;
    }
    const follows =
      draft.path === "" ||
      (codeDir !== undefined &&
        draft.path === `${codeDir}/${slug(draft.name)}`);
    draft = {
      name: value,
      path:
        follows && codeDir !== undefined
          ? `${codeDir}/${slug(value)}`
          : draft.path,
    };
  }
  async function create() {
    if (!draft) {
      return;
    }
    creating = true;
    createError = "";
    try {
      await oncreate({ name: draft.name.trim(), path: draft.path.trim() });
      draft = null;
    } catch (cause) {
      createError = failureWords(cause);
    } finally {
      creating = false;
    }
  }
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
      <!-- biome-ignore lint/a11y/useSemanticElements: the clear control sits inside the chip trigger, which is already a button; buttons cannot nest -->
      <span
        data-slot="clear"
        class="ns-check hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area select-none relative z-1 -mr-space-1 inline-flex size-space-4 items-center justify-center rounded-xs text-tx-2 transition-[background-color,color] duration-(--duration-fast) ease-out hover:bg-ui hover:text-tx"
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
  {#if draft}
    <div class="ns-panel grid gap-space-2 p-space-1">
      <label
        data-slot="project-chip-field"
        class="control control-field flex h-control-md max-phone:h-control-lg items-center gap-space-2 rounded-sm px-space-3"
      >
        <Files class="size-icon-16 flex-none text-tx-2" />
        <input
          aria-label={spawnWords.project.name}
          autocapitalize="off"
          class="type-body coarse:text-input-floor min-w-0 flex-1 p-0 text-tx placeholder:text-tx-2"
          oninput={(event) => onName(event.currentTarget.value)}
          placeholder={spawnWords.project.name}
          spellcheck="false"
          value={draft.name}
        />
      </label>
      <label
        data-slot="project-chip-field"
        class="control control-field flex h-control-md max-phone:h-control-lg items-center gap-space-2 rounded-sm px-space-3"
      >
        <Folder class="size-icon-16 flex-none text-tx-2" />
        <input
          aria-label={spawnWords.project.path}
          autocapitalize="off"
          class="min-w-0 flex-1 p-0 font-(family-name:--font-mono) type-body coarse:text-input-floor text-tx placeholder:text-tx-2"
          oninput={(event) => {
            if (draft) {
              draft = { ...draft, path: event.currentTarget.value };
            }
          }}
          placeholder={codeDir
            ? `${codeDir}/project`
            : spawnWords.project.pathPlaceholder}
          spellcheck="false"
          value={draft.path}
        />
      </label>
      <div
        data-slot="actions"
        class="mt-space-1 flex items-center justify-end gap-space-2"
      >
        <span class="type-meta min-w-0 flex-1 truncate text-danger" role="alert"
          >{createError}</span
        >
        <Button
          onclick={() => {
            draft = null;
          }}
          size="sm"
          variant="neutral"
        >
          {spawnWords.form.back}
        </Button>
        <Button
          variant="primary"
          disabled={!(draft.name.trim() && draft.path.trim())}
          failed={createError !== ""}
          label={spawnWords.project.create}
          onclick={create}
          pending={creating}
          pendingLabel={spawnWords.project.creating}
          size="sm"
        />
      </div>
    </div>
  {:else}
    <!-- One row per project, or, with no machine chosen, per project and
         machine where it has a checkout (its meta line names the machine). -->
    {#each projects as row, index (`${row.id}:${row.machineId}`)}
      {@const on = row.id === projectId}
      <button
        data-slot="row"
        aria-pressed={on}
        class={menuItemVariants({
          class:
            "select-none ns-in press-tint relative flex h-control-lg w-full items-center gap-space-3 px-space-2 py-space-2 text-start text-tx",
        })}
        data-fh="1"
        data-menu-item
        data-machine-id={row.machineId}
        data-project-id={row.id}
        onclick={() => onpick(row)}
        style:--delay={staggered(index)}
        type="button"
      >
        <span data-slot="tile" class={iconTileVariants()} style:color={row.hue}
          ><Files class="size-icon-16" /></span
        >
        <span data-slot="text" class="min-w-0 flex-1">
          <span data-slot="name" class="type-label block">{row.name}</span>
          <span data-slot="meta" class="type-meta block truncate text-tx-2"
            >{row.machine ? `${row.path} on ${row.machine}` : row.path}</span
          >
        </span>
        {#if on}
          <Check class="ns-check size-icon-16 flex-none text-accent" />
        {/if}
      </button>
    {/each}
    <!-- It comes in in its place among the rows, never ahead of the rows
         above it: drawn at once, it stood under the first rows with the
         space of the rows still coming in between. -->
    <div
      data-slot="divider"
      class="ns-in mx-space-1 my-space-1 border-t border-ui"
      style:--delay={staggered(projects.length)}
    ></div>
    <button
      data-slot="row"
      data-add
      class={menuItemVariants({
        class:
          "select-none ns-in press-tint relative flex h-control-lg w-full items-center gap-space-3 px-space-2 py-space-2 text-start text-tx-2 hover:text-tx",
      })}
      data-fh="1"
      data-menu-item
      onclick={() => {
        draft = { name: "", path: "" };
      }}
      style:--delay={staggered(projects.length)}
      type="button"
    >
      <span data-slot="tile" class={iconTileVariants({ empty: true })}
        ><Add class="size-icon-16" /></span
      >
      <span data-slot="name" class="type-label block"
        >{spawnWords.project.new}</span
      >
    </button>
  {/if}
</NsPopover>
