<!--
  Stories of a design graph's build drawn at one width, live: one document
  of the build (core stage-build.ts `builtUrl`), which mounts them with no
  code but its own. Its window is as wide as they lay out and as tall as
  that width's screen, or as they stand where that is taller, so what they
  lay out against it answers as in the app's window; the box round it shows
  the part they draw on, 1 CSS px per px, their crop's where they name one
  (core stage.ts `StoryCrop`).

  It loads on its turn among the page's frames (embed-boot.svelte.ts), and
  once booted stays until the page is left. It is shown as soon as its page
  says its stories have mounted and laid out with their fonts; an entrance
  plays in view. The box holds the shape it is known by (`known`) from its
  first paint, under its skeleton, and through that entrance, so nothing on
  the page moves; at rest it is as big as they say, and follows them from
  then on. Its address names its stories' keys: one built anew loads beside
  the drawing that stands, which stays until the new one has drawn.
-->
<script lang="ts">
  import {
    type FrameSays,
    framePlaceName,
    pageSaid,
  } from "@cawco/core/page-wire";
  import type { ReservedShape } from "@cawco/core/reserved-shape";
  import {
    CANVAS_EMBED_FAILED,
    CANVAS_EMBED_SIZE,
    type EmbedShape,
    type EmbedStands,
    type Scheme,
    screenHeight,
  } from "@cawco/core/stage";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { waitWords } from "@cawco/core/words/waits";
  import embedBones from "#lib/components/ui/skeleton/bones/decisions-embed.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { reveal, revealHere } from "#lib/platform/motion/curves.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { downIn } from "../../preview/frame-down";
  import EmbedFault from "./EmbedFault.svelte";
  import { DRAW_MS, EmbedBoot, UNSHOWN } from "./embed-boot.svelte.js";

  /** How it stands, for the Preview that holds it. */
  export interface StoryStanding {
    /** Its picture's width, px; null until any is known. */
    across: number | null;
    /** What it waits on: its turn, or its page; null once it stands or can't. */
    waits: "opening" | "turn" | null;
  }

  let {
    address,
    artifact,
    known,
    least,
    name,
    onrest,
    onstanding,
    scheme,
    width,
  }: {
    /** Its page's address, which names its stories, their keys, the width and the args a direction sets. */
    address: string;
    /** The design's artifact id. */
    artifact: string;
    /** The shape it reserves until it says its own at rest (core `reservedShape`); null where none was ever drawn. */
    known: ReservedShape | null;
    /** The width the view names, px: its picture is no narrower. */
    least: number | null;
    /** What the page calls it. */
    name: string;
    /** Hears its stories' shape at rest. */
    onrest: (shape: EmbedShape) => void;
    onstanding: (now: StoryStanding) => void;
    /** The scheme the view draws in: its stories' too. */
    scheme: Scheme;
    /** Its window's width, px: the one its stories lay out at. */
    width: number;
  } = $props();

  /** The box its frame and its wait stand in: where its picture is on the page. */
  let box = $state<HTMLDivElement>();
  /** The frame that stands drawn, and its shape as its page last said it. */
  let drawn = $state.raw<
    | ({ at: string; boot: number; stands: EmbedStands | null } & EmbedShape)
    | null
  >(null);

  const boot = new EmbedBoot({
    address: () => ({ at: address }),
    alone: false,
    late: () => decisionsWords.previewLate(DRAW_MS / 1000),
    place: () => box,
    shown: () => drawn?.boot === boot.boot,
  });

  /** The frames it holds: the one that stands, and the one loading beside it, or in its place. */
  const frames = $derived(
    [drawn, boot.now].filter(
      (one, index, all) =>
        one !== null &&
        all.findIndex((other) => other?.boot === one.boot) === index
    ) as { at: string; boot: number }[]
  );
  /** Each frame's element, by its boot. */
  const elements = new Map<number, HTMLIFrameElement>();
  /** The next frame to stand takes its skeleton's place, so it comes in the skeleton's reveal; one that takes another's stands at once. */
  let unveils = true;

  /** The page's words from frame `from`. */
  const heard = (event: MessageEvent, from: number, el: HTMLIFrameElement) => {
    const newest = from === boot.boot;
    if (newest) {
      boot.heard();
      const down = downIn(event, el);
      if (down) {
        drawn = null;
        boot.down(down);
        return;
      }
    }
    const said = pageSaid(event.data);
    if (said?.type === CANVAS_EMBED_FAILED && newest) {
      drawn = null;
      boot.fail(said.why);
      return;
    }
    const src = newest ? boot.now?.at : drawn?.at;
    if (
      said?.type !== CANVAS_EMBED_SIZE ||
      src === undefined ||
      !(newest || from === drawn?.boot) ||
      boot.failed
    ) {
      return;
    }
    if (drawn?.boot !== from) {
      unveils = drawn === null;
      boot.booted();
    }
    const { height: h, width: w, stands = null } = said;
    drawn = { at: src, boot: from, h, w, stands };
    if (stands === "rest") {
      onrest({ h, w });
    }
  };
  $effect(() => {
    const hear = (event: MessageEvent) => {
      for (const [from, el] of elements) {
        if (event.source === el.contentWindow) {
          heard(event, from, el);
          return;
        }
      }
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  });

  // The page holding it turned to another scheme, or turned before its frame could hear.
  $effect(() => {
    const said = { type: "cawco:theme", theme: scheme } satisfies FrameSays;
    track(boot.loaded);
    for (const el of elements.values()) {
      el.contentWindow?.postMessage(said, "*");
    }
  });

  /** The known shape's height as CSS writes it: its stories one under another. */
  const knownTall = $derived(
    known &&
      `calc(${known.parts.reduce((all, part) => all + part.h, 0)}px + ${known.parts.length - 1} * var(--spacing-items))`
  );
  /** It holds the shape it is known by: until it stands, and while its entrance plays. */
  const reserves = $derived(
    known !== null && (drawn === null || drawn.stands === "arriving")
  );
  /** Its picture's height; null for one never drawn, which holds the kit picture's 16:10. */
  const tall = $derived(
    reserves || drawn === null ? knownTall : `${drawn.h}px`
  );
  /** Its picture's width, px; null for one never drawn, which takes its well's. */
  const across = $derived.by(() => {
    const own = reserves || drawn === null ? known?.w : drawn.w;
    return own === undefined || own === null
      ? least
      : Math.max(own, least ?? 0);
  });
  /** Its window's height: its screen's, or its picture's where that is taller. */
  const screen = $derived(
    tall === null
      ? `${screenHeight(width)}px`
      : `max(${screenHeight(width)}px, ${tall})`
  );

  const waits = $derived.by(() => {
    if (drawn !== null || boot.failed) {
      return null;
    }
    return boot.turn === "waiting" ? "turn" : "opening";
  });
  $effect(() => {
    onstanding({ across, waits });
  });
</script>

{#snippet bones(place: string, size?: { h: string; w?: string })}
  <div class={place} style:block-size={size?.h} style:inline-size={size?.w}>
    <SkeletonOf
      label={waitWords.preview}
      bones={embedBones}
      fill
      loading
      place="decisions:embed"
    />
  </div>
{/snippet}

<!-- Its edge is drawn over its frames (`edge-over`): they are positioned, so they paint over an outline of the box's own. -->
<div
  bind:this={box}
  class={[
    "relative overflow-clip fold-flat",
    across === null ? "w-full" : "flex-none",
    tall === null && "aspect-16/10",
    drawn && "edge-over",
  ]}
  data-cawco-embed-place={artifact}
  style:block-size={tall}
  style:inline-size={across === null ? undefined : `${across}px`}
>
  {#if boot.fault}
    <EmbedFault {name} fault={boot.fault} onretry={() => boot.again()} />
  {:else}
    {#each frames as one (one.boot)}
      {const shown = $derived(one.boot === drawn?.boot)}
      <!-- It loads the moment its turn starts (embed-turns.ts), never lazily: a lazy frame below the view stayed blank while it held one of the page's few boot places until its boot ran out, and every frame after it waited. -->
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: its load starts the clock its draw is waited on by. -->
      <!-- biome-ignore lint/security/useIframeSandbox: the design's build runs on its artifact's own origin, which is the boundary; a sandbox would take the forms, popups and downloads it is being tried with. -->
      <iframe
        class={[
          "absolute start-0 top-0 block border-0 ground-here",
          !shown && ["pointer-events-none", UNSHOWN],
        ]}
        data-cawco-artifact={artifact}
        data-drawn={shown || undefined}
        data-shape={shown ? "drawn" : "waiting"}
        data-slot="embed"
        data-turn={shown ? "booted" : boot.turn}
        onload={() => {
          if (one.boot === boot.boot) {
            boot.loaded = true;
          }
        }}
        name={framePlaceName({ theme: scheme })}
        src={one.at}
        style:block-size={screen}
        style:inline-size={`${width}px`}
        title={name}
        {@attach (node) => {
          elements.set(one.boot, node);
          return () => {
            elements.delete(one.boot);
          };
        }}
        {@attach (node) => {
          if (one.boot === drawn?.boot && unveils) {
            unveils = false;
            revealHere(node);
          }
        }}
      ></iframe>
    {/each}
    {#if drawn === null}
      <!-- Its bones at its picture's own shape as the media knows it, over the frame loading under them; they go in its reveal as it comes. -->
      <div class="absolute inset-0" data-slot="embed-wait" out:reveal>
        {#if known}
          <div class="flex flex-col items-start gap-items">
            {#each known.parts as part, at (at)}
              {@render bones(part.w === null ? "w-full" : "", {
                h: `${part.h}px`,
                w: part.w === null ? undefined : `${part.w}px`,
              })}
            {/each}
          </div>
        {:else}
          {@render bones("aspect-16/10 w-full")}
        {/if}
      </div>
    {/if}
  {/if}
</div>
