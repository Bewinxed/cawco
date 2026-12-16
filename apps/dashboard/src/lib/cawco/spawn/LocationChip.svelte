<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { isGitUrl, repoIdentity, repoPath } from "@cawco/core/protocol";
  import { spawnWords } from "@cawco/core/words/spawn";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import MiddleClip from "#lib/components/ui/middle-clip/middle-clip.svelte";
  /**
   * Location as a composer chip: where the session works, a repository
   * cloned for it or an existing folder, named on the chip and chosen in its
   * popover (LocationSection). A repository is named `owner/name`, beside
   * GitHub's mark when it is on GitHub; a folder by its path.
   */
  import {
    IconChevronDown as Down,
    IconFolderGit as FolderGit,
    IconFolderOpen as FolderOpen,
  } from "#lib/icons.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import LocationSection, {
    type LocationFields,
  } from "./LocationSection.svelte";
  import NsPopover from "./NsPopover.svelte";
  import { readRepos } from "./RepoPicker.svelte";

  let {
    open,
    onchange,
    oncommit,
    onclosefocus,
    asked = false,
    mode,
    onmode,
    dir,
    ondir,
    locked,
    onoverride,
    repo,
    onrepo,
    machineId,
    machineName,
    reading,
    informational,
  }: {
    open: boolean;
    onchange: (open: boolean) => void;
    /** The location is set (Enter, or "Use this folder"); the popover closes. */
    oncommit: () => void;
    /** Where focus goes as the popover closes (NsPopover `onclosefocus`). */
    onclosefocus: () => boolean;
    /** Start was pressed with the folder holding it: the popover opens on the folder's field. */
    asked?: boolean;
  } & LocationFields = $props();

  // The machine's repositories are asked for as the chip stands: its gh
  // takes 1.7s to answer, and the popover, built at its first press, finds
  // them there (RepoPicker `readRepos`).
  $effect(() => {
    if (machineId) {
      detach(readRepos(machineId), "repositories");
    }
  });
  const picked = $derived(isGitUrl(repo) ? repo.trim() : "");
  const onGithub = $derived(
    !picked || repoIdentity(picked).startsWith("github.com/")
  );
  const label = $derived.by(() => {
    if (mode === "repo") {
      return picked ? repoPath(picked) : spawnWords.location.chooseRepo;
    }
    return dir.trim() || spawnWords.location.chooseFolder;
  });
  const empty = $derived(mode === "repo" ? !picked : !dir.trim());
</script>

<NsPopover
  gap={2}
  id="session-location"
  label={spawnWords.location.chip(label)}
  {onchange}
  {onclosefocus}
  {open}
  triggerClass={chipVariants({
    variant: "setting",
    tone: empty ? "muted" : undefined,
    // Never wider than its row: a long name ends in its ellipsis.
    class: "min-w-0",
  })}
  tall
  triggerData={{ "data-gives-way": true }}
  width="calc(var(--spacing) * 100)"
>
  {#snippet trigger()}
    {#if mode === "repo" && onGithub}
      <ProviderLogo provider="github" />
    {:else if mode === "repo"}
      <FolderGit class="text-label-orange" />
    {:else}
      <FolderOpen class="text-label-orange" />
    {/if}
    <!-- A folder is a path, set in the mono face; a repository is a name. -->
    <span
      data-slot="chip-label"
      class="min-w-0 truncate data-mono:type-code"
      data-mono={(mode === "dir" && !empty) || undefined}
      title={mode === "repo" ? picked : dir}
      {@attach morph({ width: true, on: ["data-mono"] })}
      >{#if mode === "dir" && !empty}<MiddleClip
          text={label}
        />{:else}{label}{/if}</span
    >
    <Down data-slot="chevron" />
  {/snippet}
  <LocationSection
    {asked}
    {dir}
    {informational}
    {locked}
    {machineId}
    {machineName}
    {mode}
    {oncommit}
    {ondir}
    {onmode}
    {onoverride}
    {onrepo}
    {reading}
    {repo}
    shown={open}
  />
</NsPopover>
