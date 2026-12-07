<script lang="ts">
  import { madeWords } from "@cawco/core/words/made";
  /**
   * A clip or a sound, read from `source`, in CawCo's one player: a task's
   * output, a report's file (TaskOutput), a block's Video or Audio
   * (BlockVideo, BlockAudio). Its metadata alone loads until it is played.
   *
   * Built on Video.js 10 (`@videojs/html`, media-elements.ts): its player
   * holds the media's state, and its elements are the controls, with their
   * roles, names, keys and the scrubber's drag; every look is the tokens'.
   * The controls are bar items (MediaButton, BarItem's recipe) in a row
   * whose contour they take (DESIGN.md, The Glass Contour Rule): Play or
   * Pause, the scrubber (its track and loaded length on the paper ramp, what
   * has played in ink), the time played and the whole in tabular meta, and
   * Mute.
   * - A sound is that row alone, a raised capsule the reply's measure
   *   wide (content sits raised on the frame); replaced, its block stands
   *   as a still row in the recess (BlockAudio).
   * - A clip stands in a frame that hugs it: the clip's own shape, as wide
   *   as the clip is, never wider than its room (the block's size, the
   *   screen), and with `capped` no taller than a task output's clip
   *   (`c-task-output-video-h`): no bars beside or above it, no crop. Until
   *   its metadata says its shape the frame stands 16:9 at its room's width.
   *   The frame's edge is the house hairline at the frame's radius, drawn
   *   over the picture at every width. Its row is the panel's glass
   *   (BarGlass) floating inside the frame's foot, with Full screen last;
   *   it stands while the clip is paused or the pointer moves over it, and
   *   fades while it plays. A press on the picture plays or pauses it.
   *
   * One that can't play says why in the hub's words (media-problem.ts).
   */
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";
  import { placeItems } from "#lib/components/ui/bar-glass/place.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconExitFullScreenLinear,
    IconFullScreenLinear,
    IconPause,
    IconPlay,
    IconReopen,
    IconSound,
    IconSoundOff,
  } from "#lib/icons.js";
  import type { ServedFile } from "#lib/platform/hub-file.js";
  import { reveal } from "#lib/platform/motion/curves.svelte.js";
  import { track } from "#lib/platform/track.js";
  import MediaButton from "./MediaButton.svelte";
  import "./media-elements";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import type { PlayerElement } from "./media-elements";
  import { mediaProblem } from "./media-problem";

  let {
    source,
    name,
    kind,
    capped = false,
    rest = "start",
  }: {
    /** Its address, and the read that asks why it failed. */
    source: ServedFile;
    /** What it is called where it fails: its file's name. */
    name: string;
    kind: "video" | "audio";
    /** A clip no taller than a task output's (`c-task-output-video-h`), its width following. */
    capped?: boolean;
    /**
     * The frame a clip stands on until it plays: its first, or its last
     * (an ask card's cut, whose choice is where it ends). Played, it runs
     * from its start either way.
     */
    rest?: "start" | "end";
  } = $props();

  /** Its address: a source made again for the same file is the same file. */
  const href = $derived(source.href);

  /** The clip's own size, once its metadata says it. */
  let shape = $state<{ w: number; h: number } | null>(null);
  $effect(() => {
    track(href);
    shape = null;
  });
  /** How far before its end a clip resting on its last frame stands. */
  const LAST_FRAME_S = 0.05;
  /**
   * Reads the clip's own size off its metadata, and stands it on its
   * resting frame; a clip resting on its last frame plays from its start.
   */
  const readsShape: Attachment<HTMLVideoElement> = (clip) => {
    const atRest = () =>
      rest === "end" &&
      Number.isFinite(clip.duration) &&
      clip.currentTime >= clip.duration - LAST_FRAME_S * 2;
    const read = on(clip, "loadedmetadata", () => {
      const { videoWidth: w, videoHeight: h } = clip;
      shape = w > 0 && h > 0 ? { w, h } : null;
      if (rest === "end" && clip.paused && Number.isFinite(clip.duration)) {
        clip.currentTime = Math.max(0, clip.duration - LAST_FRAME_S);
      }
    });
    const played = on(clip, "play", () => {
      if (atRest()) {
        clip.currentTime = 0;
      }
    });
    return () => {
      read();
      played();
    };
  };
  /**
   * The frame's box: the clip's shape, as wide as the clip, its room or (capped)
   * the cap's height at that shape allow, whichever is least; 16:9 at its
   * room's width before the metadata comes.
   */
  const frame = $derived.by(() => {
    if (!shape) {
      return { ratio: "16 / 9", width: "100%" };
    }
    const { w, h } = shape;
    const limits = ["100%", `${w}px`];
    if (capped) {
      limits.push(`calc(calc(var(--spacing) * 96) * ${w} / ${h})`);
    }
    return { ratio: `${w} / ${h}`, width: `min(${limits.join(", ")})` };
  });

  let problem = $state<string | null>(null);
  $effect(() => {
    // A new file is tried fresh.
    track(href);
    problem = null;
  });

  /** The element's own error event, held as an attachment: no press on it. */
  const whenFailed: Attachment<HTMLMediaElement> = (node) =>
    on(node, "error", async () => {
      const at = href;
      const words = await mediaProblem(source, name);
      if (at === href) {
        problem = words;
      }
    });

  /** The player's state its controls' names and symbols follow. */
  let now = $state({
    paused: true,
    ended: false,
    muted: false,
    fullScreen: false,
  });

  /** Follows the player's store, from the moment it holds one. */
  const follows: Attachment<PlayerElement> = ({ store }) => {
    if (!store) {
      return;
    }
    const read = () => {
      const { paused, ended, muted, isFullscreen } = store;
      const fullScreen = Boolean(isFullscreen);
      // The store speaks on every tick of the clock: only a change of these is news.
      if (
        paused !== now.paused ||
        ended !== now.ended ||
        muted !== now.muted ||
        fullScreen !== now.fullScreen
      ) {
        now = { paused, ended, muted, fullScreen };
      }
    };
    read();
    return store.subscribe(read);
  };

  const play = $derived.by(() => {
    if (!now.paused) {
      return { label: madeWords.pause, icon: IconPause };
    }
    return now.ended
      ? { label: madeWords.playAgain, icon: IconReopen }
      : { label: madeWords.play, icon: IconPlay };
  });
  const sound = $derived(
    now.muted
      ? { label: madeWords.unmute, icon: IconSoundOff }
      : { label: madeWords.mute, icon: IconSound }
  );
  const screen = $derived(
    now.fullScreen
      ? { label: madeWords.exitFullScreen, icon: IconExitFullScreenLinear }
      : { label: madeWords.fullScreen, icon: IconFullScreenLinear }
  );

  /** The row's capsule, a panel on the ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

{#snippet scrubber()}
  <!-- The scrubber: its thumb (the library's, which takes the focus and
       the keys) shows where it is taken; its track thickens under the
       pointer, focus or a drag. A drag draws the fill to the pointer. -->
  <media-time-slider
    class="group/scrub relative mx-space-2 coarse:mx-space-6 hit-gap-x-space-8 flex h-row-compact min-w-0 flex-1 items-center"
    label={madeWords.position}
  >
    <media-slider-track
      class="relative block h-1 w-full overflow-clip rounded-pill bg-ui-2 transition-[height] duration-(--duration-fast) ease-out group-data-interactive/scrub:h-1.5"
    >
      <media-slider-buffer
        class="absolute inset-y-0 start-0 block w-(--media-slider-buffer,0%) bg-tx-2"
      ></media-slider-buffer>
      <media-slider-fill
        class="absolute inset-y-0 start-0 block w-(--media-slider-fill,0%) bg-tx group-data-dragging/scrub:w-(--media-slider-pointer,0%)"
      ></media-slider-fill>
    </media-slider-track>
    <media-slider-thumb
      class="absolute start-(--media-slider-fill,0%) top-1/2 block size-3 -translate-x-1/2 rtl:translate-x-1/2 -translate-y-1/2 touch-hit rounded-full bg-tx opacity-0 transition-opacity duration-(--duration-fast) ease-out group-data-interactive/scrub:opacity-100 group-data-dragging/scrub:start-(--media-slider-pointer,0%) coarse:opacity-100 focus-visible:opacity-100"
    ></media-slider-thumb>
  </media-time-slider>
{/snippet}

{#snippet time()}
  <media-time-group
    class={[
      "inline-flex flex-none items-center gap-space-1 pe-space-2 type-meta num whitespace-nowrap",
      // Over a picture the glass lets its light through: the time holds its contrast in the strong ink.
      kind === "video" ? "text-tx" : "text-tx-2",
    ]}
  >
    <media-time type="current"></media-time>
    <media-time-separator></media-time-separator>
    <media-time type="duration"></media-time>
  </media-time-group>
{/snippet}

{#snippet controls()}
  <MediaButton
    element="media-play-button"
    icon={play.icon}
    label={play.label}
  />
  {@render scrubber()}
  {@render time()}
  <MediaButton
    element="media-mute-button"
    icon={sound.icon}
    label={sound.label}
  />
{/snippet}

{#if problem}
  <p class="m-0 type-meta text-red wrap-anywhere">{problem}</p>
{:else if kind === "video"}
  <video-player class="contents" {@attach follows}>
    <!-- The frame: the clip's shape and width (`frame`), a picture's well
         (ui/well, flush), its edge the edge rule's ring round the picture. -->
    <media-container
      class={wellVariants({
        flush: true,
        class:
          "group/clip relative block aspect-(--clip-ratio) w-(--clip-w) max-w-full",
      })}
      style:--clip-ratio={frame.ratio}
      style:--clip-w={frame.width}
      in:reveal
    >
      <!-- svelte-ignore a11y_media_has_caption: a file carries no caption track; the file is what there is -->
      <!-- biome-ignore lint/a11y/useMediaCaption: a file carries no caption track; the file is what there is -->
      <video
        class="block size-full object-cover"
        playsinline
        preload="metadata"
        src={href}
        {@attach whenFailed}
        {@attach readsShape}
      ></video>
      <!-- A press on the picture plays or pauses it; a finger's tap shows the controls instead (the library's). -->
      <media-gesture type="tap" action="togglePaused" pointer="mouse"
      ></media-gesture>
      <media-controls class="contents">
        <!-- Shown while paused or while the pointer moves over the clip,
             and while a control holds the keyboard's focus. -->
        <media-controls-content
          class="pointer-events-none absolute inset-x-space-2 bottom-space-2 block opacity-0 invisible transition-fade-hide data-visible:visible data-visible:opacity-100 data-visible:transition-fade-show has-focus-visible:visible has-focus-visible:opacity-100"
        >
          <div class="pointer-events-auto">
            <BarGlass form="group">
              {@render controls()}
              <MediaButton
                element="media-fullscreen-button"
                icon={screen.icon}
                label={screen.label}
              />
            </BarGlass>
          </div>
        </media-controls-content>
      </media-controls>
    </media-container>
  </video-player>
{:else}
  <audio-player class="contents" {@attach follows}>
    <!-- The row: a raised capsule its items stand concentric in, as a
         glass's do (design.css `glass-row`), each marked by where it
         stands (placeItems). Its pad and pill corner said again as classes
         so they take the panel look's place in the merge. -->
    <media-container
      class={elevatedVariants({
        look: "panel",
        class: "glass-row rounded-pill p-glass-pad h-control-md w-full min-w-0",
      })}
      data-level={panelLevel}
      data-glass
      {@attach placeItems}
      in:reveal
    >
      <!-- biome-ignore lint/a11y/useMediaCaption: a file carries no caption track; the file is what there is -->
      <audio preload="metadata" src={href} {@attach whenFailed}></audio>
      {@render controls()}
    </media-container>
  </audio-player>
{/if}
