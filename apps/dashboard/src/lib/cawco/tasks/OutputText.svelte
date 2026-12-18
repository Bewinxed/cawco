<script lang="ts">
  /**
   * An output TaskOutput reads as text, drawn once its words have come: a
   * post as its card (PostCard), else markdown as a turn's words are
   * (MessageBody), cut short under a fade where `compact`.
   */
  import type { PostFile } from "@cawco/core/deliverables";
  import MessageBody from "../MessageBody.svelte";
  import PostCard from "./PostCard.svelte";

  let {
    projectId,
    post,
    content,
    compact = false,
  }: {
    projectId: string;
    /** The post it holds; null: it is markdown. */
    post: PostFile | null;
    /** Its words as read. */
    content: string;
    compact?: boolean;
  } = $props();
</script>

{#if post}
  <PostCard {compact} {post} {projectId} />
{:else}
  <div
    data-slot="markdown"
    data-compact={compact || undefined}
    style:--markdown-fade={"linear-gradient(to bottom, var(--color-tx) calc(100% - var(--spacing) * 6), transparent)"}
    class="data-compact:max-h-24 data-compact:overflow-hidden fold-flat data-compact:mask-(--markdown-fade)"
  >
    <MessageBody source={content} />
  </div>
{/if}
