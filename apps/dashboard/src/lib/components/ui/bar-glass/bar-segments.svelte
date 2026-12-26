<script lang="ts" generics="T extends string">
  /**
   * A segmented control standing in a bar's glass (a mode switch:
   * Interact, Comment, Draw), and the only one: bits-ui Tabs whose list is
   * the glass itself (BarGlass `form="segments"`) and whose segments are bar
   * items (BarItem), so each segment is its neighbours' size and glyph,
   * takes its corners from where it stands in the glass (The Glass Contour
   * Rule) and draws hover, pressed and focus on its own box, its ring
   * inside it; the chosen one is in the selected wash from the first paint,
   * drawn from `value` in its own markup, never by a thumb placed after
   * a measure. It reads as one control under a finger as on a desk: its
   * segments stand `inside` apart on both, and under a finger each segment's
   * own box, its wash with it, is at least 44px wide (design.css
   * `glass-row`, The 44 Touch Rule). The glass is the switch's one container
   * (HIG, Toolbars: "the section provides a visible container, and the
   * system defines hover and selection state appearances"), so no groove
   * stands inside it: the kit's track (ui/segmented) is the segmented
   * control on a page's ground. Tab reaches the chosen segment; the arrow
   * keys move the choice.
   *
   * Its segments are symbols (a mode switch) or words (a list's name and
   * count after them: Open 4, Resolved 2), one or the other in one control.
   *
   * It follows `value` while mounted; a press asks for another through
   * `onValueChange` (or `bind:value`). `onpreview` tells which segment a
   * resting pointer stands on, and null once it leaves the switch (crossing
   * from one segment to the next is one step, never a leave between), for a
   * switch whose choice shows its result before it is pressed (a finger has
   * no rest).
   */
  import { Tabs } from "bits-ui";
  import type { Component } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import BarGlass from "./bar-glass.svelte";
  import BarItem from "./bar-item.svelte";

  interface Segment {
    /**
     * What it counts, said after its words in the muted ink on their line,
     * only above 0: a segment wears no count badge (SwiftUI badge: "Badges appear
     * in list rows, tab bars, toolbar items, and menus", never segments),
     * which its glass would clip.
     */
    count?: number | null;
    /** Its symbol; none, and its words stand in its place (HIG, Segmented controls: text or images, never a mix in one control). */
    icon?: Component<Record<string, unknown>>;
    /** Its shortcut, as the tooltip draws it (and `aria-keyshortcuts`). */
    keys?: string;
    /** Its name, for the screen reader and in its tooltip. */
    label: string;
    /**
     * What sets it apart from the others, one word in the kit's badge after
     * its name (Recommended): on its line, inside the segment, so the glass
     * never clips it as it would a badge hung on a corner, and there whichever
     * segment is chosen, so choosing moves nothing.
     */
    tag?: string;
    /** Its tooltip's words, where they say more than its name. */
    tip?: string;
    value: T;
  }

  let {
    segments,
    value = $bindable(),
    onValueChange,
    onpreview,
    label,
    fill = false,
  }: {
    /** The segments, in the order they stand. */
    segments: readonly Segment[];
    /** The chosen segment's value; null, none chosen (what the switch opens is put away). */
    value: T | null;
    /** A press chose another segment. */
    onValueChange?: (value: T) => void;
    /** A resting pointer stands on this segment; null: it left. */
    onpreview?: (value: T | null) => void;
    /** The switch's name, for the screen reader. */
    label: string;
    /** It takes its row's whole width, its segments sharing what their words leave. */
    fill?: boolean;
  } = $props();

  /** One pair of handlers for every segment, each reading which it stands on. */
  const enter = (event: PointerEvent) => {
    const { currentTarget } = event;
    const at = segments.find(
      (one) =>
        currentTarget instanceof HTMLElement &&
        one.value === currentTarget.dataset.segment
    );
    if (at && event.pointerType !== "touch") {
      onpreview?.(at.value);
    }
  };
  const leave = () => onpreview?.(null);

  const choose = (next: string) => {
    const chosen = segments.find((one) => one.value === next)?.value;
    if (chosen !== undefined && chosen !== value) {
      value = chosen;
      onValueChange?.(chosen);
    }
  };
</script>

<!-- The tabs read the choice through `value` alone: a press asks through
     `choose`, so a parent that holds its value where it stands (a design's
     directions while comparing) keeps its segment chosen. Its element is a
     plain block, so the glass stands in a box (house/glass-in-box). -->
<Tabs.Root bind:value={() => value ?? "", choose}>
  <Tabs.List aria-label={label}>
    {#snippet child({ props })}
      <BarGlass
        {...props}
        form="segments"
        data-fill={fill || undefined}
        onpointerleave={onpreview ? leave : undefined}
      >
        {#each segments as segment (segment.value)}
          <Tabs.Trigger value={segment.value}>
            {#snippet child({ props: trigger })}
              {#if segment.icon}
                <BarItem
                  aria-keyshortcuts={segment.keys}
                  icon={segment.icon}
                  keys={segment.keys}
                  label={segment.label}
                  marked={segment.value === value}
                  data-segment={segment.value}
                  onpointerenter={onpreview ? enter : undefined}
                  props={trigger}
                  tip={segment.tip}
                />
              {:else}
                <BarItem
                  aria-keyshortcuts={segment.keys}
                  form="words"
                  keys={segment.keys}
                  label={[segment.label, segment.count, segment.tag]
                    .filter(Boolean)
                    .join(", ")}
                  marked={segment.value === value}
                  data-segment={segment.value}
                  onpointerenter={onpreview ? enter : undefined}
                  props={trigger}
                  tip={segment.tip ?? false}
                  >{segment.label}{#if segment.count}<span
                      class="ms-inside text-tx-2"
                      data-slot="segment-count">{segment.count}</span
                    >{/if}{#if segment.tag}<Badge
                      class="ms-items flex-none"
                      data-slot="segment-tag"
                      variant="brand"><span>{segment.tag}</span></Badge
                    >{/if}</BarItem
                >
              {/if}
            {/snippet}
          </Tabs.Trigger>
        {/each}
      </BarGlass>
    {/snippet}
  </Tabs.List>
</Tabs.Root>
