<script lang="ts">
  /**
   * The chip lives inside the fill so the level and its filled track read as
   * one object, and the fill's right end is the value: at rest the chip's
   * centre sits at kw/2 + f * (width - kw). Under a hand it follows the
   * pointer along the track, the level turning as it passes each step, and
   * let go it springs onto the nearest.
   */
  import { detach } from "@cawco/core/detach";
  import type { EffortLevel } from "@cawco/core/harness/kinds";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { untrack } from "svelte";
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { Carried } from "#lib/platform/motion/carried.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import { Release } from "#lib/platform/motion/spring.js";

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
  /** The one pointer that has the track, from its press to its lift. */
  let pressed = $state<number | null>(null);
  /** Keyboard focus only; a pointer or an opening popover focusing the input is not shown. */
  let focused = $state(false);
  const active = $derived(hover || pressed !== null || focused);

  /** The room the chip travels, px. */
  const rail = $derived(Math.max(1, trackWidth - kw));
  let fill = $state<HTMLElement>();
  let carrier = $state<HTMLElement>();
  /**
   * How far the chip is drawn from where its fill stands: the way a settle
   * still has to go, played on the layer round the fill, so the fill under
   * it is free to stand on its level or follow a hand.
   */
  const lag = $derived(
    carrier && new Carried(carrier, (x) => ({ translate: `${x}px 0` }))
  );
  /** Springs the chip from `x`, where it is drawn, to its place `to` on the rail. */
  function settleFrom(x: number, to: number, v?: number) {
    if (lag) {
      detach(
        lag.settle(0, { from: x - to, v, within: [-to, rail - to] }),
        "effort chip"
      );
    }
  }
  /** The press under way. */
  let hand: {
    /** From the pointer to the chip's centre, so a chip taken anywhere moves from there. */
    grab: number;
    left: number;
    moved: boolean;
    onChip: boolean;
    release: Release;
    x0: number;
  } | null = null;
  /** Where the chip stands on the rail, as a share of it: its level, or a hand's place while it drags. */
  let stands = untrack(() => p);
  // A tap, a key or the owner's own change turns the level: the chip
  // springs to it from where it is drawn.
  $effect.pre(() => {
    const next = p;
    untrack(() => {
      if (next === stands || hand?.moved) {
        return;
      }
      const was = stands;
      stands = next;
      if (ready && lag) {
        settleFrom(was * rail + lag.at().x, next * rail);
      }
    });
  });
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

  /** How far a press travels before it is a drag, px. */
  const DRAG_SLOP = 3;

  /** A place on the rail, held to the track. */
  const onRail = (x: number) => Math.min(rail, Math.max(0, x));
  const levelAt = (x: number) =>
    efforts[Math.round((onRail(x) / rail) * (n - 1))];
  /** The place on the rail that puts the chip under the pointer as it was taken. */
  const under = (event: PointerEvent, held: { grab: number; left: number }) =>
    event.clientX - held.left - kw / 2 + held.grab;

  /**
   * A press on the chip takes it where it is drawn. Off the chip, a mouse's
   * picks the level under it at once; a finger's waits for the lift or a
   * sideways move, since it may be the page's scroll.
   */
  function down(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (
      !(n && lag) ||
      pressed !== null ||
      (event.pointerType === "mouse" && event.button !== 0)
    ) {
      return;
    }
    event.preventDefault();
    const el = event.currentTarget;
    const left = el.getBoundingClientRect().left + el.clientLeft;
    const drawn = stands * rail + lag.at().x;
    const off = drawn - (event.clientX - left - kw / 2);
    const onChip = Math.abs(off) <= kw / 2;
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a nicety; the move handler still tracks the pointer.
    }
    hand = {
      grab: onChip ? off : 0,
      left,
      moved: false,
      onChip,
      release: new Release(),
      x0: event.clientX,
    };
    pressed = event.pointerId;
    hover = false;
    if (onChip) {
      lag.stand(drawn - stands * rail);
    } else if (event.pointerType === "mouse") {
      draft = levelAt(under(event, hand));
    }
  }
  function move(event: PointerEvent) {
    if (!n) {
      return;
    }
    if (pressed === null) {
      hover = true;
      return;
    }
    if (event.pointerId !== pressed || !(hand && lag && fill)) {
      return;
    }
    if (!hand.moved && Math.abs(event.clientX - hand.x0) < DRAG_SLOP) {
      return;
    }
    const at = onRail(under(event, hand));
    if (!hand.moved) {
      hand.moved = true;
      if (hand.onChip) {
        lag.stand(0);
      } else {
        // Taken off the chip: the fill goes to the pointer and follows it,
        // the chip springing in from where it is drawn.
        settleFrom(stands * rail + lag.at().x, at);
      }
    }
    stands = at / rail;
    fill.style.translate = `${at - rail}px 0`;
    hand.release.push(at, event.timeStamp);
    draft = levelAt(at);
  }
  function up(event: PointerEvent) {
    if (event.pointerId !== pressed || !(hand && lag)) {
      return;
    }
    const held = hand;
    const lifted = event.type === "pointerup";
    const v = lifted && held.moved ? held.release.velocity(event.timeStamp) : 0;
    const drawn = stands * rail + lag.at().x;
    const level = lifted && !held.moved ? levelAt(under(event, held)) : draft;
    hand = null;
    pressed = null;
    hover = false;
    fill?.style.removeProperty("translate");
    if (lifted && level) {
      const to = frac(efforts.indexOf(level));
      stands = to;
      settleFrom(drawn, to * rail, v);
      draft = null;
      (oncommit ?? onchange)(level);
      return;
    }
    // Called off: back to the level it had.
    draft = null;
    const to = frac(Math.max(0, value === null ? 0 : efforts.indexOf(value)));
    stands = to;
    settleFrom(drawn, to * rail, 0);
  }
  function leave() {
    if (pressed === null) {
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
            "group hitbox pointer-coarse:hitbox:touch-area hit-edge-hair relative h-control-sm max-phone:h-9.5 cursor-ew-resize touch-pan-y rounded-sm transition-control-ring select-none not-data-ready:transition-none data-focus:outline-solid data-focus:outline-2 data-focus:outline-accent data-focus:-outline-offset-2",
        }),
      ]}
      onpointercancel={up}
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
        class="pointer-events-none absolute inset-0 overflow-hidden fold-flat rounded-sm"
      >
        {#each pips as pip, i (i)}
          <span
            data-slot="pip"
            class="pointer-events-none absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-tx transition-[opacity] duration-(--duration-fast) ease-out group-not-data-ready:transition-none motion-safe:transition-[left,opacity] motion-safe:duration-(--pip-durs) motion-safe:ease-(--pip-eases)"
            style:--pip-durs="var(--duration-base), var(--duration-fast)"
            style:--pip-eases="var(--ease-in-out), var(--ease-out)"
            style:left={`calc(var(--kw) / 2 + ${pip.frac} * (100% - var(--kw)))`}
            style:opacity={pip.on ? 0.3 : 0}
          ></span>
        {/each}
        <!-- As wide as the track and drawn out past its start, so its end is
             the value and it moves on the compositor. -->
        <div
          data-slot="carrier"
          class="pointer-events-none absolute inset-0"
          bind:this={carrier}
        >
          <div
            data-slot="fill"
            class="pointer-events-none absolute inset-0 flex items-center justify-end rounded-sm ground-below p-inside slider-fill transition-[opacity] duration-(--duration-fast) ease-out data-unset:opacity-0 group-not-data-ready:transition-none"
            data-unset={unset || undefined}
            style:--at={p}
            bind:this={fill}
          >
            <div
              data-slot="knob"
              class={[
                "grid h-full shrink-0 place-items-center rounded-sm ground-above px-items type-label leading-none text-tx-2 capitalize num transition-[color,opacity] pointer-events-none duration-(--duration-fast) ease-out whitespace-nowrap group-not-data-ready:transition-none data-active:text-tx",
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
                style:--ps={"calc(var(--bars) * var(--spacing) - var(--spacing) + var(--spacing))"}
              >
                {#each efforts as level (level)}
                  <span class="col-start-1 row-start-1">{level}</span>
                {/each}
                <span class="col-start-1 row-start-1 normal-case"
                  >{spawnWords.effort.default}</span
                >
              </span>
              <span
                class="mark-line col-start-1 row-start-1 flex items-center gap-inside"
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
        </div>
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
        class="relative mt-inside h-lh type-meta whitespace-nowrap"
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
