<script lang="ts">
  /**
   * The last folder card: any folder on the computer, or a repository cloned
   * for the work, chosen in New Session's own picker. What is typed there is
   * the picker's until it is chosen (Enter, Use this folder, a repository
   * picked) or put away, so the cards beside it stay as they are meanwhile.
   */
  import { isGitUrl, repoPath } from "@cawco/core/protocol";
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { iconCardVariants } from "#lib/components/ui/icon-card/index.js";
  import { IconFolderGit, IconFolderOpen } from "#lib/icons.js";
  import LocationSection from "../spawn/LocationSection.svelte";
  import NsPopover from "../spawn/NsPopover.svelte";
  import CardRows from "./CardRows.svelte";
  import { underHome } from "./found";
  import type { Onboarding } from "./onboarding-flow.svelte";

  let { flow }: { flow: Onboarding } = $props();

  const words = firstRunWords.folders;
  const { cloning, home } = $derived(flow);
  let open = $state(false);
  /** What stands in the picker. */
  let mode = $state<"dir" | "repo">("dir");
  let dir = $state("");
  let repo = $state("");
  /** The folder it opened on: put away as it came, nothing is chosen. */
  let from = "";

  function opens() {
    mode = cloning ? "repo" : "dir";
    repo = cloning ?? "";
    dir = cloning
      ? underHome(flow.draft.cwd, home)
      : underHome(flow.folder?.path ?? "~", home);
    from = dir;
  }
  /** A clone goes beside the person's other folders, never into the one picked. */
  function turn(next: "dir" | "repo") {
    mode = next;
    dir = underHome(
      next === "repo" ? flow.beside : (flow.folder?.path ?? "~"),
      home
    );
  }
  function takes() {
    if (mode === "repo") {
      if (isGitUrl(repo)) {
        flow.clone(repo.trim(), dir.trim());
      }
    } else if (dir.trim()) {
      flow.pickFolder(dir.trim());
    }
  }
</script>

<NsPopover
  gap={2}
  id="first-run-folder"
  label={words.other}
  onchange={(next) => {
    if (next) {
      opens();
    } else if (mode === "repo" || dir !== from) {
      takes();
    }
    open = next;
  }}
  {open}
  tall
  triggerClass={iconCardVariants({
    class:
      "w-folder-card row-span-full grid min-w-0 grid-rows-subgrid gap-items motion-safe:animate-ns-sec",
  })}
  triggerData={cloning ? { "data-chosen": true } : {}}
  width="calc(var(--spacing) * 100)"
>
  {#snippet trigger()}
    <span class="flex w-full min-w-0 items-center gap-items">
      {#if cloning}
        <IconFolderGit
          aria-hidden="true"
          class="size-icon-20 flex-none text-label-orange"
        />
      {:else}
        <IconFolderOpen
          aria-hidden="true"
          class="size-icon-20 flex-none text-tx-2"
        />
      {/if}
      <span class="min-w-0 flex-1 truncate type-label"
        >{cloning ? repoPath(cloning) : words.other}</span
      >
    </span>
    <CardRows />
    <span class="col-start-1 row-start-2 -row-end-1 text-pretty text-tx-2"
      >{cloning
        ? words.clonedInto(underHome(flow.draft.cwd, home))
        : words.otherLine}</span
    >
  {/snippet}
  <LocationSection
    {dir}
    informational
    locked={false}
    machineId={flow.machine?.machineId ?? ""}
    machineName={flow.machineName}
    {mode}
    oncommit={() => {
      takes();
      open = false;
    }}
    ondir={(path) => {
      dir = path;
    }}
    onmode={turn}
    onoverride={() => undefined}
    onrepo={(url) => {
      repo = url;
    }}
    reading=""
    {repo}
    shown={open}
  />
</NsPopover>
