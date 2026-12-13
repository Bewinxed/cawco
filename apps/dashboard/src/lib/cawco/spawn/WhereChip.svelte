<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { spawnWords } from "@cawco/core/words/spawn";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import MiddleClip from "#lib/components/ui/middle-clip/middle-clip.svelte";
  /**
   * Where the session runs as one chip, read as an address: its machine, its
   * project and its folder or repository, each after its own glyph, filling
   * in from the start as they are picked. It opens one popover whose tabs
   * hold the machine list (MachineList), the project list (ProjectList) and
   * the location (LocationSection), the same three the machines, project
   * and location chips open. Picking a project fills in the machine and the
   * folder, and the popover closes on it.
   *
   * With no machine picked, the one pick Start waits on, the chip leads with
   * the needs-you mark (DESIGN.md, Status: `needs` waits on you) and opens
   * on the Machine tab; after a press of Start it reads failed.
   */
  import {
    IconChevronDown as Down,
    IconToolFiles as Files,
    IconFolderGit as FolderGit,
    IconFolderOpen as FolderOpen,
    IconServerSquare as Server,
  } from "#lib/icons.js";
  import { connect } from "../connect/installs.svelte";
  import { placeLabel } from "./LocationChip.svelte";
  import LocationSection, {
    type LocationFields,
  } from "./LocationSection.svelte";
  import MachineList from "./MachineList.svelte";
  import NeedsDot from "./NeedsDot.svelte";
  import NsPopover from "./NsPopover.svelte";
  import type { MachineItem, ProjectItem } from "./ns-types";
  import ProjectList from "./ProjectList.svelte";
  import { readRepos } from "./RepoPicker.svelte";

  type Tab = "machines" | "project" | "location";

  let {
    open,
    onchange,
    pressed = false,
    machines,
    selected,
    ontoggle,
    projects,
    projectId,
    home,
    startsIn,
    onpick,
    onclear,
    oncreate,
    location,
  }: {
    open: boolean;
    onchange: (open: boolean) => void;
    /** Start was pressed (NewSessionForm `pressed`). */
    pressed?: boolean;
    machines: MachineItem[];
    selected: string[];
    ontoggle: (id: string) => void;
    projects: ProjectItem[];
    projectId: string | undefined;
    /** The chosen machine's home folder, absolute. */
    home: string | undefined;
    /** A continuation's project, said rather than picked: its tab is gone. */
    startsIn?: string;
    onpick: (project: ProjectItem) => void;
    onclear: () => void;
    oncreate: (draft: { name: string; path: string }) => Promise<void>;
    /** The location's fields, as the location chip takes them. */
    location: LocationFields & {
      asked?: boolean;
      oncommit: () => void;
      onclosefocus: () => boolean;
    };
  } = $props();

  // The machine's repositories are asked for as the chip stands, as the
  // location chip asks (LocationChip): the Location tab finds them there.
  $effect(() => {
    if (location.machineId) {
      detach(readRepos(location.machineId), "repositories");
    }
  });

  const picked = $derived(machines.filter((row) => selected.includes(row.id)));
  const machineName = $derived.by(() => {
    if (picked.length === 0) {
      return "";
    }
    return picked.length === 1
      ? picked[0].name
      : spawnWords.machines.count(picked.length);
  });
  const projectName = $derived(
    startsIn ?? projects.find((row) => row.id === projectId)?.name
  );
  const place = $derived(
    placeLabel(location.mode, location.dir, location.repo)
  );
  /** The address as words: the chip's accessible name. */
  const address = $derived(
    machineName
      ? [machineName, projectName, place.label].filter(Boolean).join(", ")
      : spawnWords.machines.select
  );

  /** The location's own fields, without where the focus goes as the popover shuts. */
  const section = $derived.by(() => {
    const { onclosefocus: _, ...fields } = location;
    return fields;
  });

  let tab = $state<Tab>("machines");
  /** It opens on the Machine tab while no machine is picked. */
  function toggle(value: boolean): void {
    if (value && picked.length === 0) {
      tab = "machines";
    }
    onchange(value);
  }
  // Start held by the folder opens the chip (NewSessionForm `start`): it
  // opens on the Location tab, whose field takes the focus.
  $effect(() => {
    if (open && location.asked) {
      tab = "location";
    }
  });
  /** Add machine, its focus coming back to this chip as it closes. */
  function addMachine(): void {
    onchange(false);
    connect.openNew(
      document.querySelector<HTMLElement>(
        '[aria-controls="session-where-popover"]'
      )
    );
  }
  const TABS = $derived(
    (
      [
        ["machines", spawnWords.where.machine],
        ["project", spawnWords.where.project],
        ["location", spawnWords.where.location],
      ] as const
    ).filter(([value]) => !(startsIn && value === "project"))
  );
</script>

<NsPopover
  gap={2}
  id="session-where"
  label={spawnWords.where.chip(address)}
  onchange={toggle}
  onclosefocus={location.onclosefocus}
  {open}
  rows="[data-fh]"
  selected={tab === "project" ? '[aria-pressed="true"]' : undefined}
  tall={tab === "location"}
  triggerClass={chipVariants({
    variant: "setting",
    tone: pressed && picked.length === 0 ? "fail" : undefined,
    // Never wider than its row: the folder gives way first, cut short.
    class: "min-w-0",
  })}
  triggerData={{ "data-where": true }}
  width="calc(var(--spacing) * 100)"
>
  {#snippet trigger()}
    {#if picked.length === 0}
      <NeedsDot failed={pressed} />
      <span data-slot="chip-label">{spawnWords.machines.select}</span>
    {:else}
      <Server class="text-label-cyan" />
      <span data-slot="chip-label" class="shrink-0">{machineName}</span>
      {#if projectName}
        <Files class="ms-space-1 text-label-orange" />
        <span data-slot="chip-label" class="shrink-0">{projectName}</span>
      {/if}
      {#if place.empty}
        <NeedsDot class="ms-space-1" failed={location.asked} />
      {:else if location.mode === "repo" && place.onGithub}
        <ProviderLogo class="ms-space-1" provider="github" />
      {:else if location.mode === "repo"}
        <FolderGit class="ms-space-1 text-label-orange" />
      {:else}
        <FolderOpen class="ms-space-1 text-label-orange" />
      {/if}
      <!-- A folder is a path, set in the mono face; a repository is a name. -->
      <span
        data-slot="chip-label"
        class="min-w-0 truncate data-empty:text-tx-2 data-mono:type-code"
        data-empty={place.empty || undefined}
        data-mono={(location.mode === "dir" && !place.empty) || undefined}
        title={location.mode === "repo" ? place.picked : location.dir}
        >{#if location.mode === "dir" && !place.empty}<MiddleClip
            text={place.label}
          />{:else}{place.label}{/if}</span
      >
    {/if}
    <Down data-slot="chevron" />
  {/snippet}
  <div data-slot="where-tabs" class="ns-in px-space-1 pt-space-1 pb-space-2">
    <Tabs
      onValueChange={(next) => {
        tab = next as Tab;
      }}
      size="compact"
      value={tab}
      values={TABS.map(([value]) => value)}
    >
      <TabsList aria-label={spawnWords.where.tabs}>
        {#each TABS as [value, label] (value)}
          <TabItem {label} {value} />
        {/each}
      </TabsList>
    </Tabs>
  </div>
  <div class="contents" hidden={tab !== "machines"}>
    <MachineList {machines} onconnect={addMachine} {ontoggle} {selected} />
  </div>
  {#if !startsIn}
    <div class="contents" hidden={tab !== "project"}>
      <ProjectList
        {home}
        {onclear}
        {oncreate}
        {onpick}
        open={open && tab === "project"}
        {projectId}
        {projects}
      />
    </div>
  {/if}
  {#if tab === "location"}
    <LocationSection {...section} shown={open} />
  {/if}
</NsPopover>
