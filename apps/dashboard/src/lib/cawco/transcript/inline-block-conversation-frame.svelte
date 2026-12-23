<script lang="ts">
  /**
   * Fixture for the design graph: a conversation's replies drawn as a
   * transcript draws them, their named `openui` fences through the
   * transcript's own block (TranscriptBlock) over the conversation's
   * versions (inline-blocks.svelte.ts), so a block's state is the one the
   * transcript gives it: the newest under its name `latest` (or `promoted`
   * once kept), every earlier one a frozen `fossil`. A block draws once it
   * is near the view, so a conversation taller than a screen stands in a
   * pane (`pane`), as the app's does: out of one, each window tall enough
   * for more of its blocks made it taller.
   */
  import MessageBody from "../MessageBody.svelte";
  import { provideMarkdownBlocks } from "../markdown-blocks";
  import Turn from "../turn/Turn.svelte";
  import Who from "../turn/Who.svelte";
  import type { Message } from "../types";
  import { provideBlockSources } from "../views/openui/block-media";
  import {
    type FixturePage,
    fixtureArtifact,
    fixtureSources,
  } from "./block-fixture";
  import InlineBlock from "./InlineBlock.svelte";
  import {
    ConversationBlocks,
    loadedBlock,
    provideInlineBlocks,
  } from "./inline-blocks.svelte";
  import TranscriptBlock from "./TranscriptBlock.svelte";

  let {
    replies,
    kept = [],
    files = {},
    pages = [],
    pane = false,
  }: {
    /** The agent's replies, oldest first. */
    replies: string[];
    /** The artifacts its blocks were kept as, by slug and title. */
    kept?: { slug: string; title: string }[];
    /** The files its blocks name, by the address each is served from. */
    files?: Record<string, string>;
    /** The page artifacts it made. */
    pages?: FixturePage[];
    /** It stands in a pane a screen tall, scrolled to its newest reply. */
    pane?: boolean;
  } = $props();
  provideBlockSources(
    fixtureSources(
      () => files,
      () => pages
    )
  );

  /** Its own session: each story's replies are a conversation of their own. */
  const uid = $props.id();
  const session = `inline-block-story-${uid}`;
  const messages = $derived(
    replies.map((content, at): Message => ({
      id: `reply-${at}`,
      instanceId: session,
      type: "assistant",
      content,
      timestamp: new Date(Date.UTC(2026, 10, 11, 14, at)).toISOString(),
    }))
  );
  provideInlineBlocks(
    new ConversationBlocks(
      () => ({ instanceId: session, messages, streaming: "" }),
      (slug) => {
        const one = kept.find((each) => each.slug === slug);
        return one ? fixtureArtifact(slug, one.title) : undefined;
      }
    )
  );
  provideMarkdownBlocks(TranscriptBlock);
  // The block's code as a transcript holds it once loaded: the stage draws
  // the conversation whole, not first its rooms.
  loadedBlock.InlineBlock = InlineBlock;
</script>

<!-- A reversed column stands at its foot from its first frame. -->
<div class={[pane && "flex h-220 flex-col-reverse overflow-y-auto fold-flat"]}>
  <div
    data-slot="transcript"
    class={["tx-columns px-inset pt-items pb-inset", pane && "shrink-0"]}
  >
    {#each messages as message (message.id)}
      <Turn>
        <Who name="Claude" timestamp={message.timestamp} />
        <MessageBody at={message.id} source={message.content} />
      </Turn>
    {/each}
  </div>
</div>
