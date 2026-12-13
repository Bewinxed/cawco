<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { iconTileVariants } from "#lib/components/ui/icon-tile/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  /**
   * The projects to pick from (§2.7): one row per project, or per project and
   * machine where it has a checkout, then New project…, whose fields create
   * one. The project chip's popover, and the where chip's Project tab, are
   * each this list; its holder's `open` drops a half-typed new project as it
   * shuts.
   */
  import {
    IconAdd as Add,
    IconSuccess as Check,
    IconCloseTab as Clear,
    IconToolFiles as Files,
    IconFolder as Folder,
  } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import type { ProjectItem } from "./ns-types";

  const primary = claimPrimary();

  let {
    projects,
    projectId,
    home,
    open,
    onpick,
    onclear,
    oncreate,
  }: {
    projects: ProjectItem[];
    projectId: string | undefined;
    /** The chosen machine's home folder, absolute: a new project's folder is offered under it. */
    home: string | undefined;
    /** Its holder stands open. */
    open: boolean;
    onpick: (project: ProjectItem) => void;
    /** Where the list is the only way to drop the project (the where chip's tab), a picked project offers Clear project. */
    onclear?: () => void;
    oncreate: (draft: { name: string; path: string }) => Promise<void>;
  } = $props();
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

{#if draft}
  <div class="ns-panel grid gap-space-2 p-space-1">
    <InputGroup.Root data-slot="project-chip-field" height="phone-lg">
      <InputGroup.Addon><Files /></InputGroup.Addon>
      <InputGroup.Input
        aria-label={spawnWords.project.name}
        autocapitalize="off"
        oninput={(event) => onName(event.currentTarget.value)}
        placeholder={spawnWords.project.name}
        spellcheck="false"
        value={draft.name}
      />
    </InputGroup.Root>
    <InputGroup.Root data-slot="project-chip-field" height="phone-lg">
      <InputGroup.Addon><Folder /></InputGroup.Addon>
      <InputGroup.Input
        aria-label={spawnWords.project.path}
        autocapitalize="off"
        face="mono"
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
    </InputGroup.Root>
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
        {primary}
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
          "select-none ns-in press-tint relative flex min-h-control-lg w-full items-center gap-space-3 px-space-2 py-space-2 text-start text-tx",
      })}
      data-fh="1"
      data-menu-item
      data-machine-id={row.machineId}
      data-project-id={row.id}
      onclick={() => onpick(row)}
      style:--delay={staggered(index)}
      type="button"
    >
      <span
        data-slot="tile"
        class={iconTileVariants({ class: "text-(--hue)" })}
        style:--hue={row.hue}><Files class="size-icon-16" /></span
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
  {#if onclear && projectId}
    <button
      data-slot="row"
      data-clear
      class={menuItemVariants({
        class:
          "select-none ns-in press-tint relative flex h-control-lg w-full items-center gap-space-3 px-space-2 py-space-2 text-start text-tx-2 hover:text-tx",
      })}
      data-fh="1"
      data-menu-item
      onclick={onclear}
      style:--delay={staggered(projects.length)}
      type="button"
    >
      <span data-slot="tile" class={iconTileVariants({ empty: true })}
        ><Clear class="size-icon-16" /></span
      >
      <span data-slot="name" class="type-label block"
        >{spawnWords.project.clear}</span
      >
    </button>
  {/if}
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
