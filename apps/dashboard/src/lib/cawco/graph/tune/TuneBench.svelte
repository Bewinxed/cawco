<script lang="ts">
  /**
   * Tune on the design graph whole (tsk-618; Tune.stories.ts beside it):
   * the real DesignGraph in the artifact panel, Tune a fourth tool beside
   * Interact, Comment and Draw (ModeSwitch). With it on, the Controls face
   * stands beside the drawing (FaceScope: This line or Every use at its
   * head, the element's fields, one Keep for every change waiting), and a
   * click on the drawing chooses an element instead of pressing it: grips
   * stand on its padding and corner (TuneHandles), the value by the hand
   * as he drags, and grips and fields set the same values. With it off the
   * stage is the drawing as it always is. The stage is a stand-in for the
   * stage page drawing Where code goes (WorkLands in its settings card)
   * after a refused pick, so an option tile and Retry change stand to be
   * clicked; the element's values come from the trace's fixture (tune.ts).
   * A change previews as the build would: one rule of the stage's own over
   * every element it moves, by its `data-cawco-tune` mark.
   */
  import type { SheetOnPage, Story } from "@cawco/core/stage";
  import { STAGE_REACH } from "@cawco/core/stage-graph";
  import { onMount, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import SectionFrame from "#lib/cawco/project/settings/section-frame.svelte";
  import {
    REFUSED_WORDS,
    stageArgs,
  } from "#lib/cawco/project/settings/stage-args.js";
  import WorkLands from "#lib/cawco/project/settings/WorkLands.svelte";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { track } from "#lib/platform/track.js";
  import ModeSwitch from "../../preview/ModeSwitch.svelte";
  import DesignGraph from "../DesignGraph.svelte";
  import { StageLink } from "../stage-link.svelte";
  import FaceScope from "./FaceScope.svelte";
  import TuneFoot from "./TuneFoot.svelte";
  import TuneHandles, { type Grip } from "./TuneHandles.svelte";
  import type { BoxSide } from "./TuneInspector.svelte";
  import TuneMarks, { type Box, type Marked } from "./TuneMarks.svelte";
  import {
    type Blocked,
    type Change,
    changedOf,
    isStop,
    OPTION_TILE,
    type Reach,
    reachOf,
    type Scope,
    SPACE,
    stepWords,
    TRY_AGAIN,
    type Tuned,
    type TunedElement,
    type TuneValue,
    traced,
  } from "./tune";

  type Key = "tile" | "again";

  let {
    tool = "tune",
    grip = null,
    chosen = "tile",
    turned = {},
    scopeAt = "one",
    blocked = "none",
  }: {
    /** The tool on as the page opens: Tune, or the drawing as it always is. */
    tool?: "interact" | "tune";
    /** A grip drawn under the pointer or held as the page opens (a state to judge). */
    grip?: { grip: Grip; as: "hover" | "held" } | null;
    /** The element chosen as the page opens; none for a face that waits for a click. */
    chosen?: Key | null;
    /** His steps already moved as the page opens, by element. */
    turned?: Partial<Record<Key, Tuned>>;
    /** The scope chosen as the page opens. */
    scopeAt?: Scope;
    /** Which value the trace can't write. */
    blocked?: Blocked;
  } = $props();

  const phone = new MediaQuery(PHONE_QUERY);
  const FILE =
    "apps/dashboard/src/lib/cawco/project/settings/WorkLands.stories.ts";
  const FIXTURES: Record<Key, TunedElement> = {
    tile: OPTION_TILE,
    again: TRY_AGAIN,
  };
  /** The elements that stand for each fixture on the drawing: the clicked one is found among them. */
  const SELECTOR: Record<Key, string> = {
    tile: '[data-slot="option"]',
    again: "[data-again]",
  };
  const story: Story = {
    name: "PickRefused",
    display: null,
    label: "The server refused my pick and put the old one back.",
    line: 25,
    column: 0,
    args: {},
    code: {},
    component: null,
    form: null,
    formUnread: null,
    from: null,
    play: false,
    readOnly: null,
    records: null,
    tags: [],
  };
  const sheet: SheetOnPage = {
    file: FILE,
    components: [],
    meta: { args: {}, code: {}, component: null, title: "Where code goes" },
    stories: [story],
  };

  /** What he has kept so far: the drawing's values now, by element. */
  let base = $state<Record<Key, Tuned>>({ tile: {}, again: {} });
  /** His moves not yet kept, by element. */
  let tuned = $state<Record<Key, Tuned>>(
    untrack(() => ({ tile: turned.tile ?? {}, again: turned.again ?? {} }))
  );
  let selected = $state<Key | null>(untrack(() => chosen));
  /** What a change moves, by element: a newly clicked element starts on This line. */
  let scopeOf = $state<Record<Key, Scope>>(
    untrack(() => ({
      tile: chosen === "tile" ? scopeAt : "one",
      again: chosen === "again" ? scopeAt : "one",
    }))
  );
  const scope = $derived<Scope>(selected ? scopeOf[selected] : "one");
  const setScope = (next: Scope) => {
    if (selected) {
      scopeOf = { ...scopeOf, [selected]: next };
    }
  };
  /** A step pointed at in a field's menu, shown on the drawing until the pointing ends. */
  let preview = $state<{
    key: Key;
    prop: TuneValue["prop"];
    step: number;
  } | null>(null);
  /** Review: each change's scope, by its key. */
  /** The graph's tool: Interact, Comment, Draw, or Tune. */
  let mode = $state<"interact" | "comment" | "draw" | "tune">(
    untrack(() => tool)
  );
  const tuning = $derived(mode === "tune");
  /** The grip under the pointer or held: only its padding is washed on the drawing. */
  let activeGrip = $state<Grip | null>(null);
  /** The active grip is held: its step stands in the element's tag, by the hand. */
  let gripHeld = $state(false);
  /** The padding washed on the drawing: the active grip's, else none. */
  const WASHES: Record<Grip, "padX" | "padY" | null> = {
    across: "padX",
    down: "padY",
    corner: null,
  };
  const washed = $derived(activeGrip ? WASHES[activeGrip] : null);
  /** The value each grip sets. */
  const GRIP_VALUE: Record<Grip, TuneValue["prop"]> = {
    across: "padX",
    down: "padY",
    corner: "radius",
  };
  /** The Controls face has stood since the page opened. */
  let faceUp = false;
  let kept = $state<string | null>(null);
  /** The side of the box the spacing steps set, as the face's box chose it. */
  let side = $state<BoxSide>("padX");

  /**
   * The spacing steps as the element's own context resolves them: a token
   * can be declared more than once (the Settings view's 4px grid redeclares
   * `--spacing-space-*`), so each is read on the page, as the guides read
   * them (stage guides.ts), never taken from the theme's first declaration.
   */
  let spacePx = $state<Record<string, number>>({});
  const resolveSpace = (node: Element) => {
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;height:0";
    node.append(probe);
    const read: Record<string, number> = {};
    for (const step of SPACE) {
      probe.style.width =
        step.token === "none" ? "0px" : `var(--spacing-${step.token})`;
      read[step.token] = probe.offsetWidth;
    }
    probe.remove();
    if (JSON.stringify(read) !== JSON.stringify(spacePx)) {
      spacePx = read;
    }
  };
  /** An element as the trace reads it on the page, at the values he has kept. */
  const elementOf = (key: Key): TunedElement => {
    const read = traced(FIXTURES[key], blocked);
    return {
      ...read,
      values: read.values.map((value) => {
        const scale =
          value.scale === SPACE
            ? SPACE.map((step) => ({
                ...step,
                px: spacePx[step.token] ?? step.px,
              }))
            : value.scale;
        const now = base[key][value.prop];
        return now === undefined
          ? { ...value, scale }
          : { ...value, scale, at: now, raw: undefined };
      }),
    };
  };
  const element = $derived(selected ? elementOf(selected) : null);
  const changesOf = (key: Key): Change[] =>
    changedOf(elementOf(key), tuned[key]).map((value) => ({
      element: FIXTURES[key].name,
      stamp: FIXTURES[key].stamp,
      value,
      to: tuned[key][value.prop] ?? 0,
      scope: scopeOf[key],
    }));
  const changes = $derived([...changesOf("tile"), ...changesOf("again")]);
  const keyOf = (name: string): Key =>
    name === TRY_AGAIN.name ? "again" : "tile";

  const change = (key: Key, value: TuneValue, to: number) => {
    kept = null;
    tuned = { ...tuned, [key]: { ...tuned[key], [value.prop]: to } };
  };
  const reset = (key: Key, value: TuneValue) => {
    const { [value.prop]: _gone, ...rest } = tuned[key];
    tuned = { ...tuned, [key]: rest };
  };
  const keep = (only: Change[]) => {
    const files = new Set<string>();
    for (const one of only) {
      const at = reachOf(one.value, one.scope);
      if (!isStop(at)) {
        files.add(at.at);
        const key = keyOf(one.element);
        base = { ...base, [key]: { ...base[key], [one.value.prop]: one.to } };
        reset(key, one.value);
      }
    }
    kept = `Kept in ${[...files].join(" and ")}. The session's agent was told.`;
  };
  /** The changes every scope can write: what Keep keeps. */
  const writable = $derived(
    changes.filter((one) => !isStop(reachOf(one.value, one.scope)))
  );
  /** The menus' head where the spacing steps resolve off the theme's own (the Settings view's 4px grid). */
  const grid = $derived(
    spacePx["space-3"] !== undefined && spacePx["space-3"] !== 11
      ? "Steps on this card's 4 px grid"
      : null
  );
  const onpreview = (value: TuneValue, step: number | null) => {
    preview =
      step === null || !selected
        ? null
        : { key: selected, prop: value.prop, step };
  };
  const ask = (value: TuneValue, to: number) => {
    kept = `Pinned for the agent: ${value.name}, ${stepWords(value, value.at)} → ${stepWords(value, to)}.`;
  };

  // --- The stage page ----------------------------------------------------

  let picked = $state<number | null>(null);
  let dark = $state(false);
  let room = $state(0);
  let gutter = $state(0);
  const link = new StageLink((message) => {
    if (message.type === STAGE_REACH) {
      requestAnimationFrame(() => {
        link.reached = { ask: message.ask, move: null, on: message.to };
      });
    } else if (message.type === "cawco:canvas-view") {
      picked = message.view.widths?.[0] ?? null;
      dark = message.view.scheme === "dark";
    }
  });
  const space = $derived(room > 0 ? room - gutter : 1440);
  const fixed = $derived(
    picked !== null && Math.abs(picked - room) > 1 ? picked : null
  );
  const width = $derived(fixed ?? space);
  const fit = $derived(fixed === null ? 1 : Math.min(1, space / fixed));
  let tall = $state(0);
  $effect(() => {
    const scale = fit;
    const height = tall;
    const across = width;
    untrack(() => {
      link.heardLaid({ scale, tall: height, width: across });
    });
  });

  // --- Tune on the drawing -----------------------------------------------

  let drawing = $state<HTMLElement | null>(null);
  let hover = $state<Box | null>(null);
  /** Read off the drawing after every change: the chosen element's box and padding, the reach's boxes. */
  let marked = $state<Marked | null>(null);
  let reachBoxes = $state<Box[]>([]);
  let corner = $state("0px");

  const boxOf = (root: HTMLElement, node: Element): Box => {
    const from = root.getBoundingClientRect();
    const at = node.getBoundingClientRect();
    return {
      x: (at.left - from.left) / fit,
      y: (at.top - from.top) / fit,
      w: at.width / fit,
      h: at.height / fit,
    };
  };
  const keyAt = (
    target: EventTarget | null
  ): { key: Key; node: Element } | null => {
    if (!(target instanceof Element)) {
      return null;
    }
    for (const key of ["again", "tile"] as const) {
      const node = target.closest(SELECTOR[key]);
      if (node) {
        return { key, node };
      }
    }
    return null;
  };
  /** The one tile he clicked: the second, Separate branch, until he clicks another. */
  let tileIndex = $state(1);
  const chosenNode = (root: HTMLElement): Element | null => {
    if (selected === "tile") {
      return root.querySelectorAll(SELECTOR.tile)[tileIndex] ?? null;
    }
    return selected ? root.querySelector(SELECTOR[selected]) : null;
  };
  /** The scope the stage outlines now: the chosen element's, once it is chosen. */
  const shownScope = $derived<{ key: Key; scope: Scope } | null>(
    selected ? { key: selected, scope } : null
  );
  /** The widest reach of an element's values at a scope: what the count says. */
  const widest = (key: Key, at: Scope): Reach | null => {
    const read = elementOf(key);
    const pool = changedOf(read, tuned[key]);
    const reaches = (pool.length > 0 ? pool : read.values)
      .map((value) => reachOf(value, at))
      .filter((one): one is Reach => !isStop(one));
    return reaches.toSorted((a, b) => b.files - a.files)[0] ?? null;
  };
  const count = $derived.by(() => {
    if (!shownScope) {
      return null;
    }
    const reach = widest(shownScope.key, shownScope.scope);
    return reach && !isStop(reach) ? `Moves ${reach.here} here` : null;
  });

  /** The preview: one rule of the stage's own over every element a change moves, at his values. */
  const PX: Partial<Record<TuneValue["prop"], string>> = {
    padX: "padding-inline",
    padY: "padding-block",
    margin: "margin",
    gap: "gap",
    radius: "border-radius",
    size: "font-size",
  };
  const ruleOf = (key: Key): string => {
    const read = elementOf(key);
    const lines = read.values.flatMap((value) => {
      const at =
        preview?.key === key && preview.prop === value.prop
          ? preview.step
          : (tuned[key][value.prop] ?? base[key][value.prop]);
      const step = at === undefined ? undefined : value.scale[at];
      if (!step) {
        return [];
      }
      if (value.prop === "colour") {
        return [`color: ${step.paint}`];
      }
      const property = PX[value.prop];
      return property ? [`${property}: ${step.px}px`] : [];
    });
    return lines.length > 0
      ? `[data-cawco-tune~="${key}"] { ${lines.join("; ")} }`
      : "";
  };
  const sheetOwn = new CSSStyleSheet();
  $effect(() => {
    sheetOwn.replaceSync(`${ruleOf("tile")}\n${ruleOf("again")}`);
  });
  onMount(() => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheetOwn];
    link.heardSheet(sheet);
    link.loaded();
    link.dialsWritten = {};
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (one) => one !== sheetOwn
      );
    };
  });

  /** The drawing read again: marks every element by the key whose rule moves it, then measures. */
  const measure = () => {
    const root = drawing;
    if (!root) {
      return;
    }
    for (const key of ["tile", "again"] as const) {
      for (const node of root.querySelectorAll(SELECTOR[key])) {
        node.setAttribute("data-cawco-tune", key);
      }
    }
    const node = tuning ? chosenNode(root) : null;
    if (!(node && selected)) {
      marked = null;
      reachBoxes = [];
      return;
    }
    resolveSpace(node);
    const style = getComputedStyle(node);
    const read = elementOf(selected);
    /** A side's token as the trace reads it: his step, else the written one; null off the scale. */
    const tokenOf = (prop: "padX" | "padY") => {
      const value = read.values.find((one) => one.prop === prop);
      const at = selected ? (tuned[selected][prop] ?? value?.at) : null;
      return at === null || at === undefined
        ? null
        : (value?.scale[at]?.token ?? null);
    };
    corner = style.borderRadius;
    marked = {
      box: boxOf(root, node),
      name: FIXTURES[selected].name,
      pad: {
        top: Number.parseFloat(style.paddingTop),
        right: Number.parseFloat(style.paddingRight),
        bottom: Number.parseFloat(style.paddingBottom),
        left: Number.parseFloat(style.paddingLeft),
      },
      tokens: {
        across: tokenOf("padX"),
        down: tokenOf("padY"),
      },
    };
    const outlined: Key[] = shownScope ? [shownScope.key] : [];
    reachBoxes = outlined.flatMap((key) =>
      [...root.querySelectorAll(SELECTOR[key])]
        .filter((one) => one !== node)
        .map((one) => boxOf(root, one))
    );
  };
  $effect(() => {
    // Read again whenever what the marks follow changes.
    track(
      tuned,
      base,
      selected,
      tuning,
      shownScope,
      width,
      fit,
      tileIndex,
      preview
    );
    requestAnimationFrame(measure);
  });

  const click = (event: MouseEvent) => {
    if (!tuning) {
      return;
    }
    const found = keyAt(event.target);
    if (!found) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    selected = found.key;
    hover = null;
    if (found.key === "tile" && drawing) {
      tileIndex = [...drawing.querySelectorAll(SELECTOR.tile)].indexOf(
        found.node
      );
    }
  };
  const pointer = (event: PointerEvent) => {
    const root = drawing;
    const found = tuning ? keyAt(event.target) : null;
    hover =
      root && found && found.node !== (root ? chosenNode(root) : null)
        ? boxOf(root, found.node)
        : null;
  };

  /** Shape "On the drawing": a grip moved its value `by` steps. */
  const gripStep = (which: "across" | "down" | "corner", by: number) => {
    if (!(selected && element)) {
      return;
    }
    const prop = { across: "padX", down: "padY", corner: "radius" }[which];
    const value = element.values.find((one) => one.prop === prop);
    if (!value) {
      return;
    }
    const from = tuned[selected][value.prop] ?? value.at ?? 0;
    const to = Math.max(0, Math.min(value.scale.length - 1, from + by));
    change(selected, value, to);
  };
  const said = (prop: TuneValue["prop"]): string => {
    const value = element?.values.find((one) => one.prop === prop);
    return value && selected
      ? stepWords(value, tuned[selected][prop] ?? value.at)
      : "";
  };
</script>

{#snippet frame()}
  <div
    class={[
      "h-full min-h-0 overflow-auto bg-surface-page p-space-5",
      dark ? "scheme-dark" : "scheme-light",
    ]}
    {@attach frameSize(
      (node: HTMLElement) =>
        [
          node.clientWidth,
          2 * Number.parseFloat(getComputedStyle(node).paddingInlineStart),
        ] as const,
      ([across, inset]) => {
        room = across;
        gutter = inset;
      }
    )}
  >
    <div aria-hidden="true" class="h-(--stage-room,0px)"></div>
    <div
      class="w-(--box-w) h-(--box-h) overflow-clip"
      style="--box-w: {width * fit}px; --box-h: {tall * fit}px"
    >
      <!-- The drawing: a click here, while Tune is on, chooses rather than presses. -->
      <div
        bind:this={drawing}
        class={[
          "relative w-(--drawing) max-w-none origin-top-left scale-(--fit)",
          tuning && "cursor-crosshair",
        ]}
        data-cawco-story="PickRefused"
        onclickcapture={click}
        onpointerleave={() => {
          hover = null;
        }}
        onpointermove={pointer}
        style="--drawing: {width}px; --fit: {fit}"
        {@attach frameSize(
          (node: HTMLElement) => node.offsetHeight,
          (height) => {
            tall = height;
          }
        )}
      >
        <SectionFrame section="git">
          <WorkLands {...stageArgs("At rest", { landing: REFUSED_WORDS })} />
        </SectionFrame>
        {#if tuning}
          <TuneMarks
            count={gripHeld && activeGrip
              ? said(GRIP_VALUE[activeGrip])
              : count}
            {hover}
            {marked}
            radius={corner}
            reach={reachBoxes}
            side={washed}
          />
          {#if marked}
            <TuneHandles
              across={said("padX")}
              corner={said("radius")}
              down={said("padY")}
              {marked}
              onactive={(which, held) => {
                activeGrip = which;
                gripHeld = held;
              }}
              onstep={gripStep}
              shown={grip}
            />
          {/if}
        {/if}
      </div>
    </div>
  </div>
{/snippet}

{#snippet foot()}
  <TuneFoot
    {kept}
    onkeep={() => keep(writable)}
    onresetall={() => {
      tuned = { tile: {}, again: {} };
    }}
    pending={changes.length}
    width={picked ?? width}
    writable={writable.length}
  />
{/snippet}

{#snippet tune()}
  <FaceScope
    bind:side
    {element}
    {foot}
    {grid}
    moves={scope}
    onask={(value) =>
      ask(value, selected ? (tuned[selected][value.prop] ?? value.at ?? 0) : 0)}
    onchange={(value, to) => selected && change(selected, value, to)}
    {onpreview}
    onreset={(value) => selected && reset(selected, value)}
    onscope={setScope}
    tuned={selected ? tuned[selected] : {}}
  />
{/snippet}

{#snippet modeTools()}
  <ModeSwitch
    {mode}
    onchange={(next) => {
      mode = next;
    }}
    ontune={() => {
      mode = "tune";
    }}
    tunes
  />
{/snippet}

<div
  class="flex h-dvh min-h-0 bg-surface-page p-space-2 pt-(--top) [&>*]:flex-1 max-phone:p-0 max-phone:pt-(--stage-room,0px) in-data-cawco-headed:p-0"
  style:--top="calc(var(--spacing-space-2) + var(--stage-room, 0px))"
>
  <SideSurface
    label="Preview"
    onclose={() => undefined}
    placement={phone.current ? "sheet" : "beside"}
    title="Where code goes"
  >
    <div class="absolute inset-0" data-slot="graph-host">
      <DesignGraph
        ask="Judge where code goes"
        files={[FILE]}
        {frame}
        {link}
        {modeTools}
        ontune={(on) => {
          // The face closed from its own glyph turns Tune off; it never
          // stood yet as the page opens, so that first word changes nothing.
          if (on) {
            faceUp = true;
            mode = "tune";
          } else if (faceUp && mode === "tune") {
            faceUp = false;
            mode = "interact";
          }
        }}
        spec={{}}
        {tune}
        {tuning}
      />
    </div>
  </SideSurface>
</div>
