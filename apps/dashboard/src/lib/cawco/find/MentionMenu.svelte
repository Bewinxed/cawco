<script lang="ts">
  /**
   * The @ menu (the composer's surface brief, Composer, "Slash and @ menu"):
   * drawn as the composer's `/` menu is (Composer's `data-slot="menu"`):
   * straight on the pill in the composer's stack's card (`stand`,
   * ComposerStack `straight`), at its width, the card rising out of the
   * pill with it and folding back into it; its rows inset as a menu's
   * (`p-rows`).
   * Flat rows in one group, up to eight (six on a phone), all in view: the finder's rows
   * whole (FindRow), which lead with the title and draw state as a mark.
   * On a phone a finger swipes it down into the pill (`swipe`), the words
   * typed after the "@" staying as they are.
   * It is placed by the stack's card, which its box is stood in.
   *
   * States: candidates; a skeleton row once a wait outlasts the grace; "No
   * sessions for …" on its one row; "Can't reach the hub" on its one row.
   * The "@" and what follows stay plain text whatever it says.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import type { StraightStand } from "../transcript/composer-stack.svelte";
  import FindRow from "./FindRow.svelte";
  import FindRowsBones from "./FindRowsBones.svelte";
  import type { FindResult } from "./find-client";
  import { rowOf } from "./find-rows";
  import { GRACE_MS } from "./finder-state.svelte";
  import type { Handled, MentionState } from "./mention.svelte";

  let {
    stand,
    mention,
    id,
    phone = false,
    onpick,
    ondismiss,
  }: {
    /** How it stands on the composer's stack: a finger swipes it down there. */
    stand: StraightStand;
    mention: MentionState;
    /** The listbox's id; each row's is `${id}-${key}`. */
    id: string;
    phone?: boolean;
    onpick: (result: Handled) => void;
    ondismiss: () => void;
  } = $props();

  const keyOf = (r: FindResult) => `${r.kind}:${r.id}`;
  const activeKey = $derived(mention.active ? keyOf(mention.active) : null);

  let late = $state(false);
  const waiting = $derived(mention.answer.state === "asking");
  $effect(() => {
    if (!waiting) {
      late = false;
      return;
    }
    const t = setTimeout(() => {
      late = true;
    }, GRACE_MS);
    return () => clearTimeout(t);
  });

  /** The row the mouse lit, which is under it already. */
  let hovered: string | null = null;
  /** The keys walked the list, so what is typed next is shown from its top. */
  let walked = false;
  // Where the list scrolls (a composer in a card, with too little room
  // beside it for every row), the row the keys light stays in view.
  $effect(() => {
    const walks = mention.chosen !== null && mention.chosen !== hovered;
    if (!(activeKey && (walks || walked))) {
      return;
    }
    walked = walks;
    const row = document.getElementById(`${id}-${activeKey}`);
    if (row) {
      bringIntoView(row);
    }
  });

  /** Its card's swipe, and the clock its rows and the card's edge move on, its own for the menu's whole life. */
  const { clock, swipe } = stand;
</script>

<!-- It comes up with the stack's card and folds back into the pill with
     it: MentionField's block stands it there and takes it away. -->
<!-- Focus never leaves the field: the menu swallows the mousedown that would
     blur it, so a picked row lands its chip where the words were typed. -->
<!-- biome-ignore lint/a11y/noStaticElementInteractions: the mousedown handler only keeps the focus in the field; the rows are its controls -->
<div
  data-slot="menu"
  class="group/menu p-0"
  data-phone={phone || undefined}
  data-side="top"
  data-state="open"
  onmousedown={(event) => event.preventDefault()}
  role="presentation"
>
  <div
    {id}
    class="@container/find-row find-rows isolate p-rows not-has-[>:not([inert])]:p-0"
    aria-label="Name a session or machine"
    role="listbox"
    {@attach phone ? swipe(ondismiss) : undefined}
    {...reflow({ clock })}
  >
    {#if mention.answer.state === "unreached"}
      <p
        class="m-0 px-inset py-items type-label font-normal text-tx-2"
        data-flip
      >
        Can't reach the hub. Nothing can be named until it's back.
        <TryAgain
          reads
          pad="none"
          size="xs"
          variant="link"
          onclick={() => mention.retry()}
          label="Retry"
        />
      </p>
    {:else if mention.answer.state === "refused"}
      <p
        class="m-0 px-inset py-items type-label font-normal text-tx-2"
        data-flip
      >
        {mention.answer.detail}
      </p>
    {:else if mention.candidates.length > 0 || late}
      <!-- Past the grace with nothing to show, one row's bones, which hand
           their place to the rows the hub answers. -->
      <FindRowsBones
        loading={mention.candidates.length === 0}
        {phone}
        place="find:mention"
        typical={1}
      >
        {#each mention.candidates as result (keyOf(result))}
          {const key = $derived(keyOf(result))}
          <FindRow
            id={`${id}-${key}`}
            active={activeKey === key}
            now={mention.now}
            onhover={() => {
              hovered = key;
              mention.chosen = key;
            }}
            onpick={() => onpick(result)}
            {phone}
            row={rowOf(result, mention.now)}
          />
        {/each}
      </FindRowsBones>
    {:else if mention.answer.state === "ok"}
      <p
        class="m-0 px-inset py-items type-label font-normal text-tx-2"
        data-flip
      >
        No sessions for “{mention.answer.for}”
      </p>
    {/if}
  </div>
</div>
