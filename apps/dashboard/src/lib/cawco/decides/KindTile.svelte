<script lang="ts">
  /**
   * One kind of choice on the card of the member who decides it. The whole
   * tile is the press that hands it over: its glyph, its name with the scope
   * glyph on a project's page (the globe follows the fleet, the folder is
   * this project's own), the example agents read, and the swap glyph. The
   * press opens who it can go to in the kit's popover, hung from the tile:
   * nothing on the page moves, and the tile stands edged in coral while it is
   * open. Escape gives the focus back to the tile; a press elsewhere closes
   * it and lands where it lands.
   *
   * Brief (the project's settings view), it is this tile with its name
   * alone: its example is its tooltip and its hand-over's head, and while it
   * is custom here the design graph dials' reset arrow stands in it, which
   * puts this kind alone back.
   *
   * While the hub writes a hand-over or a put-back the swap glyph breathes;
   * a refusal stands under the tile in the hub's words, with Try again.
   */
  import type { Kind, Member } from "@cawco/core/decides";
  import { configureWords } from "@cawco/core/words/configure";
  import { decidesWords } from "@cawco/core/words/decides";
  import type { Snippet } from "svelte";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconFolder,
    IconGlobe,
    IconReset,
    IconTransfer,
  } from "#lib/icons.js";
  import { MARK_TINT, markOfNumber } from "../mark";
  import type { Fault } from "./decides.svelte";
  import { kindGlyph } from "./kind-glyph";

  let {
    kind,
    holder,
    fleetWho,
    own,
    project,
    handing,
    asking,
    fault,
    width,
    onhanding,
    onputback,
    list,
    brief = false,
  }: {
    /** A write the hub has not answered moves it. */
    asking: string | null;
    /** A write that moved it, refused. */
    fault: Fault | null;
    /** The member the fleet sends it to. */
    fleetWho: Member | undefined;
    /** Its hand-over is open now. */
    handing: boolean;
    /** The member who holds it, whose hue washes it when it is this project's own. */
    holder: Member;
    kind: Kind;
    /** Who it can go to, drawn in its popover. */
    list: Snippet<[string]>;
    /** Opens or closes its hand-over. */
    onhanding: (open: boolean) => void;
    onputback: () => void;
    /** This project set it itself, rather than following the fleet. */
    own: boolean;
    /** The project's name; null on the fleet's page, which shows no scope. */
    project: string | null;
    /** The popover's width, for the rows it holds. */
    width: string;
    /** Its name alone, its example in its tooltip, no put-back of its own (Roster `brief`). */
    brief?: boolean;
  } = $props();

  const uid = $props.id();
  let tile = $state<HTMLElement | null>(null);
  let popover = $state<HTMLElement | null>(null);

  const Glyph = $derived(kindGlyph(kind.id));
  const Scope = $derived(own ? IconFolder : IconGlobe);
  /**
   * Its ground, which says who set it: washed in its holder's label tint
   * where this project set it, a well where it follows the fleet. Its list
   * standing open is the cover press's own (its `aria-expanded`).
   */
  const surface = $derived(
    own && holder.hue !== null
      ? MARK_TINT[markOfNumber(holder.hue)]
      : wellVariants()
  );
  /** A kind's example as a tooltip says it: agents read it as a list, in lower case with no full stop. */
  const sentence = (example: string): string =>
    `${example.charAt(0).toUpperCase()}${example.slice(1)}${example.endsWith(".") ? "" : "."}`;
  const scopeTip = $derived.by(() => {
    if (project === null) {
      return null;
    }
    const subject = fleetWho?.subject ?? "";
    return own
      ? decidesWords.ownTip(project, subject)
      : decidesWords.followsFleetTip(subject);
  });
  const tip = $derived.by(() => {
    if (brief) {
      return own && scopeTip
        ? `${sentence(kind.example)} ${scopeTip}`
        : sentence(kind.example);
    }
    return scopeTip
      ? `${decidesWords.handOver}. ${scopeTip}`
      : decidesWords.handOver;
  });
</script>

<div class="flex min-w-0 flex-col items-stretch gap-inside">
  <div
    bind:this={tile}
    class={[
      "relative flex lead-axis min-w-0 gap-x-items steps-in rounded-sm p-inset transition-control",
      surface,
    ]}
    data-slot="kind-tile"
  >
    <IconTile icon={Glyph} />
    <div class="lead-words min-w-0 flex-auto">
      <span class="flex min-w-0 flex-wrap items-center gap-x-inside">
        <span class="min-w-0 font-medium wrap-anywhere text-tx type-label"
          >{kind.name}</span
        >
        {#if project !== null}
          <Scope aria-hidden="true" class="size-icon-16 flex-none text-tx-2" />
        {/if}
      </span>
      {#if !brief}
        <span
          class="block wrap-anywhere text-tx-2 type-meta first-letter:uppercase"
          >{kind.example}</span
        >
      {/if}
    </div>
    {#if own && brief}
      <!-- Custom here: the design graph dials' reset arrow (DialRow), over
           the tile's press, which puts this kind alone back. -->
      <span class="relative z-1 lead-mark flex-none">
        <Tip label={decidesWords.giveBack}>
          {#snippet children(tip)}
            <Button
              {...tip}
              aria-disabled={asking !== null || undefined}
              aria-label="{decidesWords.giveBack}: {kind.name}"
              icon={IconReset}
              onclick={() => {
                if (asking === null) {
                  onputback();
                }
              }}
              size="icon-xs"
              tone="edited"
              variant="ghost"
            />
          {/snippet}
        </Tip>
      </span>
    {/if}
    <span class="lead-mark size-icon-16 flex-none">
      {#if asking}
        <LiveDot />
      {:else}
        <IconTransfer aria-hidden="true" class="size-icon-16 text-tx-2" />
      {/if}
    </span>
    {#if asking}
      <span class="sr-only" role="status">{asking}</span>
    {/if}
    <Popover.Root bind:open={() => handing, onhanding}>
      <Tooltip.Root disabled={handing}>
        <Popover.Trigger>
          {#snippet child({ props: pop })}
            <Tooltip.Trigger {...pop}>
              {#snippet child({ props })}
                <Button
                  variant="ghost"
                  size="cover"
                  {...props}
                  aria-label={[
                    decidesWords.handOverKind(kind.name),
                    brief ? sentence(kind.example) : null,
                    scopeTip,
                  ]
                    .filter(Boolean)
                    .join(". ")}
                  class="absolute inset-0"
                  aria-disabled={asking !== null || undefined}
                  data-kind-press={kind.id}
                ></Button>
              {/snippet}
            </Tooltip.Trigger>
          {/snippet}
        </Popover.Trigger>
        <Tooltip.Content>{tip}</Tooltip.Content>
      </Tooltip.Root>
      <Popover.Content
        align="start"
        aria-labelledby="{uid}-head"
        customAnchor={tile}
        gap="none"
        height="room"
        pad="rows"
        onCloseAutoFocus={(event) => {
          // A pick put the focus on the tile already (Roster), which then
          // flies to its new card: the focus stays where it was put.
          const at = document.activeElement;
          if (at && at !== document.body && !popover?.contains(at)) {
            event.preventDefault();
          }
        }}
        overflow="scroll"
        side="bottom"
        style="--pop-w: {width}; --pop-max-h: none"
        width="room"
        bind:ref={popover}
      >
        {@render list(`${uid}-head`)}
      </Popover.Content>
    </Popover.Root>
  </div>
  {#if own && !brief}
    <Button
      aria-disabled={asking !== null || undefined}
      class="self-center"
      label={decidesWords.giveBack}
      onclick={() => {
        if (asking === null) {
          onputback();
        }
      }}
      pad="none"
      size="xs"
      variant="link"
    />
  {/if}
  <RowFault
    again={fault?.again}
    againLabel={configureWords.tryAgain}
    reason={fault?.reason}
  />
</div>
