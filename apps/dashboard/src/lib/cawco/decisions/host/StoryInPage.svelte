<!--
  A story of a design graph's build drawn in the page itself: the project's
  real component, an element of the page's own document under the project's
  stylesheet, slotted into its card here and mounted by the build
  (agent canvas/mount.ts `mountStory`). Nothing stands between: no frame, no
  wait and no turn. It lays out at the width its design graph lays it out at
  and shows the part it draws on. What it opens on a press stands over
  the page, as it does over the app. Until it stands its place is the size
  its build draws it at, empty, so nothing on the page moves as it comes.

  One that throws says so in its own place. One built anew is mounted beside
  the one that stands, unseen, and takes its place once it stands.
-->
<script lang="ts">
  import { CARDS_HOST, PAGE_OPTION } from "@cawco/core/house-root";
  import type { ReservedShape } from "@cawco/core/reserved-shape";
  import { type Scheme, storyRefOf } from "@cawco/core/stage";
  import {
    type MountInPage,
    type PageStory,
    stoppedPlay,
  } from "@cawco/core/stage-mount";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { graphWords } from "@cawco/core/words/graph";
  import { getContext, onDestroy, untrack } from "svelte";
  import { track } from "#lib/platform/track.js";
  import EmbedFault from "./EmbedFault.svelte";
  import { PIECE_HOLDER } from "./page.svelte.js";
  import { holdFocus, keepPage } from "./project-code.js";

  let {
    answers = false,
    args,
    artifact,
    known,
    least,
    mount,
    name,
    onacross,
    scheme,
    story,
    storyKey,
    width,
  }: {
    /** It answers its design's pick, which is made on its graph or in the composer: its `answer` does nothing here. */
    answers?: boolean;
    /** The args a direction sets over the story's own. */
    args: Readonly<Record<string, unknown>> | undefined;
    /** The design's artifact id. */
    artifact: string;
    /** The shape its build draws it at at rest (core `reservedShape`), its place until it stands; null where none was read. */
    known: ReservedShape | null;
    /** The width the view names, px: its picture is no narrower. */
    least: number | null;
    /** The address of the build's file that exports `mountStory`. */
    mount: string;
    /** What the page calls it. */
    name: string;
    /** Hears how wide its picture is, px; null until that is known. */
    onacross: (across: number | null) => void;
    scheme: Scheme;
    /** `file:Story`. */
    story: string;
    /** Its key in the build: it is mounted anew when it moves. */
    storyKey: string;
    /** The width it lays out at, px. */
    width: number;
  } = $props();

  const slot = $props.id();
  /** What holds it on the page, by its id: it is named after it. */
  const holder = getContext<(() => string) | undefined>(PIECE_HOLDER);
  /** What it is mounted anew for: its key and its args as values, so a page's media taken again with neither moved leaves it as the person left it. */
  const drawnAs = $derived(JSON.stringify([storyKey, args]));
  let standing: { el: HTMLElement; mounted: PageStory } | null = null;
  /** How wide it draws, px; null until it stands. */
  let drawn = $state<number | null>(null);
  let fault = $state<string | null>(null);
  let attempt = $state(0);

  const takeDown = (one: typeof standing) => {
    one?.el.remove();
    one?.mounted.unmount().catch((error) => console.error(error));
  };
  const fail = (error: unknown) => {
    console.error(`[decision-page] story ${story} is not drawn:`, error);
    const said = error instanceof Error ? error.message : String(error);
    fault = decisionsWords.previewFailed(
      (stoppedPlay(error) ? graphWords.playThrew : graphWords.storyThrew)(
        storyRefOf(story).story,
        said
      )
    );
    takeDown(standing);
    standing = null;
    drawn = null;
  };

  $effect(() => {
    track(drawnAs, attempt);
    let gone = false;
    const el = document.createElement("div");
    el.setAttribute(PAGE_OPTION, "");
    el.slot = slot;
    // Until it stands it is neither seen nor pressed, takes no focus, and stands at the window, so nothing it scrolls to moves the page.
    el.style.cssText = "position: fixed; inset: 0 auto auto 0; opacity: 0";
    el.inert = true;
    document.getElementById(CARDS_HOST)?.append(el);
    keepPage();
    // Whole: an import resolves against the file that asks, which may stand on another origin than the page (core `KEPT_PATH`).
    const at = new URL(
      untrack(() => mount),
      location.href
    ).href;
    const mounting = async () => {
      const built: { mountStory: MountInPage } = await import(at);
      return await built.mountStory(el, {
        answer: untrack(() => answers) ? () => undefined : undefined,
        args,
        beside: true,
        failed: (error) => {
          if (!gone) {
            gone = true;
            fail(error);
          }
        },
        holding: {
          measured: () => {
            if (standing?.el === el) {
              drawn = standing.mounted.across();
            }
          },
        },
        scheme: untrack(() => scheme),
        story,
        width,
      });
    };
    mounting()
      .then((mounted) => {
        if (gone) {
          takeDown({ el, mounted });
          return;
        }
        const was = standing;
        standing = { el, mounted };
        mounted.wear(scheme);
        el.removeAttribute("style");
        el.inert = false;
        holdFocus(el);
        el.dataset.cawcoArtifact = artifact;
        drawn = mounted.across();
        fault = null;
        takeDown(was);
        el.id = `${holder?.() ?? "page"}-${storyRefOf(story).story}`;
      })
      .catch((error: unknown) => {
        el.remove();
        if (!gone) {
          fail(error);
        }
      });
    return () => {
      gone = true;
    };
  });
  onDestroy(() => takeDown(standing));

  $effect(() => {
    track(scheme);
    standing?.mounted.wear(scheme);
  });

  const across = $derived.by(() => {
    const own = drawn ?? known?.w;
    return own === undefined || own === null
      ? least
      : Math.max(own, least ?? 0);
  });
  $effect(() => {
    onacross(across);
  });
</script>

<!-- Its edge is drawn over it (`edge-over`): it is positioned, so it paints over an outline of the box's own. -->
<figure
  class={[
    "relative overflow-clip fold-flat",
    across === null ? "w-full" : "flex-none",
    drawn !== null && "edge-over",
  ]}
  aria-label={name}
  data-cawco-embed-place={artifact}
  style:inline-size={across === null ? undefined : `${across}px`}
  style:min-block-size={known && drawn === null && fault === null
    ? `${known.parts[0]?.h}px`
    : undefined}
>
  {#if fault === null}
    <!-- A DOM slot: Svelte's own `<slot>` is its legacy content slot. -->
    <svelte:element this={"slot"} name={slot}></svelte:element>
  {:else}
    <EmbedFault
      fault={{ kind: "failed", line: fault }}
      {name}
      onretry={() => {
        attempt += 1;
      }}
    />
  {/if}
</figure>
