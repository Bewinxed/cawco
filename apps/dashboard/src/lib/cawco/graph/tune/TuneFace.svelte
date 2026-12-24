<script lang="ts">
  /**
   * Tune on the Controls face, redesigned in Framer's inspector grammar:
   * a tight element head with paired Parent/Child stepping, a full-width
   * Scope switch (This line | Every use), hairline-separated inspector
   * sections on recessed matte wells, and a sticky footer that appears only
   * when changes wait or a keep has spoken.
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { MediaQuery } from "svelte/reactivity";
  import { Alert, AlertTitle } from "#lib/components/ui/alert/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconArrowDownDuotone,
    IconArrowUpDuotone,
    IconTune,
  } from "#lib/icons.js";
  import { fades } from "#lib/platform/arrives.js";
  import TuneFoot from "./TuneFoot.svelte";
  import TuneInspector from "./TuneInspector.svelte";
  import TuneScope from "./TuneScope.svelte";
  import type { TuneSession } from "./tune-session.svelte";

  let { session }: { session: TuneSession } = $props();
  const element = $derived(session.element);
  /** A finger chooses on the drawing, with no mouse to click. */
  const coarse = new MediaQuery("pointer: coarse");
</script>

{#snippet stepButton(to: "parent" | "child")}
  {const label = $derived(
    to === "parent" ? tuneFaceWords.selectParent : tuneFaceWords.selectChild
  )}
  <Tip {label}>
    {#snippet children(tip)}
      <Button
        {...tip}
        aria-label={label}
        disabled={!element?.selection.ladder[to]}
        icon={to === "parent" ? IconArrowUpDuotone : IconArrowDownDuotone}
        onclick={() => session.step(to)}
        size="icon-xs"
        variant="ghost"
      />
    {/snippet}
  </Tip>
{/snippet}

<div
  class="flex min-h-0 min-w-0 flex-1 flex-col gap-items"
  data-slot="tune-face"
>
  {#if session.refusal}
    <Alert role="status" variant="warning">
      <AlertTitle>{session.refusal}</AlertTitle>
    </Alert>
  {/if}

  {#if session.reading}
    <header class="flex min-w-0 flex-col gap-items" aria-busy="true">
      <div class="flex h-control-xs min-w-0 items-center gap-inside">
        <h3 class="m-0 min-w-0 truncate type-label text-tx">
          {session.reading}
        </h3>
        <Spinner
          aria-label={tuneFaceWords.reading(session.reading)}
          box="small"
          tone="muted"
        />
      </div>
    </header>
  {:else if element}
    {#key element.selection.at}
      <div
        class="flex min-h-0 min-w-0 flex-1 flex-col gap-items"
        in:fades={"--duration-slow"}
      >
        <header class="flex min-w-0 flex-col gap-items">
          <div
            class="flex h-control-xs min-w-0 items-center justify-between gap-items"
          >
            <h3
              class="m-0 min-w-0 flex-1 truncate type-label text-tx"
              title={element.selection.at}
            >
              {element.selection.name}
            </h3>
            <div
              class={wellVariants({
                class: "flex flex-none items-center rounded-sm p-0",
              })}
            >
              {@render stepButton("parent")}
              <span aria-hidden="true" class="h-3 w-px bg-ui"></span>
              {@render stepButton("child")}
            </div>
          </div>
          <TuneScope
            every={session.reachOf("every")}
            line={session.reachOf("line")}
            moves={element.scope}
            onscope={(next) => session.setScope(next)}
          />
        </header>

        <div
          class="-mx-items min-h-0 flex-1 overflow-x-clip overflow-y-auto fold-room-0 border-t border-ui px-items pt-items"
        >
          <TuneInspector {session} />
        </div>
      </div>
    {/key}
  {:else if !session.refusal}
    <div
      class="flex flex-col items-center gap-items py-groups text-center"
      in:fades={"--duration-slow"}
    >
      <span
        aria-hidden="true"
        class={wellVariants({
          flush: true,
          class:
            "flex size-control-md items-center justify-center rounded-pill text-tx-2",
        })}
      >
        <IconTune class="size-icon-16" />
      </span>
      <p class="m-0 max-w-48 type-meta text-tx-2 text-pretty">
        {coarse.current ? tuneFaceWords.emptyTap : tuneFaceWords.emptyClick}
      </p>
    </div>
  {/if}

  <TuneFoot
    widths={session.widths}
    keeping={session.keeping}
    onkeep={() => session.keep()}
    onresetall={() => session.resetAll()}
    pending={session.pending}
    status={session.status}
    writable={session.writable}
  />
</div>
