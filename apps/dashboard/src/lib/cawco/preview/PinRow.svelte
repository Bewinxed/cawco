<script lang="ts" module>
  /** What came back on a comment, as its row's line 3 says it. */
  export type PinBack =
    | { kind: "held" }
    /** `again`: it can be tried again; one held on its project goes by itself. */
    | { again: boolean; kind: "notSent"; why: string }
    | { kind: "said"; by: "agent" | "you"; text: string; unread: boolean }
    | null;
</script>

<script lang="ts">
  /**
   * One comment's row in the Comments rail (CommentRail, The Row Dress
   * Rule): what needs the person in its lead cell, the place and its age,
   * the comment's words, what it carries, and what came back; Try again
   * under a comment not sent, and Resolve over its end on hover or focus.
   * Drawn from what it is given, so its skeleton is captured from it
   * (/dev/bones, `files-comment-rows`).
   */
  import type { Pin } from "@cawco/core/comments/model";
  import { commentWords as said } from "@cawco/core/words/comments";
  import { notSent } from "@cawco/core/words/held-sends";
  import { MediaQuery } from "svelte/reactivity";
  import type { TransitionConfig } from "svelte/transition";
  import { Button } from "#lib/components/ui/button/index.js";
  import PendingContent from "#lib/components/ui/button/pending-content.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconAgent,
    IconDocument,
    IconRefresh,
    IconSuccess,
    IconUser,
  } from "#lib/icons.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { attachedTo, lastActivity, STRIP } from "./comment-rows";
  import PinDot from "./PinDot.svelte";
  import { aroundHit, segments, wordsOf } from "./pin-marks";

  let {
    pin,
    title,
    back,
    need,
    marked = [],
    chosen = false,
    focused = false,
    retrying = false,
    aged = true,
    leave = () => ({ duration: 0 }),
    onopen,
    onhover,
    onretry,
    onresolve,
  }: {
    pin: Pin;
    /** What the spot is called: its name, or why the page no longer draws it there. */
    title: string;
    back: PinBack;
    /** What leads the row: the agent at work, an answer unread, held to send. */
    need: "live" | "unread" | "held" | null;
    /** The search's words, marked where they stand (pin-marks.ts). */
    marked?: readonly string[];
    /** Its thread is open: the row is pressed. */
    chosen?: boolean;
    /** J and K stand on it. */
    focused?: boolean;
    /** Its Try again is on its way. */
    retrying?: boolean;
    /** Its last word's age stands at its end; none for a draft, whose words have none. */
    aged?: boolean;
    /** How the row leaves the list. */
    leave?: (node: HTMLElement) => TransitionConfig;
    onopen: (id: string, via: "key" | "pointer") => void;
    onhover: (id: string | null) => void;
    onretry: (id: string) => void;
    /** Resolves or reopens it; none on one the hub has never had. */
    onresolve?: (id: string, resolved: boolean) => void;
  } = $props();

  /** No Resolve on a row under a finger. */
  const coarse = new MediaQuery("(pointer: coarse)");
  const attached = $derived(attachedTo(pin));
  const gone = $derived(!!pin.movedAt);
  const firstWords = $derived(
    pin.thread[0]?.text.trim() || attached.map((one) => one.name).join(", ")
  );
</script>

<li
  class="group/row folds-away relative row-slot grid grid-cols-1"
  data-bones-row
  data-row-lit={chosen || undefined}
  data-row-noted={back?.kind === "notSent" || undefined}
  out:leave
>
  <div data-slot="rin" class="min-w-0">
    <!-- The row is the comment and the press that opens its thread; Resolve
       stands over its end. Its headline (what the spot is called) leads
       at the body's size and weight 500, the comment's words under it in
       the row ink, the last word and age in meta: each part keeps its
       dress (The Row Dress Rule), its thread open too, where the row
       stands on the hover's ground with a hairline line inside its edge, so no level merges into a
       wash and the pin keeps its own ground. The hover is the item's
       (design.css `row-slot`), so it stays while the pointer is on Resolve. -->
    <button
      data-slot="pin-row"
      aria-current={chosen || undefined}
      data-focused={focused || undefined}
      data-moved={gone || undefined}
      class="row-fill row-corners press-tint row-inset flex min-h-control-lg items-start gap-items border-none py-items text-start focus-fill aria-current:not-focus-visible:outline-1 aria-current:not-focus-visible:-outline-offset-1 aria-current:not-focus-visible:outline-ui-2 aria-current:not-focus-visible:outline-solid"
      data-pin-row={pin.number}
      onblur={() => onhover(null)}
      onclick={(event) =>
        onopen(pin.id, event.detail === 0 ? "key" : "pointer")}
      onfocus={() => onhover(pin.id)}
      onpointerenter={() => onhover(pin.id)}
      onpointerleave={() => onhover(null)}
      type="button"
    >
      <!-- What needs him leads the row, nothing else (the owner's pick on
         pin 52: the pin's number gave a quarter of the row to what a
         press on the row shows better, its pin lit on the page): the
         needs-you dot while an answer or a change waits on him, the live
         dot while the agent works, the held ring while it waits to go.
         The cell stands on every row, one dot wide, so every title starts
         at one x. -->
      <span
        class="flex h-lh w-1.5 flex-none items-center type-body"
        data-slot="need"
      >
        {#if need}<PinDot dot={need} inline />{/if}
        {#if need === "live"}<span class="sr-only">{said.working}</span>{/if}
      </span>
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="flex min-w-0 items-baseline gap-items" data-line="place">
          <span
            data-slot="title"
            class={[
              "min-w-0 truncate font-medium type-body",
              gone ? "text-tx-2" : "text-tx",
            ]}
            >{#each segments(title, marked) as part, at (at)}{#if part.hit}<mark
                  class="rounded-xs bg-highlight text-inherit">{part.text}</mark
                >{:else}{part.text}{/if}{/each}</span
          >
          {#if aged}
            <span
              data-slot="age"
              class={[
                "ms-auto flex-none transition-opacity duration-(--duration-fast) ease-out type-meta num not-coarse:group-focus-within/row:opacity-0 not-coarse:group-hover/row:opacity-0",
                "text-tx-2",
              ]}>{formatAgeShort(Date.parse(lastActivity(pin)))}</span
            >
          {/if}
        </span>
        {#if firstWords}
          <span
            data-line="words"
            dir="auto"
            class={[
              "mt-inside line-clamp-2 text-pretty wrap-anywhere type-body",
              "text-tx",
            ]}
            >{#each segments(wordsOf(pin, firstWords, marked), marked) as part, at (at)}{#if part.hit}<mark
                  class="rounded-xs bg-highlight text-inherit">{part.text}</mark
                >{:else}{part.text}{/if}{/each}</span
          >
        {/if}
        {#if attached.length > 0}
          <!-- mark-line: a strip of thumbs and one count, no words beside a mark -->
          <span
            class="mt-inside flex items-center gap-inside"
            data-attach-strip
          >
            {#each attached.slice(0, STRIP) as one (one.ref)}
              {#if one.kind === "image"}
                <img
                  alt={one.name}
                  class={wellVariants({
                    flush: true,
                    class: "size-icon-20 flex-none rounded-xs object-cover",
                  })}
                  data-thumb
                  src={one.ref}
                />
              {:else}
                <span
                  class={wellVariants({
                    flush: true,
                    class:
                      "grid size-icon-20 flex-none place-items-center rounded-xs text-tx-2",
                  })}
                  data-thumb
                  title={one.name}
                  ><IconDocument aria-hidden="true" class="size-icon-16" /><span
                    class="sr-only">{one.name}</span
                  ></span
                >
              {/if}
            {/each}
            {#if attached.length > STRIP}
              <span class={["type-meta num", "text-tx-2"]} data-slot="more"
                >+{attached.length - STRIP}</span
              >
            {/if}
          </span>
        {/if}
        {#if back?.kind === "notSent"}
          <span
            class={[
              "mt-inside line-clamp-2 text-pretty wrap-anywhere type-meta",
              "text-danger",
            ]}
            data-line="back"
            data-not-sent="">{notSent(back.why)}</span
          >
        {:else if back?.kind === "held"}
          <span
            class={["mt-inside type-meta", "text-tx-2"]}
            data-line="back"
            data-held="">{said.unsent}</span
          >
        {:else if back?.kind === "said"}
          {const Speaker = $derived(back.by === "agent" ? IconAgent : IconUser)}
          <span
            class={[
              "mt-inside flex min-w-0 items-center gap-inside mark-line type-meta",
              back.unread ? "text-tx" : "text-tx-2",
            ]}
            data-line="back"
            data-unread={back.unread || undefined}
            ><span class="sr-only"
              >{back.by === "agent" ? `${said.agent}: ` : "You: "}</span
            ><span
              aria-hidden="true"
              class={[
                "grid size-icon-16 flex-none place-items-center",
                back.by === "you" && "text-accent",
              ]}
              data-box
              data-speaker={back.by}><Speaker class="size-icon-16" /></span
            ><span
              class="min-w-0 flex-auto overflow-clip text-ellipsis whitespace-nowrap"
              dir="auto"
              >{#if back.unread}<span
                  class="me-items font-medium text-needs"
                  data-slot="new-answer">{said.newAnswer}</span
                >{/if}{#each segments(marked.length > 0 ? aroundHit(back.text, marked) : back.text, marked) as part, at (at)}{#if part.hit}<mark
                    class="rounded-xs bg-highlight text-inherit"
                    >{part.text}</mark
                  >{:else}{part.text}{/if}{/each}</span
            ></span
          >
        {/if}
      </span>
    </button>
    {#if back?.kind === "notSent" && back.again}
      <!-- Try again, one press, on a desk and under a finger alike. -->
      <div class="flex justify-end px-inset pb-inside">
        <Button
          aria-label={said.retryComment(pin.number)}
          data-slot="pin-retry"
          onclick={() => onretry(pin.id)}
          pending={retrying}
          size="sm"
          variant="neutral"
        >
          <PendingContent icon={IconRefresh} pending={retrying} />
          <span>{said.tryAgain}</span>
        </Button>
      </div>
    {/if}
    {#if onresolve && !coarse.current}
      <span
        class="absolute end-inside top-inside opacity-0 transition-opacity duration-(--duration-fast) ease-out group-focus-within/row:opacity-100 group-hover/row:opacity-100"
      >
        <Button
          aria-label={pin.resolvedAt ? said.reopen : said.resolve}
          icon={IconSuccess}
          onclick={() => onresolve(pin.id, !pin.resolvedAt)}
          size="icon-sm"
          title={pin.resolvedAt ? said.reopen : said.resolve}
          variant="ghost"
        />
      </span>
    {/if}
  </div>
</li>
