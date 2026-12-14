<script lang="ts">
  /**
   * Tune on the Controls face, redesigned in Framer's inspector grammar:
   * a tight element head with paired Parent/Child stepping, a full-width
   * Scope switch (This line | Every use), hairline-separated inspector
   * sections on recessed matte wells, and a sticky footer that appears only
   * when changes wait or a keep has spoken.
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { fade } from "svelte/transition";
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
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import TuneFoot from "./TuneFoot.svelte";
  import TuneInspector from "./TuneInspector.svelte";
  import TuneScope from "./TuneScope.svelte";
  import type { TuneOffers } from "./tune-offers";
  import type { TuneSession } from "./tune-session.svelte";

  let {
    session,
    offers = null,
  }: {
    session: TuneSession;
    /** How a value whose edit goes to the agent is drawn; none draws today's refusal. */
    offers?: TuneOffers | null;
  } = $props();
  /** Under its own press (the `own` look), what waits for the agent is no keep's. */
  const own = $derived(offers?.look === "own" ? offers : null);
  const element = $derived(session.element);
</script>

{#snippet stepButton(to: "parent" | "child")}
  {@const label =
    to === "parent" ? tuneFaceWords.selectParent : tuneFaceWords.selectChild}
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
  class="flex min-h-0 min-w-0 flex-1 flex-col gap-space-3"
  data-slot="tune-face"
>
  {#if session.refusal}
    <Alert role="status" variant="warning">
      <AlertTitle>{session.refusal}</AlertTitle>
    </Alert>
  {/if}

  {#if session.reading}
    <header class="flex min-w-0 flex-col gap-space-2" aria-busy="true">
      <div class="flex h-control-xs min-w-0 items-center gap-space-2">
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
        class="flex min-h-0 min-w-0 flex-1 flex-col gap-space-3"
        in:fade={{ duration: dur("--duration-slow"), easing: easeOut }}
      >
        <header class="flex min-w-0 flex-col gap-space-2">
          <div
            class="flex h-control-xs min-w-0 items-center justify-between gap-space-2"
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
              <span aria-hidden="true" class="h-space-3 w-px bg-ui"></span>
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
          class="-mx-space-2 min-h-0 flex-1 overflow-x-clip overflow-y-auto border-t border-ui px-space-2 pt-space-3"
        >
          <TuneInspector {offers} {session} />
        </div>
      </div>
    {/key}
  {:else if !session.refusal}
    <div
      class="flex flex-col items-center gap-space-2 py-space-6 text-center"
      in:fade={{ duration: dur("--duration-slow"), easing: easeOut }}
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
        {tuneFaceWords.empty}
      </p>
    </div>
  {/if}

  <TuneFoot
    asking={own ? { count: own.asking, onsend: own.onsend } : null}
    widths={session.widths}
    keeping={session.keeping}
    onkeep={() => session.keep()}
    onresetall={() => session.resetAll()}
    pending={session.pending}
    status={session.status}
    writable={session.writable - (own?.asking ?? 0)}
  />
</div>
