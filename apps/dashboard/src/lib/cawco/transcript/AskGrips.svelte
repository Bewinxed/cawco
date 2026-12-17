<script lang="ts">
  /**
   * The grips of a question card in two columns (theme.css `ask-columns`),
   * on a desk alone: one on the card's top edge, its height, from the
   * question with one answer and its foot (`floor`) to the room over the
   * pill (`--ask-most`); one between its columns, the width what is read
   * takes, each column keeping its least (`--ask-read-min`,
   * `--ask-answer-min`). A double click puts the default back. What they
   * set is kept on this device for every card (ask-size.svelte.ts). A
   * finger on a grip moves the grip, never the card (motion/drag).
   */
  import { askWords } from "@cawco/core/words/asks";
  import { Grip } from "#lib/components/ui/resizable/index.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { askSize as size } from "./ask-size.svelte";

  let {
    card,
    read,
    floor,
  }: {
    /** The card the grips stand on. */
    card: HTMLElement | null;
    /** What is read: its column's width is what the divider sets. */
    read: HTMLElement | null;
    /** The least height: the question, one answer and the card's foot, px. */
    floor: number;
  } = $props();

  /** The card's measures, read as it resizes: its height, its room, its columns' width and what is read's. */
  let height = $state(0);
  let most = $state(0);
  let across = $state(0);
  let readWidth = $state(0);
  let readMin = $state(0);
  let answerMin = $state(0);

  const px = (style: CSSStyleDeclaration, name: string): number =>
    Number.parseFloat(style.getPropertyValue(name)) || 0;

  $effect(() => {
    const node = card;
    if (!node) {
      return;
    }
    const measure = () => {
      const style = getComputedStyle(node);
      height = node.offsetHeight;
      most = px(style, "--ask-most");
      across = node.clientWidth - Number.parseFloat(style.columnGap || "0");
      readWidth = read?.offsetWidth ?? 0;
      readMin = px(style, "--ask-read-min");
      answerMin = px(style, "--ask-answer-min");
    };
    measure();
    const sizes = frameObserver(measure);
    sizes.observe(node);
    return () => sizes.disconnect();
  });
</script>

<Grip
  axis="y"
  placed
  class="absolute inset-x-0 top-0 z-1"
  data-ask-grip
  data-vaul-no-drag
  grows="back"
  label={askWords.resizeCard}
  look="edge"
  max={Math.max(floor, most)}
  min={floor}
  onreset={() => size.reset("height")}
  onresize={(next, done) => size.set("height", next, done)}
  value={height}
/>
<Grip
  axis="x"
  placed
  data-ask-divider
  data-vaul-no-drag
  label={askWords.resizeColumns}
  max={Math.max(readMin, across - answerMin)}
  min={readMin}
  onreset={() => size.reset("read")}
  onresize={(next, done) =>
    size.set("read", across > 0 ? next / across : 0, done)}
  value={readWidth}
/>
