<script lang="ts" module>
  import { isGitUrl, repoIdentity, repoPath } from "@cawco/core/protocol";
  import { spawnWords } from "@cawco/core/words/spawn";

  /**
   * How a location reads on a chip: a repository by `owner/name` (`picked`
   * its URL, `onGithub` when GitHub's mark stands before it), a folder by
   * its path, and the ask to choose one while none is set (`empty`). The
   * location chip and the where chip both read it.
   */
  export function placeLabel(mode: "dir" | "repo", dir: string, repo: string) {
    const picked = isGitUrl(repo) ? repo.trim() : "";
    const onGithub = !picked || repoIdentity(picked).startsWith("github.com/");
    if (mode === "repo") {
      return {
        picked,
        onGithub,
        label: picked ? repoPath(picked) : spawnWords.location.chooseRepo,
        empty: !picked,
      };
    }
    return {
      picked,
      onGithub,
      label: dir.trim() || spawnWords.location.chooseFolder,
      empty: !dir.trim(),
    };
  }
</script>

<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import MiddleClip from "#lib/components/ui/middle-clip/middle-clip.svelte";
  /**
   * Location as a composer chip: where the session works, a repository
   * cloned for it or an existing folder, named on the chip and chosen in its
   * popover (LocationSection), or on a phone in a step of the sheet the form
   * stands in (`step`, NewSessionForm), whose field, folders and act no
   * popover has the room for over a keyboard. A repository is named `owner/name`, beside
   * GitHub's mark when it is on GitHub; a folder by its path. With a machine
   * picked and none set, Start waits on it: the chip leads with the
   * needs-you mark (NeedsDot).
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
  import NeedsDot from "./NeedsDot.svelte";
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
    step = false,
  }: {
    /** It opens a step of its sheet, which its form draws: no popover here. */
    step?: boolean;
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
  const { picked, onGithub, label, empty } = $derived(
    placeLabel(mode, dir, repo)
  );
  const chip = $derived(
    chipVariants({
      variant: "setting",
      tone: empty ? "muted" : undefined,
      // Never wider than its row: a long name ends in its ellipsis.
      class: "min-w-0",
    })
  );
  const says = $derived(spawnWords.location.chip(label));
</script>

{#snippet face()}
  {#if empty && machineId}
    <NeedsDot failed={asked} />
  {:else if mode === "repo" && onGithub}
    <ProviderLogo provider="github" />
  {:else if mode === "repo"}
    <FolderGit class="text-label-orange" />
  {:else}
    <FolderOpen class="text-label-orange" />
  {/if}
  <!-- A folder is a path, set in the mono face; a repository is a name.
       The path stands on the chips' baseline: on the chip's own line
       height, its capitals' middle where the chip's words have theirs,
       then lowered by half what their cap height has over its own (the
       root's face is the chip's). -->
  <span
    data-slot="chip-label"
    class="min-w-0 truncate data-mono:type-code data-mono:leading-(--text-base)! data-mono:translate-y-mono-drop"
    data-mono={(mode === "dir" && !empty) || undefined}
    title={mode === "repo" ? picked : dir}
    {@attach morph({ width: true, on: ["data-mono"] })}
    >{#if mode === "dir" && !empty}<MiddleClip
        text={label}
      />{:else}{label}{/if}</span
  >
  <Down data-slot="chevron" />
{/snippet}

{#if step}
  <button
    type="button"
    aria-label={says}
    class={["hitbox pointer-coarse:hitbox:touch-area select-none", chip]}
    data-gives-way
    id="session-location"
    onclick={() => onchange(true)}
  >
    {@render face()}
  </button>
{:else}
  <NsPopover
    gap={2}
    id="session-location"
    label={says}
    {onchange}
    {onclosefocus}
    {open}
    trigger={face}
    triggerClass={chip}
    tall
    triggerData={{ "data-gives-way": true }}
    width="calc(var(--spacing) * 100)"
  >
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
{/if}
