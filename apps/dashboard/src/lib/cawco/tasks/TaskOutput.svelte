<script lang="ts">
  import {
    deliverableKind,
    type PostFile,
    parsePost,
  } from "@cawco/core/deliverables";
  import { madeWords } from "@cawco/core/words/made";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  /**
   * A file a delegate handed in, read from `source`: a task's output as its
   * attempt handed it in (`outputFile`, ViewMade) or any file of the
   * project's folder as its bytes (`folderRawFile`: a report's video or
   * audio, the file card's picture). Drawn as what it is (@cawco/core
   * deliverables):
   * - a post (`*.post.json`): the post card (PostCard);
   * - markdown: the file drawn as a turn's words are (MessageBody);
   * - an image: the image, which opens in the house Lightbox;
   * - video or audio: CawCo's one player (MediaPlayer);
   * - anything else: its file row, and Open shows the file itself (the
   *   output's own route, in a tab of its own).
   * Its file row heads it, so every output is one press from the task. A
   * file the hub does not hold yet says so in the hub's words, a picture,
   * video or audio too (its element's error asks the hub why).
   * `compact` draws it small, for the project's Made list. `bare` leaves the
   * file row out where the surface already heads it with the path (the file
   * card, FolderFile); a plain file keeps its row, Open being all it has.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import tasksOutputMarkdownBones from "#lib/components/ui/skeleton/bones/tasks-output-markdown.bones.json";
  import tasksOutputMarkdownCompactBones from "#lib/components/ui/skeleton/bones/tasks-output-markdown-compact.bones.json";
  import tasksOutputPostBones from "#lib/components/ui/skeleton/bones/tasks-output-post.bones.json";
  import tasksOutputPostCompactBones from "#lib/components/ui/skeleton/bones/tasks-output-post-compact.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconArrowUpRight, IconDocument } from "#lib/icons.js";
  import type { HubFile } from "#lib/platform/hub-file.js";
  import { reveal } from "#lib/platform/motion/curves.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { failureWords } from "../../platform/hub-read";
  import { lightbox } from "../lightbox/lightbox-state.svelte";
  import { readOutputText } from "../project-tasks";
  import MediaPlayer from "./MediaPlayerLater.svelte";
  import { mediaProblem } from "./media-problem";
  import OutputText from "./OutputText.svelte";

  let {
    projectId,
    path,
    source,
    version = 0,
    compact = false,
    bare = false,
  }: {
    projectId: string;
    /** Its path, as the task's `outputs` or the folder names it. */
    path: string;
    /** Where the hub serves its bytes: `outputFile` or `folderRawFile`. */
    source: HubFile;
    /** Changes when the task was written again: the file is read again. */
    version?: number;
    compact?: boolean;
    /** No file row: the surface it sits in is headed with its path already. */
    bare?: boolean;
  } = $props();

  /** Its address: a source made again for the same file is the same file. */
  const href = $derived(source.href);
  const kind = $derived(deliverableKind(path));
  /** Read as text here: a post and markdown. */
  const read = $derived(kind === "post" || kind === "markdown");
  /** Each piece's bones, by its name. */
  const BONES = {
    "tasks-output-markdown": tasksOutputMarkdownBones,
    "tasks-output-markdown-compact": tasksOutputMarkdownCompactBones,
    "tasks-output-post": tasksOutputPostBones,
    "tasks-output-post-compact": tasksOutputPostCompactBones,
  };
  /** What its skeleton stands for: a post's card or markdown, whole or compact. */
  const piece = $derived<keyof typeof BONES>(
    `tasks-output-${kind === "post" ? "post" : "markdown"}${compact ? "-compact" : ""}`
  );
  const name = $derived(path.split("/").at(-1) ?? path);
  let content = $state<string | null>(null);
  let problem = $state<string | null>(null);
  const post = $derived.by((): PostFile | null => {
    if (kind !== "post" || content === null) {
      return null;
    }
    const parsed = parsePost(content);
    return parsed.ok ? parsed.post : null;
  });
  const postProblem = $derived.by(() => {
    if (kind !== "post" || content === null) {
      return null;
    }
    const parsed = parsePost(content);
    return parsed.ok ? null : madeWords.notPost(name, parsed.problem);
  });

  $effect(() => {
    if (!read) {
      return;
    }
    // Read again whenever the task is written again.
    track(version);
    track(href);
    const file = untrack(() => source);
    let gone = false;
    problem = null;
    readOutputText(file)
      .then((text) => {
        if (!gone) {
          content = text;
        }
      })
      .catch((error: unknown) => {
        if (!gone) {
          problem = failureWords(error);
        }
      });
    return () => {
      gone = true;
    };
  });

  /**
   * A picture is drawn by the platform from `source`, and the platform says
   * nothing of why it could not be: on its error the hub is asked why
   * (media-problem.ts). Video and audio say their own (MediaPlayer).
   */
  $effect(() => {
    if (kind !== "image") {
      return;
    }
    // A new file is tried fresh.
    track(href);
    problem = null;
  });

  /** The picture's own error event, held as an attachment: no press on it. */
  const whenFailed: Attachment<HTMLImageElement> = (node) =>
    on(node, "error", async () => {
      const at = href;
      const words = await mediaProblem(source, name);
      if (at === href) {
        problem = words;
      }
    });

  /** The image opens in the Lightbox, out of the thumbnail it was pressed on. */
  let image = $state<HTMLImageElement | null>(null);
  function openImage() {
    if (!image) {
      return;
    }
    lightbox.open({
      kind: "image",
      index: 0,
      shots: [
        {
          alt: name,
          caption: path,
          element: image,
          height: image.naturalHeight,
          path,
          src: href,
          width: image.naturalWidth,
        },
      ],
    });
  }
</script>

<figure
  class={wellVariants({ flush: true, class: "group flex flex-col min-w-0" })}
  data-kind={kind}
  data-compact={compact || undefined}
>
  {#if !bare || kind === "file"}
    <figcaption
      data-slot="row"
      data-with-body={kind !== "file" || undefined}
      class="flex items-center gap-space-2 min-h-control-sm ps-space-3 pe-space-1 text-tx-2 data-with-body:border-b data-with-body:border-b-ui-2 mark-line"
    >
      <IconDocument class="flex-none size-icon-16" />
      <bdi
        data-slot="path"
        class="flex-auto min-w-0 overflow-clip type-meta text-ellipsis whitespace-nowrap"
        title={path}>{compact ? name : path}</bdi
      >
      {#if kind === "file"}
        <Button
          class="flex-none"
          data-box
          {href}
          rel="noopener"
          size="xs"
          target="_blank"
          variant="ghost"
        >
          <span>{madeWords.open}</span>
          <IconArrowUpRight data-icon="inline-end" />
        </Button>
      {/if}
    </figcaption>
  {/if}
  {#if kind !== "file"}
    <!-- mark-line: the body stacks the output itself; no mark sits beside words in it -->
    <div
      data-slot="body"
      data-roomy={(kind === "markdown" && !compact) || undefined}
      class="p-space-3 not-data-roomy:group-data-compact:p-space-2 data-roomy:px-space-4 data-roomy:pb-space-4"
    >
      {#if problem || postProblem}
        <p class="m-0 type-meta text-danger">
          {problem ?? postProblem}
        </p>
      {:else if read}
        <SkeletonOf
          label={waitWords.output}
          loading={content === null}
          bones={BONES[piece]}
          place={`tasks:output:${kind}${compact ? ":compact" : ""}`}
        >
          <OutputText {compact} content={content ?? ""} {post} {projectId} />
        </SkeletonOf>
      {:else if kind === "image"}
        <button
          aria-label={madeWords.openFile(name)}
          class="select-none block p-0 rounded-sm cursor-zoom-in press-tint focus-inset"
          onclick={openImage}
          type="button"
          in:reveal
        >
          <img
            alt={name}
            class="block max-w-full max-h-80 group-data-compact:max-h-24 rounded-sm"
            src={href}
            bind:this={image}
            {@attach whenFailed}
          />
        </button>
      {:else if kind === "video" || kind === "audio"}
        <MediaPlayer capped {kind} {name} {source} />
      {/if}
    </div>
  {/if}
</figure>
