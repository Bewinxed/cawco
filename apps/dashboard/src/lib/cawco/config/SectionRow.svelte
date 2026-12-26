<script lang="ts" module>
  /** What the row's last action came to: running, done, or why it failed. */
  export interface RowNote {
    text: string;
    tone: "busy" | "done" | "fail";
  }
</script>

<script lang="ts">
  /**
   * One row of a section list. The whole row opens the thing when it has an
   * editor, or runs `onpress` (a list's last row that adds to it); the switch, the rollout chip and the ⋯ menu sit above that link
   * so each stays its own target. What the row's last action came to, and a
   * fault, attach underneath as compact lines.
   *
   * The row is one of its list's `reflow()` marks (RowList): a row added,
   * removed or filtered away opens, closes and slides on the list's timing,
   * and so does a line arriving or leaving under it.
   *
   * Its words and its controls share the line while the words keep half of
   * it; controls that need more go under them (the words' basis, a half, and
   * the flex wrap), so a switch and a ⋯ stay beside a name that ends in an
   * ellipsis, and a row of more never squeezes its name to a few letters.
   */
  import type { Component, Snippet } from "svelte";
  import { type Fact, Facts } from "#lib/components/ui/facts/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import { land } from "#lib/platform/motion/share.svelte.js";
  import RowMenu, { type RowAction } from "./RowMenu.svelte";

  let {
    name,
    meta,
    href,
    onpress,
    icon: Icon,
    hue,
    tile,
    mono = false,
    code = false,
    whole = false,
    badge,
    rollout,
    enabled,
    ontoggle,
    toggling = false,
    actions = [],
    trailing,
    below,
    note,
    share,
    flash = false,
  }: {
    name: string;
    /** Its meta line: one string, or facts each its own element (ui/facts), a missing one left out. */
    meta?: string | readonly Fact[];
    /** The editor. Without one the row is not a link. */
    href?: string;
    /** What a press on the whole row does, for a row with no editor (the list's add row). */
    onpress?: () => void;
    icon?: Component;
    hue?: string;
    /** Replaces the icon tile, for a harness logo or an OS mark. */
    tile?: Snippet;
    mono?: boolean;
    /** Its meta in the code face, muted (a folder's path, a repository's address). */
    code?: boolean;
    /** Its meta read whole, wrapping at any character, never cut short (a folder's path). */
    whole?: boolean;
    badge?: Snippet;
    rollout?: Snippet;
    /** Present only for rows that can be switched off. */
    enabled?: boolean;
    ontoggle?: (next: boolean) => void;
    toggling?: boolean;
    actions?: RowAction[];
    /** A control of the row's own, such as a template's Add. */
    trailing?: Snippet;
    /** Faults and anything the row opens in place. */
    below?: Snippet;
    note?: RowNote;
    /**
     * For a row with no editor: the key its icon and title land from (a
     * plugin flying in from the marketplace listing it was installed from).
     */
    share?: string;
    flash?: boolean;
  } = $props();
  /** It carries controls of its own at its end. */
  const controlled = $derived(
    Boolean(rollout || trailing || (ontoggle && enabled !== undefined)) ||
      actions.length > 0
  );
  /** Its meta as facts, a single string one fact. */
  const metaFacts = $derived(typeof meta === "string" ? [meta] : (meta ?? []));

  /** A note's live mark: under way, done, or failed. */
  const NOTE_GLYPH = { busy: "working", done: "done", fail: "failed" } as const;
</script>

<li
  data-slot="item"
  class="row-cells min-w-0 rounded-sm data-flash:animate-row-flash"
  data-flash={flash || undefined}
  data-flip
  data-row-name={name}
>
  <div
    data-slot="row"
    class="group/row relative row-cells row-fill lead-axis data-meta:lead-hang focus-fill-within min-h-control-lg gap-y-inside rounded-sm lead-room-control-lg transition-control has-link-active:bg-ui light:has-link-active:bg-ui-2 light:has-link-active:inks-strong"
    data-meta={meta !== undefined || undefined}
    data-off={enabled === false || undefined}
  >
    <IconTile
      class="col-start-2"
      data-share={href ? `icon:${href}` : undefined}
      data-slot="tile"
      icon={tile ? undefined : Icon}
      style={hue ? `color: ${hue}` : undefined}
      tone="muted"
      {@attach land(() => {
        const key = href ?? share;
        return key ? `icon:${key}` : undefined;
      })}
    >
      {@render tile?.()}
    </IconTile>
    <span
      class="col-start-4 col-end-6 flex min-w-0 flex-wrap lead-axis gap-x-items gap-y-groups"
      data-slot="line"
    >
      <span data-slot="text" class="lead-words min-w-0 flex-1 basis-1/2">
        <!-- The name and its badge: where both don't fit, the badge goes
             under the name, so the name never truncates to nothing. -->
        <span
          data-slot="name"
          class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-inside text-tx transition-opacity duration-(--duration-slow) ease-out type-label group-data-off/row:opacity-55"
          data-mono={mono || undefined}
        >
          {#if href}
            <a
              class="truncate text-inherit no-underline outline-off after:absolute after:inset-0 after:rounded-inherit in-data-mono:type-code"
              data-link
              data-share="title:{href}"
              {href}
              {@attach land(() => `title:${href}`, { uniform: true })}>{name}</a
            >
          {:else if onpress}
            <button
              class="truncate text-start text-inherit outline-off after:absolute after:inset-0 after:rounded-inherit"
              data-link
              onclick={onpress}
              type="button">{name}</button
            >
          {:else}
            <!-- It opens nothing that says it whole, so it is whole here. -->
            <span
              data-slot="section-row-label"
              class="min-w-0 wrap-anywhere text-inherit no-underline outline-off in-data-mono:type-code"
              {@attach land(() => (share ? `title:${share}` : undefined), {
                uniform: true,
              })}>{name}</span
            >
          {/if}
          {#if badge}
            {@render badge()}
          {/if}
        </span>
        {#if meta !== undefined}
          <span
            data-slot="meta"
            data-whole={whole || undefined}
            data-code={code || undefined}
            class="mt-inside block text-tx-2 transition-opacity duration-(--duration-slow) ease-out type-meta group-data-off/row:opacity-55 data-code:type-code data-whole:grid data-whole:wrap-anywhere"
            title={whole ? undefined : metaFacts.filter(Boolean).join(", ")}
            ><Facts
              facts={metaFacts}
              line={whole ? "wrap" : "run"}
              tone="inherit"
            /></span
          >
        {/if}
      </span>
      {#if controlled}
        <!-- A 32px ⋯ and a 32px switch: on a coarse pointer the gap opens to
             16px, so each touch area reaches 44px before meeting its
             neighbour's. The cluster ends on the trailing keyline, centred on
             the name's line (a mark on the lead grid's axis, `lead-mark`), or
             stands under the words at their start. -->
        <span class="relative z-1 lead-mark lead-fit-control-sm flex-none">
          <span
            data-slot="controls"
            class="flex items-center gap-items ghost-rest-fill hit-gap-x-items coarse:gap-groups coarse:hit-gap-x-groups"
          >
            {#if rollout}
              {@render rollout()}
            {/if}
            {#if enabled !== undefined && ontoggle}
              <!-- It shows what the row's `enabled` says: a switch whose save
                 fails goes back to its old side when the page puts it back. -->
              <Switch
                aria-label="{enabled ? 'Turn off' : 'Turn on'} {name}"
                disabled={toggling}
                bind:checked={
                  () => enabled === true, (next) => ontoggle?.(next)
                }
              />
            {/if}
            {#if trailing}
              {@render trailing()}
            {/if}
            {#if actions.length > 0}
              <RowMenu {actions} label={name} />
            {/if}
          </span>
        </span>
      {/if}
    </span>
  </div>
  {#if below || note}
    <!-- What stands under the row, with its room round it. Holding no
         element it is not there at all: `:empty` never matches here, for
         the space Svelte leaves between two blocks. A line that folds in
         alone folds its room with it (design.css `folds-room`), so
         the rows after it move once, with the line. -->
    <div
      class="col-span-2 col-start-4 flex min-w-0 flex-col gap-items folds-room pt-inside pb-items not-has-[>*]:hidden max-phone:col-span-4 max-phone:col-start-2"
    >
      {#if note}
        <p
          data-slot="note"
          class="flex items-start gap-items mark-line wrap-anywhere text-tx-2 type-meta tone-fail:text-danger"
          data-flip
          data-tone={note.tone}
          role={note.tone === "fail" ? "alert" : "status"}
        >
          <span class="mark-cell">
            <LiveDot status={NOTE_GLYPH[note.tone]} />
          </span>
          <span>{note.text}</span>
        </p>
      {/if}
      {@render below?.()}
    </div>
  {/if}
</li>
