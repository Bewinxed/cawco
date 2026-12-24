<script lang="ts">
  /**
   * The folders the work can run in: the ones this computer's agents worked
   * in last, each with what was last asked there, and a way to any other.
   * Caw stands on the one picked (his ledge peek, as on New project's
   * cards), so the eye finds where the work goes; a pick moves him.
   */
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { RadioGroup } from "bits-ui";
  import { untrack } from "svelte";
  import { iconCardVariants } from "#lib/components/ui/icon-card/index.js";
  import { IconFolder } from "#lib/icons.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import HarnessLogo from "../HarnessLogo.svelte";
  import Caw from "../home/Caw.svelte";
  import { waitSpan } from "../span";
  import { type FoundFolder, parentOf, underHome } from "./found";
  import OtherFolder from "./OtherFolder.svelte";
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
  /** Read once, as the cards come: the welcome is over as he stands, and he stays where he is. */
  const enters = untrack(() => arrives);
  const { cloning } = $derived(flow);
  const at = $derived(
    cloning
      ? flow.offered.length
      : flow.offered.findIndex((one) => one.path === flow.folder?.path)
  );
  /** Caw's side, px: his ledge line stands on the card's edge, and he shows over it by less than half of it. */
  const CAW = 72;

  /** What the card says under its path: the last thing asked there, or that it is new. */
  const lineOf = (one: FoundFolder): string =>
    one.fresh ? words.fresh : (one.last?.title ?? "");
  /** The strip's rows, which every card stands on: name, path, and that line where any has one. */
  const rows = $derived(
    flow.offered.some(lineOf) ? "auto auto 1fr" : "auto 1fr"
  );
</script>

<!-- The cards share one width, the strip's own share, so Caw's place is a
     count of them. On a phone they run past the edge and scroll. -->
<div
  class="group relative -mx-inset overflow-x-auto overflow-y-clip fold-room-0 px-inset no-scrollbar desk:-mx-sections desk:px-sections"
  data-worked={flow.offered.some((one) => one.last) || undefined}
  style:--count={flow.offered.length + 1}
>
  <div class="min-w-max">
    <!-- Caw's room over the cards: he shows over the one picked by this much. -->
    <div aria-hidden="true" class="relative h-9">
      {#if at >= 0 && flow.folders}
        <div
          class="translate-to-card pointer-events-none absolute inset-y-0 start-0 z-3 grid w-folder-card content-end justify-items-center motion-safe:transition-[translate] motion-safe:duration-(--duration-slow) motion-safe:ease-drawer"
          style:--at={at}
        >
          <Caw
            ledge
            onentered={onarrived}
            size={CAW}
            status="ready"
            still={!enters}
          />
        </div>
      {/if}
    </div>
    <RadioGroup.Root
      aria-label={words.title(flow.machineName)}
      class="grid grid-flow-col grid-rows-(--rows) justify-start gap-items"
      onValueChange={(path) => flow.pickFolder(path)}
      style="--rows: {rows}"
      value={cloning ? "" : (flow.folder?.path ?? "")}
    >
      {#each flow.offered as one, index (one.path)}
        <RadioGroup.Item
          class={iconCardVariants({
            class:
              "group-data-worked:min-h-28 w-folder-card row-span-full grid min-w-0 grid-rows-subgrid gap-items motion-safe:animate-ns-sec",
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
          <!-- Where it is, its own name aside: the line over says that. -->
          <span class="min-w-0 truncate text-tx-2 type-code"
            >{underHome(parentOf(one.path), flow.home)}</span
          >
          {#if lineOf(one)}
            <span class="flex min-w-0 items-start gap-inside text-tx-2"
              >{#if one.last}<HarnessLogo
                  harness={one.last.harness}
                />{/if}<span class="line-clamp-2 min-w-0 text-pretty"
                >{lineOf(one)}</span
              ></span
            >
          {/if}
        </RadioGroup.Item>
      {/each}
      <OtherFolder {flow} />
    </RadioGroup.Root>
  </div>
</div>
