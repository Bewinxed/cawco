<script lang="ts">
  /**
   * A post deliverable (`*.post.json`, @cawco/core deliverables) drawn as the
   * post it will be: a neutral card in the house's own surfaces, no service's
   * trade dress. The account, then the words with their line breaks as they
   * go out, then the length as X counts it (a link is 23, a line break one)
   * against the limit. A thread is one card per part, joined down their
   * leading edge. Alternates are a switch over the first card that swaps its
   * first paragraph in place, and its count with it. Under the cards, quietly:
   * the community it goes to, then the media, as files once they exist,
   * else the plan in words.
   */
  import {
    deliverableKind,
    POST_LIMIT,
    type PostFile,
    postLength,
    withFirstParagraph,
  } from "@cawco/core/deliverables";
  import { madeWords as words } from "@cawco/core/words/made";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { folderRawFile } from "../project-tasks";

  let {
    post,
    projectId,
    compact = false,
  }: {
    post: PostFile;
    projectId: string;
    /** Drawn small (the project's Made list): the first part's words only. */
    compact?: boolean;
  } = $props();

  /** "0" as written; "1", "2": an alternate's index plus one. */
  let choice = $state("0");
  const first = $derived(
    choice === "0"
      ? post.text
      : withFirstParagraph(
          post.text,
          post.alternates?.[Number(choice) - 1] ?? ""
        )
  );
  const parts = $derived(compact ? [first] : [first, ...(post.thread ?? [])]);
  const handle = $derived(post.account.replace(/^@/u, ""));
  const media = $derived(post.media?.files ?? []);

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

<div
  class="group flex min-w-0 flex-col gap-space-2"
  data-compact={compact || undefined}
>
  {#if !compact && (post.alternates?.length ?? 0) > 0}
    <Tabs
      onValueChange={(next) => {
        choice = next;
      }}
      size="compact"
      value={choice}
    >
      <TabsList aria-label={words.firstParagraph}>
        <TabItem label={words.asWritten} value="0" />
        {#each post.alternates ?? [] as _, index (index)}
          <TabItem
            label={words.alternate(index + 1)}
            value={String(index + 1)}
          />
        {/each}
      </TabsList>
    </Tabs>
  {/if}
  <ol
    aria-label={parts.length > 1 ? words.thread : words.post}
    class="m-0 flex list-none flex-col gap-space-2 p-0"
  >
    {#each parts as text, index (index)}
      {@const length = postLength(text)}
      <li
        data-level={panelLevel}
        class={elevatedVariants({
          look: "inset",
          class:
            "relative flex flex-col gap-space-2 group-data-compact:px-space-3 group-data-compact:py-space-2 not-first:before:absolute not-first:before:start-(--joint-x) not-first:before:bottom-full not-first:before:h-(--joint-reach) not-first:before:w-space-1 not-first:before:bg-ui-2",
        })}
        data-slot="post-card-card"
        data-part={index}
        style="--joint-reach: calc(var(--spacing-space-2) + 1px); --joint-x: {'calc(var(--spacing-space-4) + var(--spacing-row-compact) / 2 - var(--spacing-space-1) / 2)'}"
      >
        <div
          data-slot="who"
          class="mark-line flex min-w-0 items-center gap-space-2"
        >
          <IconTile data-slot="mark" aria-hidden="true" data-box
            ><span class="type-meta font-medium text-tx"
              >{handle.slice(0, 1).toUpperCase()}</span
            ></IconTile
          >
          <span
            class="min-w-0 overflow-clip type-label text-ellipsis whitespace-nowrap text-tx"
            >{post.account}</span
          >
          {#if parts.length > 1}
            <span data-slot="num" class="num ms-auto type-meta text-tx-2"
              >{index + 1}/{parts.length}</span
            >
          {/if}
        </div>
        <p
          data-slot="text"
          class="m-0 type-body wrap-anywhere whitespace-pre-wrap text-tx group-data-compact:line-clamp-3"
        >
          {text}
        </p>
        {#if !compact}
          <span
            data-num
            data-slot="count"
            class="num self-end type-meta text-tx-2 data-over:text-red"
            data-over={length > POST_LIMIT || undefined}
            title={words.countTitle}>{length}/{POST_LIMIT}</span
          >
        {/if}
      </li>
    {/each}
  </ol>
  {#if !compact && (post.community || post.media)}
    <dl class="m-0 flex flex-col gap-space-1">
      {#if post.community}
        <div class="flex flex-col gap-space-1">
          <dt class="type-meta text-tx-2">{words.community}</dt>
          <dd data-slot="name" class="m-0 type-label text-tx">
            {post.community}
          </dd>
        </div>
      {/if}
      {#if media.length > 0}
        <div class="flex flex-col gap-space-1">
          <dt class="type-meta text-tx-2">{words.media}</dt>
          <!-- mark-line: each media file stands on its own, a picture or a player, beside no words -->
          <dd class="m-0 flex flex-wrap gap-space-2 type-meta text-tx">
            {#each media as file (file)}
              {@const kind = deliverableKind(file)}
              {#if kind === "image"}
                <img
                  alt=""
                  class="max-h-64 max-w-full rounded-sm"
                  src={folderRawFile(projectId, file).href}
                />
              {:else if kind === "video"}
                <!-- svelte-ignore a11y_media_has_caption: a post's media file carries no caption track -->
                <!-- biome-ignore lint/a11y/useMediaCaption: a post's media file carries no caption track -->
                <video
                  class="max-h-64 max-w-full rounded-sm"
                  controls
                  preload="metadata"
                  src={folderRawFile(projectId, file).href}
                ></video>
              {:else}
                <a href={folderRawFile(projectId, file).href} target="_blank"
                  >{file}</a
                >
              {/if}
            {/each}
          </dd>
        </div>
      {:else if post.media}
        <div class="flex flex-col gap-space-1">
          <dt class="type-meta text-tx-2">{words.mediaPlan}</dt>
          <dd data-slot="sentence" class="m-0 type-body text-pretty text-tx">
            {post.media.plan}
          </dd>
        </div>
      {/if}
    </dl>
  {/if}
</div>
