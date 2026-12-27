<!--
  Stories of a design graph's build drawn at one width, live: one document
  of the build (core stage-build.ts `builtUrl`), which mounts them with no
  code but its own. Its window is as wide as they lay out and as tall as
  that width's screen, so what they lay out against it answers as in the
  app's window, and once they say they stand bigger, as big as they
  say, so all of them is drawn; the box round it shows
  the part they draw on, 1 CSS px per px, their crop's where they name one
  (core stage.ts `StoryCrop`).

  It loads on its turn among the page's frames (embed-boot.svelte.ts), and
  once booted stays until the page is left. The box holds the shape it is
  known by (`known`) from its first paint, under its skeleton: a remembered
  size fills that wait alone. Its stories are shown once their page says the
  shape they rest at (core `EMBED_STANDS`), at once where that is the size
  remembered, so the box takes it before they show; its page says where an
  entrance ends, never what it passes through, so one plays in view and
  moves nothing. At rest the box is exactly as big as they say, smaller or
  larger than what was remembered, and follows them from then on. Its
  address names its stories' keys: one built anew loads beside
  the drawing that stands, which stays until the new one has drawn.

  A story that answers its design's pick (core `STORY_ANSWER`) is heard
  where the view takes answers (`onanswer`), from the frame that stands drawn
  at the newest address alone, with whether the browser says the person
  pressed in it (platform/frame-press.ts): its code is the agent's.
-->
<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import {
    type FrameSays,
    framePlaceName,
    pageSaid,
  } from "@cawco/core/page-wire";
  import type { ReservedShape } from "@cawco/core/reserved-shape";
  import {
    CANVAS_EMBED_FAILED,
    CANVAS_EMBED_PLAYING,
    CANVAS_EMBED_SIZE,
    type EmbedShape,
    type EmbedStands,
    type Scheme,
    STORY_ANSWER,
    screenHeight,
  } from "@cawco/core/stage";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { waitWords } from "@cawco/core/words/waits";
  import { SvelteMap } from "svelte/reactivity";
  import embedBones from "#lib/components/ui/skeleton/bones/decisions-embed.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { reveal, revealOn } from "#lib/platform/arrives.js";
  import { pressedIn } from "#lib/platform/frame-press.js";
  import { track } from "#lib/platform/track.js";
  import { downIn } from "../../preview/frame-down";
  import EmbedFault from "./EmbedFault.svelte";
  import { DRAW_MS, EmbedBoot, UNSHOWN } from "./embed-boot.svelte.js";
  import type { AnswerHeard } from "./page.svelte.js";

  let {
    address,
    artifact,
    bare = false,
    known,
    least,
    name,
    onacross,
    onanswer,
    ondrawn,
    onrest,
    scheme,
    width,
  }: {
    /** Its page's address, which names its stories, their keys, the width and the args a direction sets. */
    address: string;
    /** The design's artifact id. */
    artifact: string;
    /** No edge is drawn round it. */
    bare?: boolean | undefined;
    /** The shape it reserves until it says its own at rest (core `reservedShape`); null where none was ever drawn. */
    known: ReservedShape | null;
    /** The width the view names, px: its picture is no narrower. */
    least: number | null;
    /** What the page calls it. */
    name: string;
    /** Hears its picture's width, px; null until any is known. */
    onacross: (across: number | null) => void;
    /** Hears its story answer its design's pick, and whether the person pressed there; none where the view takes no answer. */
    onanswer?: AnswerHeard | undefined;
    /** Hears whether its stories stand drawn. */
    ondrawn?: ((drawn: boolean) => void) | undefined;
    /** Hears its stories' shape at rest. */
    onrest: (shape: EmbedShape) => void;
    /** The scheme the view draws in: its stories' too. */
    scheme: Scheme;
    /** Its window's width, px: the one its stories lay out at. */
    width: number;
  } = $props();

  /** The box its frame and its wait stand in: where its picture is on the page. */
  let box = $state<HTMLDivElement>();
  /** The size its box stands at: its height as CSS writes it, its width, px. */
  interface Stood {
    tall: string;
    w: number | null;
  }
  /** The frame that stands drawn, and the size its box stands at for it. */
  let drawn = $state.raw<({ at: string; boot: number } & Stood) | null>(null);
  /** The last boot whose page said a shape: it has drawn, shown or not. */
  let spoke = $state<number | null>(null);
  /** How big each frame's stories last said they stand, px, by its boot: their window is as big, where their screen is not. */
  const sizes = new SvelteMap<number, EmbedShape>();

  const boot = new EmbedBoot({
    address: () => ({ at: address }),
    alone: false,
    late: () => decisionsWords.previewLate(DRAW_MS / 1000),
    place: () => box,
    shown: () => spoke === boot.boot,
  });

  /** The known shape's height as CSS writes it: its stories one under another. */
  const knownTall = $derived(
    known &&
      `calc(${known.parts.reduce((all, part) => all + part.h, 0)}px + ${known.parts.length - 1} * var(--spacing-items))`
  );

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

  /** The boot whose shape at rest was last heard: said once a boot, as it comes to rest. */
  let rested: number | null = null;

  /** Whether `said` is the size its box is known by: its stories one under another are read as one where it knows several, so only one alone is compared. */
  const remembered = ({ h, w }: EmbedShape): boolean =>
    known?.parts.length === 1 && known.parts[0]?.h === h && known.w === w;

  /**
   * The size the box stands at once its page says shape `said`, `was` where
   * it stood for it: exactly that, but where they can't tell yet that they
   * rest there (out of view, still laying themselves out). Until they can,
   * the size a browser like this one remembers is the better word; one
   * another remembers may be too small for them, and nothing is cut.
   */
  const stoodAt = (
    { h, w }: EmbedShape,
    stands: EmbedStands,
    was: Stood | null
  ): Stood => {
    const before =
      was ??
      (known && knownTall !== null ? { tall: knownTall, w: known.w } : null);
    if (!before || (stands !== "mounted" && stands !== "arriving")) {
      return { tall: `${h}px`, w };
    }
    return was || known?.own
      ? before
      : {
          tall: `max(${before.tall}, ${h}px)`,
          w: w === null ? before.w : Math.max(w, before.w ?? 0),
        };
  };

  /** Its story answered `value` in frame `from`, heard where it stands drawn as the design's newest: told on once the press is known, while it still does. */
  const answered = async (
    value: string,
    event: MessageEvent,
    from: number,
    el: HTMLIFrameElement
  ) => {
    if (!(onanswer && from === boot.boot && from === drawn?.boot)) {
      return;
    }
    const pressed = await pressedIn(el, event);
    if (from === boot.boot && elements.get(from) === el) {
      onanswer?.(value, pressed);
    }
  };

  /** What the newest frame says while it shows nothing: why it can't, or that its play is on its way; whether it said either. */
  const unshown = (said: ReturnType<typeof pageSaid>): boolean => {
    if (said?.type === CANVAS_EMBED_FAILED) {
      drawn = null;
      boot.fail(said.why);
      return true;
    }
    if (said?.type === CANVAS_EMBED_PLAYING) {
      // Its cover stays until the play has landed, which waits on its box in view: the next frame's boot doesn't.
      boot.booted();
      return true;
    }
    return false;
  };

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
    if (newest && unshown(said)) {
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
    const { height: h, width: w, stands = "moved" } = said;
    sizes.set(from, { h, w });
    if (newest && spoke !== from) {
      spoke = from;
      boot.booted();
    }
    const was = drawn?.boot === from ? drawn : null;
    if (was === null) {
      if (stands === "mounted" && !remembered({ h, w })) {
        return;
      }
      unveils = drawn === null;
    }
    drawn = { at: src, boot: from, ...stoodAt({ h, w }, stands, was) };
    // Never dropped as its frame's element is let go: that runs again with each new `drawn`, and the window fell back to its screen with it.
    for (const gone of [...sizes.keys()].filter((one) => one < from)) {
      sizes.delete(gone);
    }
    if (stands === "rest" && rested !== from) {
      rested = from;
      onrest({ h, w });
    }
  };
  $effect(() => {
    const hear = (event: MessageEvent) => {
      for (const [from, el] of elements) {
        if (event.source === el.contentWindow) {
          const said = pageSaid(event.data);
          if (said?.type === STORY_ANSWER) {
            detach(answered(said.value, event, from, el), "hear an answer");
          } else {
            heard(event, from, el);
          }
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

  /** Its picture's height; null for one never drawn, which holds the kit picture's 16:10. */
  const tall = $derived(drawn === null ? knownTall : drawn.tall);
  /** Its picture's width, px; null for one never drawn, which takes its well's. */
  const across = $derived.by(() => {
    const own = drawn === null ? known?.w : drawn.w;
    return own === undefined || own === null
      ? least
      : Math.max(own, least ?? 0);
  });
  $effect(() => {
    onacross(across);
  });
  const isDrawn = $derived(drawn !== null);
  $effect(() => {
    ondrawn?.(isDrawn);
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
    drawn && !bare && "edge-over",
  ]}
  data-cawco-embed-place={artifact}
  style:block-size={tall}
  style:inline-size={across === null ? undefined : `${across}px`}
>
  {#if !boot.stopped}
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
        style:block-size={`${Math.max(screenHeight(width), sizes.get(one.boot)?.h ?? 0)}px`}
        style:inline-size={`${Math.max(width, sizes.get(one.boot)?.w ?? 0)}px`}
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
            revealOn(node, "in");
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
  {#if boot.fault}
    <!-- Over the frame too: a server still down stands while its page loads again. -->
    <div class="absolute inset-0 ground-here">
      <EmbedFault {name} fault={boot.fault} onretry={() => boot.again()} />
    </div>
  {/if}
</div>
