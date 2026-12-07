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
  /** Its meta as facts, a single string one fact. */
  const metaFacts = $derived(typeof meta === "string" ? [meta] : (meta ?? []));

  /** A note's live mark: under way, done, or failed. */
  const NOTE_GLYPH = { busy: "working", done: "done", fail: "failed" } as const;
</script>

<li
  data-slot="item"
  class="row-cells min-w-0 gap-y-space-1 rounded-sm data-flash:animate-row-flash"
  data-flash={flash || undefined}
  data-flip
  data-row-name={name}
>
  <div
    data-slot="row"
    class="group/row relative row-cells lead-axis min-h-control-lg gap-y-space-1 rounded-sm lead-room-control-lg transition-control has-link-active:bg-ui light:has-link-active:bg-ui-2 light:has-link-active:inks-strong"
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
      data-slot="text"
      class="col-start-4 lead-words min-w-0 @max-xs/rows:col-span-2"
    >
      <!-- The name and its badge: where both don't fit, the badge goes
           under the name, so the name never truncates to nothing. -->
      <span
        data-slot="name"
        class="flex min-w-0 flex-wrap items-center gap-x-space-2 gap-y-space-1 text-tx transition-opacity duration-(--duration-slow) ease-out type-label group-data-off/row:opacity-55"
        data-mono={mono || undefined}
      >
        {#if href}
          <a
            class="truncate text-inherit no-underline outline-off after:absolute after:inset-0 after:rounded-inherit focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent focus-visible:after:outline-solid in-data-mono:type-code"
            data-link
            data-share="title:{href}"
            {href}
            {@attach land(() => `title:${href}`, { uniform: true })}>{name}</a
          >
        {:else if onpress}
          <button
            class="truncate text-start text-inherit outline-off after:absolute after:inset-0 after:rounded-inherit focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent focus-visible:after:outline-solid"
            data-link
            onclick={onpress}
            type="button">{name}</button
          >
        {:else}
          <span
            data-slot="section-row-label"
            class="truncate text-inherit no-underline outline-off in-data-mono:type-code"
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
          class="mt-space-1 line-clip text-tx-2 transition-opacity duration-(--duration-slow) ease-out type-meta group-data-off/row:opacity-55 data-code:type-code data-whole:overflow-visible data-whole:wrap-anywhere data-whole:whitespace-normal"
          title={whole ? undefined : metaFacts.filter(Boolean).join(", ")}
          ><Facts
            facts={metaFacts}
            line={whole ? "wrap" : "one"}
            tone="inherit"
          /></span
        >
      {/if}
    </span>
    <!-- A 32px ⋯ and a 32px switch: on a coarse pointer the gap opens to 16px,
         so each touch area reaches 44px before meeting its neighbour's. The
         cluster ends on the trailing keyline, centred on the name's line (a
         mark on the lead grid's axis, `lead-mark`); in a row too narrow to
         leave the name room beside it (`@max-xs/rows`) it drops onto row 2
         at the body's start column. -->
    <span
      class="relative z-1 col-start-5 lead-mark lead-fit-control-sm justify-self-end @max-xs/rows:col-span-2 @max-xs/rows:col-start-4 @max-xs/rows:row-start-2 @max-xs/rows:justify-self-start"
    >
      <span
        data-slot="controls"
        class="flex items-center gap-space-2 ghost-rest-fill hit-gap-x-space-2 not-empty:ms-space-3 @max-xs/rows:ms-0 coarse:gap-space-4 coarse:hit-gap-x-space-4"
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
            bind:checked={() => enabled === true, (next) => ontoggle?.(next)}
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
  </div>
  {#if below || note}
    <div
      class="col-span-2 col-start-4 flex min-w-0 flex-col gap-space-2 pb-space-2 empty:hidden max-phone:col-span-4 max-phone:col-start-2"
    >
      {#if note}
        <p
          data-slot="note"
          class="flex items-start gap-space-2 mark-line wrap-anywhere text-tx-2 type-meta tone-fail:text-danger"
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
