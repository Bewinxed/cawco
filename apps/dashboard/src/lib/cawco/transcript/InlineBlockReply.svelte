<script lang="ts">
  /**
   * Fixture for the design graph: a stretch of a transcript as the session
   * pane draws it (Transcript's column padding, MessageRow's turns): the
   * person's message in its well, then the agent's reply with a block
   * (InlineBlock) between its two paragraphs, so the block is judged where
   * it lives. Its files, pages and designs are the story's own
   * (block-fixture.ts), each design's direction its states file's story
   * mounted as the graph's stage mounts it (StatesMount).
   *
   * Its Picks are the mock hub's: `picks` says how each question stands
   * (open, answered where, dismissed, withdrawn), and a press on an open
   * one is answered as the hub answers it, the question settling as
   * answered from this page.
   */
  import type { ComponentProps } from "svelte";
  import MessageBody from "../MessageBody.svelte";
  import Turn from "../turn/Turn.svelte";
  import Well from "../turn/Well.svelte";
  import Who from "../turn/Who.svelte";
  import { provideBlockSources } from "../views/openui/block-media";
  import {
    type FixtureDesign,
    type FixturePage,
    type FixturePicks,
    fixtureSources,
  } from "./block-fixture";
  import InlineBlock from "./InlineBlock.svelte";
  import { REPLY_FRAME } from "./reply-frame";
  import StatesMount from "./StatesMount.svelte";

  let {
    asked,
    before,
    after = "",
    files = {},
    pages = [],
    designs = [],
    picks,
    look,
    tilePy = 8,
    tilePx = 8,
    tileGap = 4,
    tilePictureGap = 12,
    ...block
  }: {
    /** The person's message the reply answers. */
    asked: string;
    /** The reply's words above the block. */
    before: string;
    /** Its words under the block. */
    after?: string;
    /** The files its block names, by the address each is served from. */
    files?: Record<string, string>;
    /** The page artifacts its conversation made. */
    pages?: FixturePage[];
    /** The designs its conversation made. */
    designs?: FixtureDesign[];
    /** How each Pick's question stands on the mock hub, by `block#pick`; none: the block draws in no session. */
    picks?: FixturePicks;
    /** How a Preview draws a design's directions to pick between (block-media.ts `look`). */
    look?: "framed" | "pick";
    /** An option tile's padding above and below its words, px (the pick page's dial), the kit's own step at rest. */
    tilePy?: number;
    /** An option tile's padding at its sides, px (the pick page's dial). */
    tilePx?: number;
    /** The room between a tile's name and its line, px (the pick page's dial). */
    tileGap?: number;
    /** The room between a shown tile's drawing and its name, px (the pick page's dial). */
    tilePictureGap?: number;
  } & ComponentProps<typeof InlineBlock> = $props();

  /** What the mock hub took since the story opened: each Pick answered here, by `block#pick`. */
  let answered = $state<Record<string, string[]>>({});

  provideBlockSources(
    fixtureSources(
      () => files,
      () => pages,
      {
        designs: () => designs,
        drawer: StatesMount,
        ...(look ? { look } : {}),
        ...(picks
          ? {
              picks: () => {
                const held: FixturePicks = { ...picks };
                for (const [key, labels] of Object.entries(answered)) {
                  const was = held[key];
                  if (was?.record) {
                    held[key] = {
                      open: false,
                      record: {
                        ...was.record,
                        state: "answered",
                        outcome: "answered",
                        answers: labels,
                        by: { via: "page", behavior: "allow" },
                      },
                    };
                  }
                }
                return held;
              },
              onanswer: (key, labels) => {
                answered = { ...answered, [key]: labels };
              },
            }
          : {}),
      }
    )
  );
</script>

<div
  data-slot="transcript"
  class="tx-columns min-h-0 ps-space-6 pe-space-6 pt-space-2 pb-space-6 max-desk:ps-space-4 max-desk:pe-space-4"
  style:--tile-py="{tilePy}px"
  style:--tile-px="{tilePx}px"
  style:--tile-gap="{tileGap}px"
  style:--tile-picture-gap="{tilePictureGap}px"
>
  <Turn you>
    <Who name="You" timestamp="2026-11-11T14:02:00Z" you />
    <Well><MessageBody said source={asked} /></Well>
  </Turn>
  <Turn>
    <Who name="Claude" timestamp="2026-11-11T14:03:00Z" />
    <MessageBody source={before} streaming={block.streaming} />
    <!-- Where the reply's markdown stands its block (MessageBody, TranscriptBlock). -->
    <div class={[REPLY_FRAME, "text-base"]}>
      <div class="min-w-0" data-block-key="story">
        <InlineBlock {...block} />
      </div>
    </div>
    {#if after}<MessageBody source={after} />{/if}
  </Turn>
</div>
