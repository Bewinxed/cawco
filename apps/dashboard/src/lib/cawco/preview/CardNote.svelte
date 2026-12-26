<script lang="ts">
  /**
   * A decision card's note, or the person's own answer on its Other line,
   * written in the composer a comment is, over the place its page keeps it
   * (card-writing.svelte.ts). Every change is on the card at once: its words, and
   * each picture and file as the hub has it, written to the artifact's doc
   * on the dashboard's own link, so there is nothing to send. The check,
   * Enter, Escape and a press anywhere else put the composer away; one with
   * a file still on its way stays until the file is there, and with one
   * that failed until that is tried again or removed. The draft is kept until then, so a reload or a page
   * that goes while they write brings every word and file back with the
   * field.
   *
   * It stands inside the frame's own box and is cut there, wherever the
   * page says the field is, so no page can lay it over the dashboard. Under
   * a finger it stands there too, in the card the words are of, where they
   * stay once written: the page keeps it over the keyboard (`rides`,
   * page-cover.svelte.ts).
   */
  import {
    CARD_WRITE_ROOM,
    CARD_WRITING,
    type CardBox,
    type CardWriting,
  } from "@cawco/core/card-writing";
  import type { ChoiceEntry } from "@cawco/core/choices";
  import type { Said } from "@cawco/core/comments/model";
  import type { FrameSays } from "@cawco/core/page-wire";
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { commentEntry, commentParts } from "@cawco/core/words-with-files";
  import { untrack } from "svelte";
  import { PANE_LEVEL } from "#lib/components/ui/ladder-root/pane-level.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { pressOutside } from "../press-outside";
  import type { Reader } from "../reader-skills.svelte";
  import type { ArtifactDoc } from "./artifact-doc";
  import CommentComposer from "./CommentComposer.svelte";
  import { type HeldDraft, holdBox } from "./comment-drafts.svelte";
  import { commentAttachments, saidDraft } from "./comment-rows";
  import type { Room } from "./pin-place.svelte";

  let {
    artifactId,
    writing,
    box,
    entry,
    doc,
    to,
    post,
    onover,
    rides = false,
    room,
  }: {
    artifactId: string;
    writing: CardWriting;
    /** Where its field stands in the frame; null while the page doesn't draw it. */
    box: CardBox | null;
    /** What the card keeps now. */
    entry: ChoiceEntry | undefined;
    /** The artifact's doc, on the dashboard's link. */
    doc: Pick<ArtifactDoc, "answerInWords" | "choose">;
    /** Who the page's answers go to. */
    to: Reader | null;
    /** To the page. */
    post: (message: FrameSays) => void;
    /** It goes. */
    onover: () => void;
    /** Its page is told what a keyboard covers and scrolls its card clear, so the field takes the focus with no pan of Safari's (platform/keyboard.svelte.ts). */
    rides?: boolean;
    /** The well's room, px. */
    room: Room;
  } = $props();

  /** What the field holds as the card keeps it: the words, then a line a file. */
  const kept = $derived(
    (writing.field === "words") === (entry?.ownWords === true)
      ? (entry?.note ?? "")
      : ""
  );
  /** What was last put on the card from here. */
  let put = untrack(() => kept);
  let refused = $state("");
  /** They are done, and a file is still on its way: it goes once the file is there. */
  let leaving = $state(false);
  let gone = false;

  let held = $state.raw<HeldDraft | null>(null);
  /** Its draft's box, one value however often the card is read again. */
  const slot = $derived(
    `card:${artifactId}:${writing.choice}:${writing.field}`
  );
  $effect.pre(() => {
    const named = slot;
    const mine = untrack(() => holdBox(named));
    const { draft } = mine;
    untrack(() => {
      // The card holds every change at once, so a draft left behind is only worth more for a file the hub never had.
      if (!draft.unready) {
        const { attachments, words: text } = commentParts(kept);
        draft.fill(saidDraft({ attachments, text }));
      }
    });
    held = mine;
    return () => mine.release();
  });

  /** `said` on the card, unless it is there. */
  function keep(said: Said): void {
    const now = commentEntry(said.text, said.attachments);
    if (now === put) {
      return;
    }
    const { choice, field } = writing;
    const why =
      field === "words" && now !== ""
        ? doc.answerInWords(choice, now)
        : doc.choose(choice, { note: now });
    refused = why ?? "";
    if (why === null) {
      put = now;
    }
  }

  function changed({ draft, keeping }: HeldDraft): void {
    if (gone) {
      return;
    }
    keeping.changed();
    keep({ text: draft.text, attachments: commentAttachments(draft.files) });
    if (draft.hasContent) {
      post({ type: CARD_WRITING });
    }
  }

  /** Everything written is on the card: the draft and the composer go. */
  function over({ draft, keeping }: HeldDraft): void {
    gone = true;
    draft.settle();
    keeping.end();
    onover();
  }

  /** They are done with it. */
  export function leave(): void {
    if (!held || gone) {
      return;
    }
    const { draft } = held;
    changed(held);
    if (refused) {
      return;
    }
    if (draft.unready) {
      leaving = draft.uploading;
      return;
    }
    over(held);
  }
  $effect(() => {
    if (leaving && held && !held.draft.uploading) {
      untrack(() => {
        leaving = false;
        leave();
      });
    }
  });

  let float = $state<HTMLElement>();
  // A press in the dashboard outside it, but for one in a menu or a dialog of its own; the page's presses its holder hears (`leave`).
  $effect(() => {
    if (float) {
      return pressOutside(float, (event) => {
        if (!(
          event.target instanceof Element &&
          event.target.closest(
            "[aria-modal='true'], dialog[open], [role='menu']"
          )
        )) {
          leave();
        }
      });
    }
  });
</script>

{#snippet composer(box: HeldDraft)}
  <!-- svelte-ignore a11y_no_static_element_interactions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
  <!-- biome-ignore lint/a11y/noStaticElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
  <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
  <div
    class="contents"
    onkeydown={(event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        leave();
      }
    }}
  >
    <CommentComposer
      action={words.keepNote}
      draft={box.draft}
      focus
      sends="done"
      onchange={() => changed(box)}
      onsubmit={(said) => {
        gone = true;
        keep(said);
        if (refused) {
          gone = false;
          if (box.draft.unsent) {
            box.draft.fill(box.draft.unsent);
            box.draft.settle();
          }
          return;
        }
        over(box);
      }}
      optional
      placeholder={writing.field === "words"
        ? words.ownWordsHint
        : words.cardNoteHint}
      sendError={refused}
      {to}
    />
  </div>
{/snippet}

{#if held}
  <div class="pointer-events-none absolute inset-0 overflow-clip fold-flat">
    <!-- On its card's own ground (the pane's, as a page's card stands), whatever it is drawn over here: a step up from the panel's it was lighter than the options beside it. -->
    <div
      class={[
        "pointer-events-auto absolute top-0 left-0 w-composer-w translate-raw-(--note-at) opacity-0 data-placed:opacity-100",
        PANE_LEVEL,
      ]}
      data-keyboard-rides={rides || undefined}
      data-placed={box ? "" : undefined}
      data-slot="card-note"
      bind:this={float}
      style:--note-at={box ? `${box.x}px ${box.y}px` : "0 0"}
      style:--composer-w={box ? `${Math.min(box.w, room.w)}px` : "100%"}
      {@attach frameSize(
        (node: HTMLElement) => node.offsetHeight,
        (height) => post({ type: CARD_WRITE_ROOM, height })
      )}
    >
      {@render composer(held)}
    </div>
  </div>
{/if}
