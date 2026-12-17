<script lang="ts" module>
  /**
   * The files that came near, drawn one a frame: a review opening on five
   * files drew all five diffs in the frame the tab came in (the owner's pin
   * 30, 2026-12-13: a 1 s frame on switching to Changes at a phone's speed),
   * where one a frame keeps the switch's own frame light and the diffs
   * land in turn, top first.
   */
  const waiting: (() => void)[] = [];
  let pumping = false;
  function pump() {
    waiting.shift()?.();
    if (waiting.length > 0) {
      requestAnimationFrame(pump);
    } else {
      pumping = false;
    }
  }
  function drawInTurn(draw: () => void) {
    waiting.push(draw);
    if (!pumping) {
      pumping = true;
      requestAnimationFrame(pump);
    }
  }

  /**
   * One observer a review, every file's section a target of it: one
   * observer a file was 810 observers in a change set that size, each
   * asked for its intersections every frame. Its root is the review's
   * scroll, so "near" is a screen of the review either side: against the
   * page's viewport, the margin reached nothing the review's scroll clips,
   * and a section came near only once it stood in view.
   */
  const nearings = new WeakMap<Element, IntersectionObserver>();
  const onNear = new WeakMap<Element, () => void>();
  function whenNear(
    root: Element,
    node: Element,
    near: () => void
  ): () => void {
    let nearing = nearings.get(root);
    if (!nearing) {
      const made = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              made.unobserve(entry.target);
              onNear.get(entry.target)?.();
            }
          }
        },
        { root, rootMargin: "100% 0px" }
      );
      nearings.set(root, made);
      nearing = made;
    }
    onNear.set(node, near);
    nearing.observe(node);
    return () => {
      onNear.delete(node);
      nearing.unobserve(node);
    };
  }
</script>

<script lang="ts">
  /**
   * One changed file in the pane's Changes, its diff in the review's one
   * scroll (as GitHub's Files changed and Zed's project diff lay every file
   * out in turn): its head sticks to the top of the scroll while its diff
   * passes under it (its folder quiet, its name, what it added and
   * removed, its state where it is new or gone), and a press on the head
   * folds the diff away or back. The diff is the house's DiffView, read
   * from the folder's machine once the file comes within a screen of the
   * view, so a change set of forty files reads only what the person
   * scrolls toward; a long diff scrolls in its own box and opens full
   * size from it.
   */
  import type { FolderChangedFile } from "@cawco/core/session/controls";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import MiddleClip from "#lib/components/ui/middle-clip/middle-clip.svelte";
  import { IconChevronDown } from "#lib/icons.js";
  import { fileSides } from "./side-data.svelte";

  let {
    instanceId,
    file,
    review,
  }: {
    instanceId: string;
    file: FolderChangedFile;
    /** The review's scroll, which the section's nearness is read against. */
    review: HTMLElement;
  } = $props();

  const slash = $derived(file.path.lastIndexOf("/"));
  const folder = $derived(slash < 0 ? "" : file.path.slice(0, slash + 1));
  const name = $derived(file.path.slice(slash + 1));
  /** Folded away by the person. */
  let folded = $state(false);
  /**
   * Its diff's rows before they are read: what it added and removed, the
   * context the diff keeps round each run (3 a side, one run taken), and the
   * box's head.
   */
  const heldRows = $derived((file.added ?? 0) + (file.removed ?? 0) + 8);
  /** It has come within a screen of the view: its head and its diff's room are drawn. */
  let seen = $state(false);
  /** Its turn to draw has come (`drawInTurn`), once seen: its sides are read. */
  let near = $state(false);

  /** Marks the section near once it comes within a screen of the review's scroll, one file a frame (`drawInTurn`). */
  const watch = (node: HTMLElement) => {
    let gone = false;
    const unwatch = whenNear(review, node, () => {
      seen = true;
      drawInTurn(() => {
        if (!gone) {
          near = true;
        }
      });
    });
    return () => {
      gone = true;
      unwatch();
    };
  };
</script>

<!-- Until it first comes within a screen of the view, an empty box at the
     size it will draw at (`data-unseen`); after, skipped while it is off
     screen (`changed-file`: `content-visibility: auto`) at the size it last
     stood at. A change set of hundreds of files holds, restyles and lays
     out only the sections near the view: drawn whole, 810 files were 13,800
     elements. Its box takes its head's reach past the review's inset
     (`-mx-items`, given back as its padding), so the skip's paint
     containment cuts nothing the head draws. -->
<section
  aria-label={file.path}
  class="changed-file -mx-items px-items scroll-mt-side-room"
  style:--held-rows={heldRows}
  data-changed-file={file.path}
  data-unseen={!seen || undefined}
  data-status={file.status}
  {@attach watch}
>
  {#if seen}
    <!-- It sticks under the head: its scroller pads its top by the head's room,
         and a stuck box stands inside that padding, so it asks for no more.
         Asked again, it stood a head's height down, over its own diff. -->
    <h3 class="sticky top-0 z-2 m-0 -mx-items ground-here">
      <Button
        align="row"
        aria-expanded={!folded}
        class="w-full"
        gap="loose"
        onclick={() => {
          folded = !folded;
        }}
        ring="inset"
        size="compact"
        title={file.path}
        variant="ghost"
        width="shrink"
      >
        <IconChevronDown
          aria-hidden="true"
          class={[
            "size-icon-16 flex-none text-tx-2 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast)",
            folded && "-rotate-90",
          ]}
        />
        <span class="flex min-w-0 flex-auto items-baseline whitespace-nowrap">
          {#if folder}<span class="flex min-w-0 type-code text-tx-2"
              ><MiddleClip text={folder} /></span
            >{/if}<span
            class={[
              "flex-none type-code",
              file.status === "deleted" ? "text-tx-2 line-through" : "text-tx",
            ]}>{name}</span
          >
        </span>
        {#if file.status === "added" || file.status === "deleted"}
          <span class="flex-none type-meta text-tx-2"
            >{file.status === "added"
              ? words.fileAdded
              : words.fileDeleted}</span
          >
        {/if}
        {#if file.added === null || file.removed === null}
          <span class="flex-none type-meta text-tx-2">{words.binary}</span>
        {:else}
          <span
            class="flex flex-none gap-inside whitespace-nowrap num type-meta"
          >
            {#if file.added > 0}<span class="text-success">+{file.added}</span
              >{/if}
            {#if file.removed > 0}<span class="text-danger"
                >−{file.removed}</span
              >{/if}
          </span>
        {/if}
      </Button>
    </h3>
    {#if !folded}
      <div class="pt-inside pb-groups">
        {#if file.added === null || file.removed === null}
          <p class="m-0 type-meta text-tx-2">{words.binaryFile}</p>
        {:else if near}
          {#await fileSides(instanceId, file)}
            <div
              aria-label={words.reading}
              class="diff-held rounded-sm bg-ui"
              role="status"
              style:--held-rows={heldRows}
            ></div>
          {:then sides}
            {#if sides.binary}
              <p class="m-0 type-meta text-tx-2">
                {words.binaryFile}
              </p>
            {:else}
              <DiffView
                filePath={file.path}
                named={false}
                newContent={sides.after}
                oldContent={sides.before}
              />
            {/if}
          {:catch failure}
            <p class="m-0 type-meta text-danger" role="alert">
              {failure instanceof Error ? failure.message : String(failure)}
            </p>
          {/await}
        {:else}
          <!-- Until it comes near, its rows' room, worked from what it added
               and removed and the context round them, so the scroll stands
               still as the diffs above it arrive. -->
          <div
            aria-label={words.reading}
            class="diff-held rounded-sm bg-ui"
            role="status"
            style:--held-rows={heldRows}
          ></div>
        {/if}
      </div>
    {/if}
  {/if}
</section>
