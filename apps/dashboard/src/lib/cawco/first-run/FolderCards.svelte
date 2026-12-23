<script lang="ts">
  /**
   * The folders the work can run in: the ones this computer's agents worked
   * in last, each with what was last asked there, and a way to any other.
   * Caw stands on the one picked (his ledge peek, as on New project's
   * cards), so the eye finds where the work goes; a pick moves him.
   */
  import { spawnWords } from "@cawco/core/words/spawn";
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { RadioGroup } from "bits-ui";
  import { iconCardVariants } from "#lib/components/ui/icon-card/index.js";
  import MiddleClip from "#lib/components/ui/middle-clip/middle-clip.svelte";
  import { IconFolder, IconFolderOpen } from "#lib/icons.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import HarnessLogo from "../HarnessLogo.svelte";
  import Caw from "../home/Caw.svelte";
  import LocationSection from "../spawn/LocationSection.svelte";
  import NsPopover from "../spawn/NsPopover.svelte";
  import { waitSpan } from "../span";
  import { type FoundFolder, underHome } from "./found";
  import type { Onboarding } from "./onboarding.svelte";

  let {
    flow,
    arrives,
    onarrived,
  }: {
    flow: Onboarding;
    /** The computer is welcomed now: he comes in by his enter. Else he stands there. */
    arrives: boolean;
    onarrived: () => void;
  } = $props();

  const words = firstRunWords.folders;
  const { draft } = $derived(flow);
  let open = $state(false);

  /** A repository to clone, picked in the popover: the last card says it. */
  const cloning = $derived(draft.repo?.trim() ?? "");
  const at = $derived(
    cloning
      ? flow.offered.length
      : flow.offered.findIndex((one) => one.path === flow.folder?.path)
  );
  /** Caw's side, px: his ledge line stands on the card's edge, and he shows over it by less than half of it. */
  const CAW = 72;

  /** What the card says under its path: the last thing asked there, or that it is new. */
  const lineOf = (one: FoundFolder): string =>
    flow.fresh ? words.fresh : (one.last?.title ?? "");
</script>

<!-- The cards share one width, the strip's own share, so Caw's place is a
     count of them. On a phone they run past the edge and scroll. -->
<div
  class="group relative -mx-inset overflow-x-auto overflow-y-clip px-inset pb-inside no-scrollbar desk:-mx-sections desk:px-sections"
  data-worked={flow.offered.some((one) => one.last) || undefined}
  style:--rise="{CAW / 2}px"
  style:--count={flow.offered.length + 1}
>
  <RadioGroup.Root
    aria-label={words.title(flow.machineName)}
    class="relative grid min-w-max auto-cols-(--card) grid-flow-col gap-items pt-(--rise)"
    onValueChange={(path) => flow.pickFolder(path)}
    style="--card: clamp(calc(var(--spacing) * 48), calc((100cqi - (var(--count) - 1) * var(--spacing-items)) / var(--count)), calc(var(--spacing) * 96))"
    value={cloning ? "" : (flow.folder?.path ?? "")}
  >
    {#if at >= 0 && flow.folders}
      <div
        aria-hidden="true"
        class="pointer-events-none absolute start-0 top-0 z-3 grid w-(--card) justify-items-center motion-safe:transition-[translate] motion-safe:duration-(--duration-slow) motion-safe:ease-drawer"
        style:translate="calc({at} * (100% + var(--spacing-items))) 0"
      >
        <div class="grid h-(--rise) content-end">
          <Caw
            ledge
            onentered={onarrived}
            size={CAW}
            status="ready"
            still={!arrives}
          />
        </div>
      </div>
    {/if}
    {#each flow.offered as one, index (one.path)}
      <RadioGroup.Item
        class={iconCardVariants({
          class:
            "group-data-worked:min-h-28 min-w-0 content-start gap-items motion-safe:animate-ns-sec",
        })}
        style="--delay: {staggered(index)}"
        value={one.path}
      >
        <span class="flex min-w-0 items-center gap-items">
          <IconFolder
            aria-hidden="true"
            class="size-icon-20 flex-none text-label-orange"
          />
          <span class="min-w-0 flex-1 truncate type-label">{one.name}</span>
          {#if one.last}
            <span class="flex-none text-tx-2 type-meta num"
              >{dueText(one.last.at, waitSpan)}</span
            >
          {/if}
        </span>
        <span class="min-w-0 text-tx-2 type-code"
          ><MiddleClip text={underHome(one.path, flow.machine?.home)} /></span
        >
        {#if lineOf(one)}
          <span class="mt-auto flex min-w-0 items-start gap-inside text-tx-2"
            >{#if one.last}<HarnessLogo harness={one.last.harness} />{/if}<span
              class="line-clamp-2 min-w-0 text-pretty">{lineOf(one)}</span
            ></span
          >
        {/if}
      </RadioGroup.Item>
    {/each}
    <!-- Any other folder, or a repository cloned: New Session's own picker. -->
    <NsPopover
      gap={2}
      id="first-run-folder"
      label={words.other}
      onchange={(next) => {
        open = next;
      }}
      {open}
      tall
      triggerClass={iconCardVariants({
        class:
          "group-data-worked:min-h-28 w-full min-w-0 gap-items motion-safe:animate-ns-sec",
      })}
      triggerData={cloning ? { "data-chosen": true } : {}}
      width="calc(var(--spacing) * 100)"
    >
      {#snippet trigger()}
        <span class="flex min-w-0 items-center gap-items">
          <IconFolderOpen
            aria-hidden="true"
            class="size-icon-20 flex-none text-tx-2"
          />
          <span class="min-w-0 flex-1 truncate type-label"
            >{cloning || words.other}</span
          >
        </span>
        <span class="text-pretty text-tx-2">{words.otherLine}</span>
      {/snippet}
      <LocationSection
        dir={draft.cwd}
        informational
        locked={false}
        machineId={flow.machine?.machineId ?? ""}
        machineName={flow.machineName}
        mode={draft.repo === undefined ? "dir" : "repo"}
        oncommit={() => {
          open = false;
        }}
        ondir={(path) => flow.pickFolder(path)}
        onmode={(mode) => draft.setSource(mode)}
        onoverride={() => draft.unlock()}
        onrepo={(repo) => {
          draft.repo = repo;
        }}
        reading={open && draft.check.pending
          ? spawnWords.form.reading
          : draft.folderNote}
        repo={draft.repo ?? ""}
        shown={open}
      />
    </NsPopover>
  </RadioGroup.Root>
</div>
