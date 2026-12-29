<script lang="ts">
  /**
   * What one agent wrote to another (a delegate's brief, a message), as
   * markdown folded to its first lines, with More at the end of the last
   * where it says more than they hold, and Less to fold it again. Folded, only
   * its opening paragraphs are parsed: a transcript mounts these by the
   * dozen as it scrolls, and a brief can run to pages.
   */
  import { commentWords } from "@cawco/core/words/comments";
  import type { Attachment } from "svelte/attachments";
  import ToolProse from "#lib/components/features/tool-cards/ToolProse.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";

  let {
    source,
    lines,
    disclosed,
  }: {
    source: string;
    /** How many lines it folds to. */
    lines: 1 | 3;
    /** Open or folded, kept past the row (disclosure.svelte.ts). */
    disclosed: { get: () => boolean; set: (open: boolean) => void };
  } = $props();

  const PARAGRAPHS = /\n\s*\n/u;
  /** Three lines of the reading measure (72ch) and room to spare: past it, no word shows folded. */
  const FOLDED_CHARS = 400;

  const whole = $derived(source.trim());
  /** Its first line, or its first paragraphs, as many as the folded lines can show. */
  const opening = $derived.by(() => {
    if (lines === 1) {
      return whole.split("\n", 1)[0] ?? "";
    }
    const kept: string[] = [];
    let held = 0;
    for (const paragraph of whole.split(PARAGRAPHS)) {
      if (held >= FOLDED_CHARS) {
        break;
      }
      kept.push(paragraph);
      held += paragraph.length;
    }
    return kept.join("\n\n");
  });

  const open = $derived(disclosed.get());
  /**
   * Its opening runs past the lines it stands in, read as it is laid out:
   * inside the delivery, on the layout the frame has just done, and written
   * in the next frame. Read in the answer instead, among the other sites'
   * writes of that frame, it laid the page out again ahead of that frame's
   * own layout (a tab switch's frames, 2026-12-29).
   */
  let clipped = $state(false);
  const measured: Attachment<HTMLElement> = (node) => {
    let runsPast = false;
    const watch = frameObserver(
      () => {
        clipped = runsPast;
      },
      {
        read: () => {
          runsPast =
            lines === 1
              ? node.scrollWidth > node.clientWidth
              : node.scrollHeight > node.clientHeight + 1;
        },
      }
    );
    watch.observe(node);
    return () => watch.disconnect();
  };
  const more = $derived(open || clipped || opening.length < whole.length);
</script>

<div
  data-slot="folded-words"
  class={[
    "flex min-w-0 gap-items",
    lines === 1 && !open ? "items-baseline" : "items-end",
  ]}
>
  {#if open}
    <div class="min-w-0 flex-1 wrap-anywhere">
      <ToolProse quiet source={whole} />
    </div>
  {:else}
    <!-- A chip's rim stands a pixel past its line. One line runs on and
         fades at its end, in room for the whole of a chip; three are cut
         two pixels short, or the top of a chip on the fourth showed. -->
    <div
      class={[
        "min-w-0 flex-1",
        lines === 1
          ? "-my-inside overflow-hidden fold-flat py-inside whitespace-nowrap data-clipped:line-end-fade"
          : "-mx-inside -mt-inside line-clamp-3 px-inside pt-inside clip-path-(--folded-cut) wrap-anywhere",
      ]}
      data-clipped={clipped || undefined}
      style:--folded-cut="inset(0 0 calc(2 * var(--border-w)) 0)"
      {@attach measured}
    >
      <ToolProse quiet source={opening} />
    </div>
  {/if}
  {#if more}
    <Button
      aria-expanded={open}
      class="flex-none"
      hit="always"
      label={open ? commentWords.less : commentWords.more}
      onclick={() => disclosed.set(!open)}
      size="xs"
      variant="link"
    />
  {/if}
</div>
