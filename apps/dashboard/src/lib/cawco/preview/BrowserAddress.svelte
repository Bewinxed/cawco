<script lang="ts">
  /**
   * Where a live browser is, and who drives it: in the artifact panel's
   * head after its title on a desk (PreviewPane's `address` item), and on a
   * phone floating at the stream's foot (BrowserView), as a browser keeps
   * its address in its toolbar on a desk and over the page's foot on a
   * phone. No band claims a row over the stream.
   *
   * It shows the place (address.ts `placeOf`), one run of words cut from
   * its start behind a "…": the registrable domain at its end is the last to
   * go, and a place with some of it missing never reads as another's; an
   * https scheme goes unsaid. Who drives is its glyph, the words in its name and tooltip (a
   * list's state rule): the agent's ghost while it drives, the pointer
   * once the person holds the browser, its words then saying what holding
   * it means (nothing done here reaches the agent). No chip: a "Private"
   * mark louder than the address said nothing of what was private; no
   * padlock: it read as a secure connection.
   *
   * Held, it is a browser's own address (the owner, 2026-12-27: "back and
   * an address bar"): Back leads its glass, and the place is a field, which
   * shows the whole address, all of it selected, while it has the caret.
   * Enter opens what was typed; Escape, or leaving it, puts the page's own
   * back. The field stands in the place's own box, so nothing beside it
   * moves as it opens. Why what was typed opened nothing stands beside the
   * field on a phone on its side, over the head's other controls until it is
   * changed or left: the keyboard leaves no room under the head there.
   * Elsewhere the view says it over the page (BrowserView).
   *
   * It stands only while the browser is live; the stream's own face says
   * every other state. `as="menu"` is the same as More's first line, where
   * a desk's head lacks the room; the origin wraps there.
   */
  import type { TakeoverPage } from "@cawco/core/browser";
  import { browserWords } from "@cawco/core/words/browser";
  import { MediaQuery } from "svelte/reactivity";
  import { Alert, AlertTitle } from "#lib/components/ui/alert/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { PHONE_HELD_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconAgentLinear,
    IconChevronLeft,
    IconInteractLinear,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { placeOf } from "./address";

  let {
    origin,
    mine,
    page = null,
    connecting = false,
    narrow = false,
    misread = null,
    as = "bar",
    onback,
    ongo,
    onleave,
  }: {
    /** The page in front's origin; null while it shows none. */
    origin: string | null;
    /** The stream is not drawn yet: with no origin, what the page is is not known, so the address says it connects rather than that no page is open. */
    connecting?: boolean;
    /** The person holds the browser. */
    mine: boolean;
    /** The field at its least width, where the head has no room for the whole of it. */
    narrow?: boolean;
    /** In a head: why the address typed last opened nothing, until the field is left (BrowserView `misread`). */
    misread?: string | null;
    /** The held page's whole address, and whether it has one to go back to; null until its machine says. */
    page?: TakeoverPage | null;
    /** In the head (or over the stream's foot), or as More's line. */
    as?: "bar" | "menu";
    /** Back, pressed. */
    onback?: () => void;
    /** An address typed and entered; false when it opens nothing, and the field keeps it. */
    ongo?: (typed: string) => boolean;
    /** The field left, or what it held changed: what was said of it goes. */
    onleave?: () => void;
  } = $props();

  /** Who drives, in words: the glyph's tooltip and the address's name. While the person holds it, what that means for the agent too. */
  const control = $derived(
    mine
      ? `${browserWords.youHaveControl}. ${browserWords.privateLine}`
      : browserWords.agentDriving
  );
  /** The page's address: held, as its machine says it; watched, its origin. */
  const address = $derived((mine && page ? page.url : null) ?? origin);
  const place = $derived(address ? placeOf(address) : null);
  /** What stands for the origin when there is none: no page is open, once that is known. */
  const none = $derived(
    connecting ? browserWords.connecting : browserWords.noPage
  );
  const name = $derived(`${origin ?? none}, ${control}`);

  let field = $state<HTMLInputElement>();
  /** What the person is typing; null while the field shows the page's own address. */
  let typed = $state<string | null>(null);
  /** What was entered last opened nothing, until it is changed or left. */
  let refused = $state(false);

  const phoneHeld = new MediaQuery(PHONE_HELD_QUERY);
  /** From the bar's end to the head's inset, px: the room its other controls stand in. */
  let after = $state(0);

  /** {@link after}, measured on the bar's box. */
  function roomAfter(bar: HTMLElement): number {
    const head = bar.closest('[data-slot="side-head"]');
    if (!head) {
      return 0;
    }
    const inset =
      Number.parseFloat(getComputedStyle(head).paddingInlineEnd) || 0;
    return (
      head.getBoundingClientRect().right -
      inset -
      bar.getBoundingClientRect().right
    );
  }

  function enter(event: SubmitEvent) {
    event.preventDefault();
    refused = !ongo?.(typed ?? "");
    if (!refused) {
      field?.blur();
    }
  }
</script>

{#snippet glyph()}
  {#if mine}
    <IconInteractLinear data-slot="browser-driver" />
  {:else}
    <IconAgentLinear data-slot="browser-driver" />
  {/if}
{/snippet}

{#snippet held()}
  <span class="sr-only" data-slot="browser-control">{control}</span>
{/snippet}

<!-- The place on one line, cut from its start (rtl) behind a "…" and read
     from the left: the scheme and what leads the domain go first. Kept in
     order by marks, never a `bdi`: WebKit draws the words over the "…" of
     a cut `bdi`. -->
{#snippet placed()}
  {#if place}
    <span class="min-w-0 truncate text-left dir-rtl"
      >&lrm;<span class="text-tx-2">{place.scheme}{place.lead}</span
      >{place.domain}&lrm;</span
    >
  {:else}
    <span class="whitespace-nowrap">{none}</span>
  {/if}
{/snippet}

{#if as === "menu"}
  {#if mine}
    <DropdownMenu.Item disabled={!page?.back} onSelect={() => onback?.()}>
      <IconChevronLeft /><span>{browserWords.back}</span>
    </DropdownMenu.Item>
  {/if}
  <DropdownMenu.Label data-slot="browser-address">
    <span class="mark-line flex items-center gap-items" title={control}>
      {@render glyph()}
      <span class="min-w-0 wrap-anywhere" data-slot="browser-origin"
        >{#if place}{place.scheme}{place.lead}{place.domain}{:else}{none}{/if}</span
      >
      {@render held()}
    </span>
  </DropdownMenu.Label>
{:else if mine}
  <div
    class={["relative flex min-w-0 flex-1 *:flex-1", misread && "z-1"]}
    {@attach frameSize(roomAfter, (value) => {
      after = value;
    })}
  >
    <BarGlass form="group">
      <BarItem
        aria-disabled={!page?.back || undefined}
        data-slot="browser-back"
        icon={IconChevronLeft}
        label={browserWords.back}
        onclick={() => onback?.()}
      />
      <form
        class="group/address mark-line flex h-row-compact min-w-0 not-data-fills:max-w-80 flex-1 items-center gap-inside ps-inside pe-inset type-meta text-tx"
        data-fills={phoneHeld.current || undefined}
        data-mine
        data-slot="browser-address"
        onsubmit={enter}
        title={typed === null && address ? `${control}: ${address}` : undefined}
      >
        <span aria-hidden="true" class="mark-cell flex-none text-tx-2"
          >{@render glyph()}</span
        >
        <!-- The field's width is its own, never the address's, so nothing in
             the head moves as the page does. A phone's takes the room the
             head has left (SideSurface `grows`). -->
        <span
          class={[
            "grid flex-1 items-center *:col-start-1 *:row-start-1",
            narrow ? "w-28" : "w-40 @desk:w-72",
          ]}
        >
          <span
            aria-hidden="true"
            class="pointer-events-none flex min-w-0 group-focus-within/address:invisible"
            data-box
            data-slot="browser-origin">{@render placed()}</span
          >
          <input
            bind:this={field}
            aria-invalid={refused || undefined}
            aria-label={browserWords.address}
            autocapitalize="off"
            autocomplete="off"
            autocorrect="off"
            class="w-full min-w-0 border-0 bg-transparent p-0 text-inherit outline-none not-focus:text-transparent selection:bg-highlight"
            data-slot="browser-field"
            enterkeyhint="go"
            inputmode="url"
            onblur={() => {
              typed = null;
              refused = false;
              onleave?.();
            }}
            onfocus={(event) => {
              typed = address ?? "";
              const { currentTarget } = event;
              // After the press that gave it the caret has placed it.
              requestAnimationFrame(() => currentTarget.select());
            }}
            oninput={(event) => {
              typed = event.currentTarget.value;
              refused = false;
              onleave?.();
            }}
            onkeydown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                event.currentTarget.blur();
              }
            }}
            readonly={!page}
            spellcheck="false"
            type="text"
            value={typed ?? address ?? ""}
          />
        </span>
        {@render held()}
      </form>
    </BarGlass>
    {#if misread && phoneHeld.current}
      <div
        class="absolute start-full top-0 w-(--after) ps-items"
        data-slot="browser-misread"
        style:--after="{after}px"
      >
        <Alert variant="destructive">
          <AlertTitle class="type-meta"
            ><span class="text-pretty wrap-anywhere">{misread}</span
            ></AlertTitle
          >
        </Alert>
      </div>
    {/if}
  </div>
{:else}
  <BarGlass form="group">
    <div
      aria-label={name}
      class="mark-line flex h-row-compact min-w-0 max-w-80 items-center gap-inside ps-items pe-inset type-meta text-tx"
      data-slot="browser-address"
      role="status"
      title={origin ? `${control}: ${origin}` : control}
    >
      <span aria-hidden="true" class="mark-cell flex-none text-tx-2"
        >{@render glyph()}</span
      >
      <span
        aria-hidden="true"
        class="flex min-w-0"
        data-box
        data-slot="browser-origin">{@render placed()}</span
      >
      {@render held()}
    </div>
  </BarGlass>
{/if}
