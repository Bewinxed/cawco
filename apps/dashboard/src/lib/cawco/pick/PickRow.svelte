<script lang="ts">
  /**
   * One row of a session's account or model picker (in a PickList), the
   * same structure whatever it holds: a lead slot (the account's dot, the
   * model's maker), a name line and one second line, each one line that
   * ends in an ellipsis inside the row, and one trailing slot. Its height is
   * the two lines', whichever details it has; a row with no second line
   * (empty `detail`) is its name alone. Its whole name and second
   * line are its tooltip, the list's one tooltip gliding to it (focus opens
   * it too), its trigger built as a pointer first enters the row or the
   * focus first lands on it (Tip `lazy`): a list's rows are built in the
   * press that opens it, and a touch never asks for a tooltip. The option fills
   * itself (design.css `row-fill`), the whole row its slot.
   *
   * With `meter` (an account's room) the second line leads with the room
   * as the house ring, its words saying the figure.
   *
   * The trailing slot holds the check on the one the session shows (only
   * that row builds one), or the live dot while the row's limit is checked
   * again. A row at its limit stays a pick: its name goes muted and its
   * second line says the limit in the status ink. Once the limit holds, the
   * force (Move anyway, Pick anyway) stands before the trailing slot in the
   * grant look (DESIGN.md: a choice wider than what was asked is never made
   * more inviting). A row that can't be picked at all is disabled, its
   * second line saying why.
   *
   * In a context menu's PickList (pick-host.ts) the option is a radio item
   * of the menu's own and the force a menu item, so the menu's keys reach
   * both. A pick goes as the menu's (the menu closes, the group takes the
   * value), except a pick `onpick` holds (a row at its limit, being checked
   * again): the menu stays open on the row, its live dot, then its force.
   */
  import { ContextMenu, mergeProps } from "bits-ui";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { glideHere } from "#lib/components/ui/tooltip/glide.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconCheck } from "#lib/icons.js";
  import { crossIn } from "#lib/platform/arrives.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import type { Drawn } from "#lib/platform/motion/list-swap.svelte.js";
  import type { MeterState } from "../usage";
  import UsageRing from "../usage/UsageRing.svelte";
  import { pickHost } from "./pick-host";

  let {
    lead,
    name,
    value,
    detail,
    full,
    limited = false,
    checking = false,
    picked,
    pilled = false,
    disabled = false,
    mono = false,
    force,
    meter = null,
    tracks = false,
    tools,
    settled,
    animation,
    swapped,
    class: className,
    onpick,
  }: {
    /** The lead slot's mark: the account's dot, the model's maker. */
    lead: Snippet;
    name: string;
    /** What a menu's radio group takes for it (pick-host.ts `menu`); its name where none is given. */
    value?: string;
    /** The second line. */
    detail: string;
    /**
     * What the row doesn't show, line by line: why it can't be picked, what
     * its limit means. A line the row already draws (its name, its second
     * line) is never said again.
     */
    full?: string;
    /** At its limit: the name muted, the second line in the status ink. */
    limited?: boolean;
    /** Its limit is being checked again: the live dot in the trailing slot. */
    checking?: boolean;
    /** The one the session shows: the check. */
    picked: boolean;
    /** Its list marks the pick with the selection's fill (`settled`), so the row draws no check of its own. */
    pilled?: boolean;
    disabled?: boolean;
    /** The second line is an id, set in the mono face. */
    mono?: boolean;
    /** The force past a limit that held. */
    force?: { action: string; onforce: () => void };
    /** A budget's share as a meter (DESIGN.md: a fact with a shape is drawn): the ring leading the second line, which says its figure. */
    meter?: { share: number; state: MeterState } | null;
    /**
     * The row lays out on tracks of its own (PickList's `PICK_ROW_COLS`,
     * read as `--row-cols` from around it), for a list that lays its rows
     * out itself (ModelSection); without it, on its PickList's.
     */
    tracks?: boolean;
    /** Its box's place in the list around it, with `tracks`. */
    class?: string;
    /**
     * Controls of the picked row's own (a model's effort and mode chips),
     * in the row's trailing tracks over its option, so the row stays one box
     * under one highlight; their presses are theirs, never a pick. On a
     * phone they take a line of their own under the name, the option
     * reaching round them.
     */
    tools?: Snippet;
    /** The pick has settled, so the row takes the selection's fill: a list whose rows slide in keeps it off until they land. */
    settled?: boolean;
    /** Its box's `animation`, with `tracks`: a list's entrance or leave per row. */
    animation?: string;
    /** Its name in a list that is swapped (motion/list-swap), and where a swap found it part way. */
    swapped?: { key: string; from?: Drawn };
    onpick: () => void;
  } = $props();

  const glide = glideHere();
  /** Its name or second line is cut short where it is drawn: read as the pointer or the focus reaches it. */
  let cut = $state(false);
  const readCut = (event: Event) => {
    const row = event.currentTarget as HTMLElement;
    cut = [...row.querySelectorAll<HTMLElement>("[data-cut]")].some(
      (one) => one.scrollWidth > one.clientWidth
    );
  };
  /**
   * The tooltip: only what the row doesn't show (DESIGN.md, Should It
   * Exist): the whole name and second line where either is cut short, and
   * the lines of `full` the row doesn't draw. None at all otherwise.
   */
  const extra = $derived(
    (full ?? "")
      .split("\n")
      .filter((line) => line && line !== name && line !== detail)
  );
  const tipLabel = $derived(
    [...(cut ? [name, detail] : []), ...extra].filter(Boolean).join("\n")
  );
  const hostNow = pickHost();
  const inMenu = $derived(hostNow() === "menu");
  /**
   * What the row says of its fill (design.css `row-slot`): the settled pick
   * is lit; one that can't be picked never is, nor is a menu's by the bare
   * pointer (the menu's own highlight lights it).
   */
  const rowLit = $derived(settled || (disabled || inMenu ? false : undefined));
  /** A pick in a menu: `onpick` runs, and a row at its limit holds the menu open on it. */
  const select = (event: Event): void => {
    onpick();
    if (limited) {
      event.preventDefault();
    }
  };
  /**
   * The check stands on the picked row alone, fading in and out as the pick
   * moves (--duration-fast, ease-out). Drawn hidden on every other row, it
   * was four elements and two components a row, built for one to show.
   */
  const fadeCheck = (node: HTMLElement) =>
    motionOk.current ? crossIn(node) : { duration: 0 };
  const OPTION =
    "group row-cells row-fill row-corners row-start-1 border-none px-0 py-items text-start text-tx select-none press-tint transition-control aria-disabled:cursor-not-allowed";
</script>

{#snippet inside()}
  <span
    data-slot="lead"
    aria-hidden="true"
    class="col-start-2 grid size-icon-16 place-items-center group-aria-disabled:opacity-50"
    >{@render lead()}</span
  >
  <!-- The words end a step short of the next column: a gutter between the
       row's columns (its margin), the row's own padding its one inset. -->
  <span data-slot="text" class="col-start-4 grid min-w-0 grid-cols-1 me-items">
    <span
      data-slot="name"
      class="min-w-0 truncate text-tx type-label group-aria-disabled:opacity-50 group-data-limited:text-tx-2"
      data-cut><bdi>{name}</bdi></span
    >
    {#if detail && meter}
      <!-- The room as the account chip draws it (AccountSwitch): the ring
           and its figure one unit, the ring a word space from the words. -->
      <span
        data-slot="detail"
        class="flex min-w-0 items-center gap-word mark-line text-tx-2 tabular-nums type-meta group-data-limited:text-caution"
      >
        <span class="flex-none" data-box
          ><UsageRing share={meter.share} state={meter.state} /></span
        >
        <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
          >{detail}</span
        >
      </span>
    {:else if detail}
      <span
        data-slot="detail"
        class="min-w-0 truncate text-tx-2 tabular-nums type-meta group-data-limited:text-caution data-mono:type-code"
        data-cut
        data-mono={mono || undefined}>{detail}</span
      >
    {/if}
  </span>
  <span
    data-slot="trail"
    class="col-start-6 grid size-icon-16 place-items-center"
    data-box
  >
    {#if checking}
      <LiveDot size="row" />
    {:else if picked && !pilled}
      <span class="grid" transition:fadeCheck
        ><IconCheck aria-hidden="true" class="size-icon-16 text-accent" /></span
      >
    {/if}
  </span>
{/snippet}

<!-- Spans its PickList's shared columns via `row-cells` (`grid-cols-subgrid`),
     so every row's lead, body, force button, and trailing check stay locked to
     the same vertical rails across the list; with `tracks`, the same columns
     are its own. -->
<div
  data-slot="pick-row"
  onfocusin={readCut}
  onpointerenter={readCut}
  class={tracks
    ? ["row-slot rows-grid items-center animate-(--row-anim)", className]
    : ["row-slot", "row-cells"]}
  data-row-lit={rowLit}
  data-swap-row={swapped?.key}
  style:--row-anim={animation}
  style:--swap-at={swapped?.from?.at}
  style:--swap-ink={swapped?.from?.ink}
>
  <Tip
    disabled={!tipLabel}
    {glide}
    label={tipLabel}
    lazy
    side="right"
    title={name}
  >
    {#snippet children(tip)}
      {#if inMenu}
        <ContextMenu.RadioItem
          {disabled}
          onSelect={select}
          value={value ?? name}
        >
          {#snippet child({ props })}
            <div
              {...mergeProps(tip, props)}
              data-slot="option"
              aria-busy={checking || undefined}
              class={OPTION}
              data-limited={limited || undefined}
              data-menu-item
              data-row-lit={false}
            >
              {@render inside()}
            </div>
          {/snippet}
        </ContextMenu.RadioItem>
      {:else}
        <button
          {...tip}
          data-slot="option"
          aria-busy={checking || undefined}
          aria-disabled={disabled || undefined}
          aria-selected={picked}
          class={[
            OPTION,
            tools && "max-phone:row-end-3 max-phone:grid-rows-subgrid",
          ]}
          data-limited={limited || undefined}
          data-pick-row
          {disabled}
          onclick={onpick}
          role="option"
          type="button"
        >
          {@render inside()}
        </button>
      {/if}
    {/snippet}
  </Tip>
  {#if tools}
    <div
      data-slot="tools"
      class="relative col-start-5 col-end-7 row-start-1 flex items-center justify-end max-phone:col-start-4 max-phone:row-start-2 max-phone:pb-items"
    >
      {@render tools()}
    </div>
  {/if}
  {#if force && inMenu}
    <ContextMenu.Item onSelect={force.onforce}>
      {#snippet child({ props })}
        <Button
          {...props}
          class="relative col-start-5 row-start-1 me-items"
          size="xs"
          variant="grant">{force.action}</Button
        >
      {/snippet}
    </ContextMenu.Item>
  {:else if force}
    <Button
      class="relative col-start-5 row-start-1 me-items"
      onclick={force.onforce}
      size="xs"
      variant="grant">{force.action}</Button
    >
  {/if}
</div>
