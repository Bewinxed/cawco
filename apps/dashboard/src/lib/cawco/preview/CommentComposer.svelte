<!--
  A comment's composer and a thread's reply: the dashboard's chat composer
  (transcript/Composer.svelte), unchanged, mounted where the words go
  (commenting addendum §2, §3). At the element it leads with what the
  comment is about, the kit's setting chip (`chain`'s chosen one, its menu
  the element's chain out to the whole page, ↑ in an empty field a step
  outward); the reply has none, its thread's head naming its target. Its
  send glyph is the action, labelled "Comment" or "Reply" (`action`), on
  as soon as the draft holds words or an attachment (`hasContent`), so a
  picture alone sends. Attach is the `sm` ghost paperclip; paste and drop
  attach as in chat, every attachment uploaded by reference as it is
  attached. `/` names the skills of the session that gets the comment
  (`to`), and `@` what a message names; both menus stand in the composer's
  float (MenuFloat).

  Where the words may be held (`onhold`), Hold stands before the send glyph,
  in words, and ⌥↩ (Alt+Enter) holds as ↩ sends: the comment waits, hollow
  and marked Unsent, until the rail's Send all sends everything held at once
  (the owner, 2026-11-05; GitHub's Add single comment beside Start a review).

  Its pill stands in its host's flow (`flush`), as tall as it lays out,
  the card's width (`--composer-w`). Its caret is its focus (The Caret
  Rule): no ring is drawn round it, so the page's target keeps its line.
-->
<script lang="ts">
  import type { Said } from "@cawco/core/comments/model";
  import { commentWords } from "@cawco/core/words/comments";
  import { previewWords } from "@cawco/core/words/preview";
  import { type ComponentProps, type Snippet, untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconChevronDown, IconLayers } from "#lib/icons.js";
  import {
    type Reader,
    readerSkills,
    refreshReaderSkills,
  } from "../reader-skills.svelte";
  import Composer from "../transcript/Composer.svelte";
  import type { ComposerDraft } from "../transcript/composer-draft.svelte";
  import { commentAttachments } from "./comment-rows";

  let {
    draft,
    action,
    placeholder,
    chain = [],
    chosen = 0,
    onchoose,
    sending = false,
    sendError = "",
    sendAgain = false,
    focus = false,
    optional = false,
    sends = "own",
    onsubmit,
    onhold,
    beside,
    boxed = true,
    head,
    onchange,
    waits = false,
    to,
  }: {
    /** Who reads the comment: whose skills `/` offers, and never offered by `@` itself. None while no session holds the page. */
    to: Reader | null;
    draft: ComposerDraft;
    /** What the send glyph does here, as its label and tooltip. */
    action: string;
    /** The field's hint: its full words and the part that fits any field. */
    placeholder: { full: string; short: string };
    /** What the comment may stand on, innermost first, out to the whole page; none for a reply. */
    chain?: string[];
    /** Which of `chain` it stands on. */
    chosen?: number;
    onchoose?: (index: number) => void;
    /** The words are on their way to the page and the hub: the glyph is the spinner. */
    sending?: boolean;
    /** Why the last Comment or Reply didn't go, over the pill. */
    sendError?: string;
    /** It never reached the hub, and its words are back in the field: the error's line offers Send again. */
    sendAgain?: boolean;
    /** Its field takes the focus as it opens, as after the press or key that opened it. */
    focus?: boolean;
    /** What it sends stands outside the field: nothing has to be written (Composer `optional`). */
    optional?: boolean;
    /** What stands at the field's end (Composer `sends`). */
    sends?: ComponentProps<typeof Composer>["sends"];
    /** What was said: the words and what they carry, each file by the hub's reference. */
    onsubmit: (said: Said) => void;
    /** The words held to send with the others, not sent at once: Hold, or ⌥↩. */
    onhold?: (said: Said) => void;
    /** What else its host does here, before the send glyph, where nothing is held (a decided page's Make tasks). */
    beside?: Snippet;
    /** Its pill draws its own surface (Composer `boxed`). */
    boxed?: boolean;
    /** A row of its host's own in the pill, over the field, where it says what the words are for and has no `chain` (a question's Other, its option's own row). */
    head?: Snippet;
    /** The draft's words or chips moved: the pane keeps them. */
    onchange?: () => void;
    /** The comments' link to the hub is down: what is sent waits on the device, and the hint says so. */
    waits?: boolean;
  } = $props();

  // The field is asked for once, as the composer opens.
  $effect(() => {
    if (focus) {
      untrack(() => {
        draft.focusWanted = true;
      });
    }
  });

  // What the person writes is the pane's to keep across a reload.
  $effect(() => {
    JSON.stringify(draft.keep);
    untrack(() => onchange?.());
  });

  /** What the send just taken from the draft said (ComposerDraft `take`). */
  const saidIn = (text: string): Said => ({
    text,
    attachments: commentAttachments(draft.unsent?.files ?? []),
  });

  /** Whether the draft can go now: words or a file, every file uploaded (the send glyph's own rule). */
  const ready = $derived(draft.hasContent && !draft.unready && !sending);

  /** ↑ in an empty field walks the target out a step (comment design §3). */
  function outward(event: KeyboardEvent) {
    if (
      event.key === "ArrowUp" &&
      !(event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) &&
      onchoose &&
      chain.length > 0 &&
      !draft.text.trim() &&
      chosen < chain.length - 1
    ) {
      event.preventDefault();
      event.stopPropagation();
      onchoose(chosen + 1);
    }
  }
</script>

<!-- Hold is the composer's second way to send (Composer `also`): Enter's
     own send, so the words leave the draft as a Reply's do, and what stops
     one says why. ⌥↩ is the composer's too. -->
{#snippet hold(send: () => void)}
  <Button
    aria-keyshortcuts="Alt+Enter"
    data-slot="hold"
    disabled={!ready}
    onclick={send}
    size="sm"
    title={commentWords.holdTitle}
    variant="ghost">{commentWords.hold}</Button
  >
{/snippet}

{#snippet lead()}
  {#if chain.length === 1}
    <!-- One target and nowhere to walk it out to (the whole page): its chip
         says what the comment is about, with no menu of one item. -->
    <span
      class={[chipVariants({ variant: "setting" }), "max-w-full"]}
      data-slot="target-chip"
      ><IconLayers /><span
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        data-slot="chip-label">{chain[0]}</span
      ></span
    >
  {:else}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <button
            {...props}
            aria-label={previewWords.aboutElement(chain[chosen])}
            class={[chipVariants({ variant: "setting" }), "max-w-full"]}
            data-slot="target-chip"
            type="button"
            ><IconLayers /><span
              class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
              data-slot="chip-label">{chain[chosen]}</span
            ><IconChevronDown data-slot="chevron" /></button
          >
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start" side="bottom">
        <DropdownMenu.RadioGroup
          onValueChange={(next) => onchoose?.(Number(next))}
          value={String(chosen)}
        >
          {#each chain as one, at (at)}
            <DropdownMenu.RadioItem value={String(at)}>
              <span
                class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
                >{one}</span
              >
            </DropdownMenu.RadioItem>
          {/each}
        </DropdownMenu.RadioGroup>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/if}
{/snippet}

<div
  class="relative w-full"
  data-slot="comment-composer"
  data-action={action}
  onkeydowncapture={outward}
>
  <Composer
    {action}
    attach
    commands={readerSkills(to)}
    also={onhold ? hold : beside}
    onalso={(text) => onhold?.(saidIn(text))}
    {boxed}
    {draft}
    flush
    lead={chain.length > 0 ? lead : head}
    mentionsFrom={to && "session" in to ? to.session : ""}
    onmenu={() => refreshReaderSkills(to)}
    onstop={() => undefined}
    {optional}
    {sends}
    onsubmit={(text) => onsubmit(saidIn(text))}
    paneVisible={false}
    {placeholder}
    {sendAgain}
    {sendError}
    {sending}
    {waits}
  />
</div>
