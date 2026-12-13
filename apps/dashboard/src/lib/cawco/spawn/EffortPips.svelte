<script lang="ts">
  /**
   * The chip lives inside the fill so the level and its filled track read as
   * one object, and the fill's right end is the value. The chip snaps to the
   * level nearest the pointer; its centre sits at kw/2 + f * (width - kw).
   */
  import type { EffortLevel } from "@cawco/core/harness/kinds";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { untrack } from "svelte";
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";

  let {
    efforts,
    value,
    onchange,
    oncommit,
    embedded = false,
  }: {
    efforts: EffortLevel[];
    /** The level the slider sits on; the owner decides what "untouched" shows. */
    value: EffortLevel | null;
    onchange: (level: EffortLevel) => void;
    oncommit?: (level: EffortLevel) => void;
    embedded?: boolean;
  } = $props();

  /** The chip's width and the track's: read as each mounts, and a change in the next frame (frameSize). */
  let knobWidth = $state(0);
  const measureKnob = frameSize(
    (node: HTMLElement) => node.offsetWidth,
    (width) => {
      knobWidth = width;
    }
  );
  let trackWidth = $state(0);
  const measureTrack = frameSize(
    (node: HTMLElement) => node.clientWidth,
    (width) => {
      trackWidth = width;
    }
  );
  /** Transitions wait for the chip's first measurement, so nothing slides in from zero. */
  let ready = $state(false);
  $effect(() => {
    if (knobWidth && !ready) {
      const frame = requestAnimationFrame(() => {
        ready = true;
      });
      return () => cancelAnimationFrame(frame);
    }
  });
  let draft = $state<EffortLevel | null>(null);
  const displayed = $derived(draft ?? value);
  const kw = $derived(knobWidth + 4);

  const n = $derived(efforts.length);
  /**
   * The level's step, or -1 while none is chosen and the model's default
   * isn't known: the start then sends no effort, and the track stands
   * empty, no step lit and no chip on any level, since none is the one it
   * runs at. The chip above says Default; a press on the track picks a level.
   */
  const effortIdx = $derived(
    displayed === null ? -1 : efforts.indexOf(displayed)
  );
  const unset = $derived(effortIdx < 0);
  /** Where the chip stands: on its level, or at the start while unset. */
  const knobIdx = $derived(Math.max(0, effortIdx));
  const frac = (i: number) => (n > 1 ? i / (n - 1) : 0);
  /** The chip sits on a level (or the start, unset); the pointer picks the nearest one. */
  const p = $derived(frac(knobIdx));
  let hover = $state(false);
  let drag = $state(false);
  /** Keyboard focus only; a pointer or an opening popover focusing the input is not shown. */
  let focused = $state(false);
  /** Offset from the pointer to the chip's centre at grab, so a drag moves it from there. */
  let grab = 0;
  const active = $derived(hover || drag || focused);
  /**
   * The level the bars last rested on, so a move fills the bars between there
   * and the new level in order (or drains them from the top down), rather than
   * every bar switching at once.
   */
  let restedOn = $state(-1);
  let cameFrom = $state(-1);
  $effect.pre(() => {
    const next = effortIdx;
    untrack(() => {
      if (next !== restedOn) {
        cameFrom = restedOn;
        restedOn = next;
      }
    });
  });
  /** A bar's place in the move, counted from the bar it starts at (each a --duration-step on); bars that do not change wait for nothing. */
  const barStep = (i: number) => {
    if (effortIdx > cameFrom && i > cameFrom && i <= effortIdx) {
      return i - cameFrom - 1;
    }
    if (effortIdx < cameFrom && i > effortIdx && i <= cameFrom) {
      return cameFrom - i;
    }
    return 0;
  };
  const capital = (word: string) =>
    word.charAt(0).toUpperCase() + word.slice(1);
  /** Gap kept between the chip's edge and the next stop marker. */
  const PIP_CLEARANCE = 10;
  /** A stop shows only where it lands in the empty track, clear of the chip; every one while the track stands empty. */
  const pips = $derived(
    efforts.map((_, i) => {
      const dist = (i - knobIdx) * (Math.max(1, trackWidth - kw) * frac(1));
      return { frac: frac(i), on: unset || dist >= kw / 2 + PIP_CLEARANCE };
    })
  );
  const label = $derived(
    unset ? spawnWords.effort.default : efforts[effortIdx]
  );
  function change(level: EffortLevel) {
    if (oncommit) {
      draft = level;
    } else {
      onchange(level);
    }
  }
  /** Keys that step a range; from unset, End takes the top level and any other the first. */
  const STEP_KEYS = new Set([
    "ArrowRight",
    "ArrowLeft",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "PageUp",
    "PageDown",
  ]);
  /** From unset, a step key picks a level: the range alone would skip Low or not move. */
  function stepFromUnset(event: KeyboardEvent) {
    if (!(unset && n && STEP_KEYS.has(event.key))) {
      return;
    }
    event.preventDefault();
    change(event.key === "End" ? efforts[n - 1] : efforts[0]);
    commit();
  }
  function commit() {
    if (draft !== null) {
      oncommit?.(draft);
      draft = null;
    }
  }

  /** The pointer's x inside the track, and the rail the chip's centre travels. */
  function locate(event: PointerEvent & { currentTarget: HTMLElement }) {
    const el = event.currentTarget;
    const x = event.clientX - el.getBoundingClientRect().left - el.clientLeft;
    return { x, rail: Math.max(1, el.clientWidth - kw) };
  }
  const clamp01 = (f: number) => Math.min(1, Math.max(0, f));
  /** The chip's centre sits at kw/2 + f * rail. */
  function fracAt(x: number, rail: number) {
    return clamp01((x - kw / 2) / rail);
  }
  const levelOf = (f: number) => Math.round(f * (n - 1));
  function down(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (!n || (event.pointerType === "mouse" && event.button !== 0)) {
      return;
    }
    event.preventDefault();
    const { x, rail } = locate(event);
    const centre = kw / 2 + p * rail;
    const onKnob = Math.abs(x - centre) <= kw / 2;
    grab = onKnob ? centre - x : 0;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a nicety; the move handler still tracks the pointer.
    }
    drag = true;
    hover = false;
    change(efforts[levelOf(fracAt(x + grab, rail))]);
  }
  function move(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (!n) {
      return;
    }
    if (drag) {
      const { x, rail } = locate(event);
      const level = efforts[levelOf(fracAt(x + grab, rail))];
      if (level !== displayed) {
        change(level);
      }
      return;
    }
    hover = true;
  }
  function up() {
    commit();
    drag = false;
    hover = false;
  }
  function leave() {
    if (!drag) {
      hover = false;
    }
  }
</script>

<!-- Nothing here clips: the track's touch area stands outside its box
     (DESIGN.md, The 44 Touch Rule), and a clip round it would take the press
     away with the drawing. The fill and pips clip in their own layer. -->
<div
  class={embedded ? "relative grid" : wellVariants({ class: "relative grid" })}
  data-embedded={embedded || undefined}
>
  <div
    class="col-start-1 row-start-1 grid content-box-start transition-[opacity] duration-(--duration-slow) ease-out"
    style:opacity={n ? 1 : 0.55}
    style:pointer-events={n ? "auto" : "none"}
  >
    <div
      data-slot="track"
      data-focus={focused || undefined}
      data-ready={ready || undefined}
      class={[
        wellVariants({
          flush: true,
          class:
            "group hitbox pointer-coarse:hitbox:touch-area hit-edge-hair relative h-control-sm max-phone:h-9.5 cursor-ew-resize touch-none rounded-sm transition-control-ring select-none not-data-ready:transition-none data-focus:outline-solid data-focus:outline-2 data-focus:outline-accent data-focus:-outline-offset-2",
        }),
      ]}
      onpointercancel={() => {
        draft = null;
        drag = false;
        hover = false;
      }}
      onpointerdown={down}
      onpointerleave={leave}
      onpointermove={move}
      onpointerup={up}
      role="presentation"
      style:--kw={`${kw}px`}
      {@attach measureTrack}
    >
      <div
        data-slot="clip"
        class="pointer-events-none absolute inset-0 overflow-hidden rounded-sm"
      >
        <div
          data-slot="fill"
          class="pointer-events-none absolute top-0 bottom-0 left-0 flex items-center justify-end rounded-sm ground-below p-space-1 transition-[opacity] duration-(--duration-fast) ease-out data-unset:opacity-0 motion-safe:transition-[width,opacity] motion-safe:duration-(--ns-fill-ms) motion-safe:ease-in-out group-not-data-ready:transition-none"
          data-unset={unset || undefined}
          style:width={`calc(var(--kw) + ${p} * (100% - var(--kw)))`}
        >
          <div
            data-slot="knob"
            class={[
              "grid h-full shrink-0 place-items-center rounded-sm ground-above px-space-2 type-label leading-none text-tx-2 capitalize num transition-[color,opacity] pointer-events-none duration-(--duration-fast) ease-out whitespace-nowrap group-not-data-ready:transition-none data-active:text-tx",
              edgeVariants({ rise: "flow" }),
            ]}
            data-active={active || undefined}
            style:--bars={n}
            style:opacity={n ? 1 : 0.7}
            {@attach measureKnob}
          >
            <!-- The chip is as wide as its longest label so the rail never moves.
               The ghost holds that width; the icon and the label sit together,
               centred in it, so a short label leaves no gap beside it. -->
            <span
              data-slot="ghost"
              aria-hidden="true"
              class="invisible col-start-1 row-start-1 grid justify-items-start ps-(--ps)"
              style:--ps={"calc(var(--bars) * var(--spacing-space-1) - var(--spacing-space-1) + var(--spacing-space-1))"}
            >
              {#each efforts as level (level)}
                <span class="col-start-1 row-start-1">{level}</span>
              {/each}
              <span class="col-start-1 row-start-1 normal-case"
                >{spawnWords.effort.default}</span
              >
            </span>
            <span
              class="mark-line col-start-1 row-start-1 flex items-center gap-space-1"
            >
              {#if n}
                <!-- One bar per level, all the same size on whole pixels; the lit
                   ones say where the level sits. -->
                <svg
                  aria-hidden="true"
                  class="block flex-none"
                  height="10"
                  viewBox={`0 0 ${n * 4 - 2} 10`}
                  width={n * 4 - 2}
                >
                  {#each efforts as level, i (level)}
                    <rect
                      class="fill-tx opacity-22"
                      height="10"
                      rx="1"
                      width="2"
                      x={i * 4}
                    />
                    <rect
                      data-slot="bar-fill"
                      class="origin-bottom transform-(--t) transform-fill fill-tx motion-safe:transition-[transform] motion-safe:delay-(--delay) motion-safe:duration-(--duration-base) motion-safe:ease-out group-not-data-ready:transition-none"
                      height="10"
                      rx="1"
                      style:--delay={staggered(barStep(i))}
                      style:--t={i <= effortIdx ? "scaleY(1)" : "scaleY(0)"}
                      width="2"
                      x={i * 4}
                    />
                  {/each}
                </svg>
              {/if}
              {#if n}
                <!-- The word morphs letter by letter into the next. The chip is as wide
                   as its longest label, so the word never leaves it. -->
                <span class="whitespace-nowrap normal-case"
                  ><MorphText text={capital(label)} /></span
                >
              {:else}
                <span class="whitespace-nowrap normal-case">{label}</span>
              {/if}
            </span>
          </div>
        </div>
        {#each pips as pip, i (i)}
          <span
            data-slot="pip"
            class="pointer-events-none absolute top-1/2 size-space-1 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-tx transition-[opacity] duration-(--duration-fast) ease-out group-not-data-ready:transition-none motion-safe:transition-[left,opacity] motion-safe:duration-(--pip-durs) motion-safe:ease-(--pip-eases)"
            style:--pip-durs="var(--duration-base), var(--duration-fast)"
            style:--pip-eases="var(--ease-in-out), var(--ease-out)"
            style:left={`calc(var(--kw) / 2 + ${pip.frac} * (100% - var(--kw)))`}
            style:opacity={pip.on ? 0.3 : 0}
          ></span>
        {/each}
      </div>
      <input
        aria-label={spawnWords.effort.name}
        aria-valuetext={label}
        class="pointer-events-none absolute inset-0 m-0 h-full w-full opacity-0"
        disabled={!n}
        max={Math.max(0, n - 1)}
        min="0"
        onblur={() => {
          focused = false;
        }}
        onchange={commit}
        onfocus={(event) => {
          focused = event.currentTarget.matches(":focus-visible");
        }}
        onkeydown={stepFromUnset}
        oninput={(event) => change(efforts[Number(event.currentTarget.value)])}
        step="1"
        type="range"
        value={knobIdx}
      />
    </div>
    <!-- Each step's level, named under it, as the ruler names its marks:
         centred where the chip's centre stands on that step. The range
         input says the level to a reader, so these are drawing alone. -->
    {#if n > 1}
      <div
        aria-hidden="true"
        class="relative mt-space-1 h-lh type-meta whitespace-nowrap"
        data-slot="step-labels"
        style:--kw={`${kw}px`}
      >
        {#each efforts as level, i (level)}
          <span
            class="absolute top-0 -translate-x-1/2 text-tx-2 transition-[color] duration-(--duration-fast) ease-out data-on:text-tx rtl:translate-x-1/2"
            data-on={i === effortIdx || undefined}
            style:left={`calc(var(--kw) / 2 + ${frac(i)} * (100% - var(--kw)))`}
            >{capital(level)}</span
          >
        {/each}
      </div>
    {/if}
  </div>
</div>
