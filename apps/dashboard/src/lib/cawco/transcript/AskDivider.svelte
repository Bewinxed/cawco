<script lang="ts">
  /**
   * The divider between a question card's two columns (theme.css
   * `ask-columns`), on a desk: the width what is read takes, each column
   * keeping its least (`--ask-read-min`, `--ask-answer-min`). A double click
   * puts the default back. What it sets is kept on this device for every
   * card (ask-size.svelte.ts). The card's height is its stack's (StackCard's
   * handle). A finger on it moves the divider, never the card (motion/drag).
   */
  import { askWords } from "@cawco/core/words/asks";
  import { Grip } from "#lib/components/ui/resizable/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { askSize as size } from "./ask-size.svelte";

  let {
    card,
    read,
  }: {
    /** The card the divider stands on. */
    card: HTMLElement | null;
    /** What is read: its column's width is what the divider sets. */
    read: HTMLElement | null;
  } = $props();

  /** The card's measures, read as it resizes: its columns' width and what is read's. */
  let across = $state(0);
  let readWidth = $state(0);
  let readMin = $state(0);
  let answerMin = $state(0);

  const px = (style: CSSStyleDeclaration, name: string): number =>
    Number.parseFloat(style.getPropertyValue(name)) || 0;

  // Read on the layout the frame has just done, inside the size observer's
  // delivery, as the card mounts and as it resizes (frameSize). Read in the
  // effect that mounted it, and in the next frame's callbacks, a question
  // arriving on the stack laid the page out ahead of the frame.
  $effect(() => {
    const node = card;
    if (!node) {
      return;
    }
    return frameSize(
      (box: HTMLElement) => {
        const style = getComputedStyle(box);
        return {
          across: box.clientWidth - Number.parseFloat(style.columnGap || "0"),
          readWidth: read?.offsetWidth ?? 0,
          readMin: px(style, "--ask-read-min"),
          answerMin: px(style, "--ask-answer-min"),
        };
      },
      (value) => {
        ({ across, readWidth, readMin, answerMin } = value);
      }
    )(node);
  });
</script>

<Grip
  axis="x"
  placed
  data-ask-divider
  data-own-drag
  label={askWords.resizeColumns}
  max={Math.max(readMin, across - answerMin)}
  min={readMin}
  onreset={() => size.reset()}
  onresize={(next, done) => size.set(across > 0 ? next / across : 0, done)}
  value={readWidth}
/>
