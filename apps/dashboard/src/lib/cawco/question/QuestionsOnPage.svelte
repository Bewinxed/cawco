<script lang="ts">
  /**
   * The questions agents ask on the page a preview shows (tsk-699,
   * `artifact_ask`), drawn over its frame: a stand-in on each asked
   * element's box as the page says it (preview/pane-questions), which the
   * lit ring and the float stand on by CSS anchor positioning, as they
   * stand on the element itself in the shapes' stories. This box is the
   * frame's own: it holds its floats (`data-layer-frame`), so the float and
   * the bottom sheet stand inside the page and are cut at its edges, and
   * it is the page whose width says whether the question floats or docks
   * (`data-ask-page`).
   *
   * A question whose element the page no longer has, or about the whole
   * layout, asks at the page's top. An option's picture is the page's own
   * drawing of the element wearing it, at its real size.
   */
  import { untrack } from "svelte";
  import LateModule from "#lib/platform/LateModule.svelte";
  import type { PaneQuestions } from "../preview/pane-questions.svelte";
  import { putAway } from "./put-away.svelte";

  let {
    questions,
    footRoom = "0px",
  }: {
    questions: PaneQuestions;
    /**
     * How much of the frame's foot the preview's own chrome stands over (its
     * tool pill), as a CSS length: no question stands there. A docked sheet
     * stands on the frame's foot, the chrome stepping aside for it.
     */
    footRoom?: string;
  } = $props();

  const walk = $derived(questions.walk);

  // The artifact opened here again: what he put away on it is asked again.
  $effect(() => {
    const { artifactId } = questions;
    if (artifactId) {
      untrack(() => putAway.delete(artifactId));
    }
  });

  // The walk follows the questions the hub holds on this page.
  $effect(() => {
    const { asked } = questions;
    untrack(() => questions.sync(asked));
  });
  const list = $derived(questions.questions(picture));
  $effect(() => {
    const now = list;
    untrack(() => walk.update(now));
  });

  const openKey = $derived(walk.open?.about);
  /** The open question stands once the page has said where its element is, or at once for one on the whole layout. */
  const standing = $derived(
    walk.open !== undefined &&
      (walk.open.whole === true ||
        questions.boxes[walk.open.about] !== undefined)
  );
  // A question opens on the page: its element wears the option it shows,
  // and its pictures are drawn.
  $effect(() => {
    if (openKey === undefined || !standing) {
      return;
    }
    untrack(() => {
      const { open } = walk;
      if (open?.shape !== "pictures" || walk.answer !== undefined) {
        return;
      }
      questions.askPictures(openKey);
      walk.page.wear(open, walk.worn[openKey] ?? "0");
    });
  });
</script>

{#snippet picture(value: string)}
  {const shot = $derived(
    questions.pictures[walk.open?.about ?? ""]?.[Number(value)]
  )}
  {#if shot}
    <img
      alt=""
      class="block max-w-none"
      height={shot.h}
      src="data:image/png;base64,{shot.png}"
      width={shot.w}
    />
  {/if}
{/snippet}

<!-- The frame, which cuts what stands over it at its edges; in it, the
     room a question may stand in, the frame less the preview's own chrome
     over its foot (`footRoom`): the float's containing block, so the
     platform's fallbacks turn or slide it before it meets that chrome. -->
<div class="pointer-events-none absolute inset-0 overflow-clip fold-flat">
  <div
    class="ask-room contain-layout"
    data-ask-page
    data-layer-frame
    style:--ask-foot={walk.docked ? "0px" : footRoom}
  >
    {#each questions.kept as one (one.key)}
      {const box = $derived(questions.boxes[one.key])}
      <!-- Where its element stands, or where it stood (its place, when the
         page no longer has it), or, with no place or about the whole
         layout, the page's top: what the ring and the float stand on. -->
      {#if box}
        <div
          aria-hidden="true"
          class="ask-stand"
          data-ask-stand="{questions.paneId}:{one.key}"
          style:--stand-x="{box.x}px"
          style:--stand-y="{box.y}px"
          style:--stand-w="{box.w}px"
          style:--stand-h="{box.h}px"
          style:--stand-r={box.radius}
        ></div>
        {#if box.block}
          <!-- Its own block (its card, its row), which the float stands
             beside, clear of it. -->
          <div
            aria-hidden="true"
            class="ask-stand"
            data-ask-block="{questions.paneId}:{one.key}"
            style:--stand-x="{box.block.x}px"
            style:--stand-y="{box.block.y}px"
            style:--stand-w="{box.block.w}px"
            style:--stand-h="{box.block.h}px"
            style:--stand-r="0px"
          ></div>
        {/if}
      {:else}
        <div
          aria-hidden="true"
          class="absolute inset-x-inset top-inset h-0"
          data-ask-stand="{questions.paneId}:{one.key}"
        ></div>
      {/if}
    {/each}
    {#if standing}
      <!-- Loaded where a question stands: most pages hold none. -->
      <div class="pointer-events-auto contents">
        <LateModule load={() => import("./QuestionFloat.svelte")}>
          {#snippet children({ default: QuestionFloat })}
            <QuestionFloat {walk} />
          {/snippet}
        </LateModule>
      </div>
    {/if}
  </div>
</div>
