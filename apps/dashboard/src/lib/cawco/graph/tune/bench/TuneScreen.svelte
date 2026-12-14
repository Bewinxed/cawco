<script lang="ts">
  /**
   * Tune whole, to use (TuneScreen.stories.ts): the design graph's own room
   * (the real DesignGraph in the panel's card, SideSurface) with the mode's
   * switch over the stage and Tune on it (T turns it on and off; V, C and
   * D, and Esc, as the pane's keys do); on the stage, the real Where code
   * goes card (WorkLands) at its refused pick, its option tiles and Retry
   * change as its states file draws them; over it, the overlay's real marks
   * (tune-marks.ts) on the element chosen; beside it, the real Controls face
   * (TuneFace) on a real TuneSession. The page's and the hub's part is the
   * bench's (tune-bench.ts): a click chooses by the overlay's own rule, and
   * only the trace's answers are fixtures.
   */
  import type { PreviewMode } from "@cawco/core/comments/model";
  import type { SheetOnPage, Story } from "@cawco/core/stage";
  import { STAGE_REACH } from "@cawco/core/stage-graph";
  import { previewWords } from "@cawco/core/words/preview";
  import { onMount, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { REFUSED_WORDS } from "#lib/cawco/project/settings/fixtures/stage-args.js";
  import SectionFrame from "#lib/cawco/project/settings/section-frame.svelte";
  import { SITUATIONS } from "#lib/cawco/project/settings/settings.fixtures.js";
  import WorkLands from "#lib/cawco/project/settings/WorkLands.svelte";
  import SessionRow from "#lib/cawco/SessionRow.svelte";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import { runningRows } from "#lib/cawco/sidebar-fixture.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import SectionHeader from "#lib/components/ui/section-header/section-header.svelte";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconComment,
    IconInteract,
    IconPen,
    IconTune,
    IconTuneLinear,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import ModeButton from "../../../preview/ModeButton.svelte";
  import ModeSwitch from "../../../preview/ModeSwitch.svelte";
  import DesignGraph from "../../DesignGraph.svelte";
  import { StageLink } from "../../stage-link.svelte";
  import TuneFace from "../TuneFace.svelte";
  import { TuneBench } from "../tune-bench";
  import { TuneSession } from "../tune-session.svelte";

  /** Where the screen opens: what a click, a grip or a keep has left. */
  type Opens =
    | "nothing"
    | "reading"
    | "chosen"
    | "gripHovered"
    | "gripHeld"
    | "sunk"
    | "waiting"
    | "kept"
    | "badge"
    | "badgeUse"
    | "row";

  let {
    opens = "chosen",
    drawing: drawn = "lands",
  }: {
    opens?: Opens;
    /** What the stage draws: the Where code goes card, or the rail's Running section (its count badge and session rows). */
    drawing?: "lands" | "rail";
  } = $props();

  /** The rail's Running section, as the sidebar's fixture fleet lists it. */
  const RUNNING = runningRows(Date.now());

  /** Under 640px the panel is a phone's sheet. */
  const phone = new MediaQuery(PHONE_QUERY);
  const FILE =
    "apps/dashboard/src/lib/cawco/project/settings/WorkLands.stories.ts";
  /** The drawing's states file, every export of it, as the stage loads it. */
  const [written] = Object.values(
    import.meta.glob<
      { default: { title: string } } & Record<
        string,
        { args?: Record<string, unknown>; parameters?: { viewport?: unknown } }
      >
    >("../../../project/settings/WorkLands.stories.ts", { eager: true })
  );
  const [source = ""] = Object.values(
    import.meta.glob<string>("../../../project/settings/WorkLands.stories.ts", {
      eager: true,
      import: "default",
      query: "?raw",
    })
  );
  const lineOf = (name: string) =>
    source.slice(0, source.indexOf(`export const ${name} `)).split("\n").length;
  /** Each state's doc comment, as the stage reads it off the file. */
  const NOTES: Record<string, string> = {
    DefaultBranch: "Lantern web's code goes straight to its default branch.",
    PickRefused: "The server refused my pick and put the old one back.",
  };
  const { default: meta, ...exports } = written ?? {
    default: { title: "Where code goes" },
  };
  const stories: Story[] = Object.keys(exports)
    .sort((a, b) => lineOf(a) - lineOf(b))
    .map((name) => ({
      name,
      display: null,
      label: NOTES[name] ?? null,
      line: lineOf(name),
      column: 0,
      args: {},
      code: {},
      component: null,
      crop: null,
      form: null,
      formUnread: null,
      from: null,
      play: false,
      readOnly: null,
      tags: [],
    }));
  const sheet: SheetOnPage = {
    file: FILE,
    components: [],
    meta: { args: {}, code: {}, component: null, title: meta.title },
    stories,
  };

  /** The state the stage stands at: the refused pick, where Retry change stands. */
  let standing = $state("PickRefused");
  /** The view's Appearance: the drawing draws in its scheme, as the stage page does; the page's own until the view says one. */
  let dark = $state<boolean | null>(null);
  /** The preview's mode while Tune is off. */
  let mode = $state<PreviewMode>("interact");

  const link = new StageLink((message) => {
    if (message.type === STAGE_REACH) {
      standing = message.to.story;
      requestAnimationFrame(() => {
        link.reached = { ask: message.ask, move: null, on: message.to };
      });
    } else if (message.type === "cawco:canvas-view") {
      dark = message.view.scheme === "dark";
    }
  });

  let bench: TuneBench | null = null;
  const session = new TuneSession({
    post: (message) => bench?.post(message),
    keep: (keep) =>
      bench ? bench.keep(keep) : Promise.resolve({ tuned: [], refused: [] }),
    tell: () => Promise.resolve(),
  });

  /** Tune on or off, as the pane's segment, menu and keys turn it. */
  const setTune = (on: boolean) => {
    if (on) {
      mode = "interact";
    }
    session.setOn(on);
  };
  const setMode = (next: PreviewMode) => {
    session.setOn(false);
    mode = next;
  };

  /** What holds the focus as a field: a key typed there is its own. */
  const FIELD = 'input, textarea, select, [contenteditable="true"]';
  const MODE_KEYS = { v: "interact", c: "comment", d: "draw" } as const;
  /** The pane's keys (pane-keys.svelte.ts): V, C and D the modes, T Tune on or off, Esc Tune off. */
  const key = (event: KeyboardEvent) => {
    const { target } = event;
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      (target instanceof Element && target.closest(FIELD))
    ) {
      return;
    }
    if (event.key === "t") {
      setTune(!session.on);
    } else if (event.key === "v" || event.key === "c" || event.key === "d") {
      setMode(MODE_KEYS[event.key]);
    } else if (event.key === "Escape" && session.on) {
      if (session.current === null) {
        setTune(false);
      } else {
        session.deselect();
      }
    } else {
      return;
    }
    event.preventDefault();
  };

  /** The drawing laid out, as the stage page says it. */
  let tall = $state(0);
  let wide = $state(0);
  $effect(() => {
    const height = tall;
    const across = wide;
    untrack(() =>
      link.heardLaid({
        keeps: null,
        scale: 1,
        whole: 1,
        tall: height,
        width: across,
      })
    );
  });

  const KEEP_SELECTION =
    '[data-slot="tune-face"], [data-slot="tune-marks"], [data-popover-content], [role="dialog"], [role="menu"], [role="listbox"], button, input, select, textarea, a';

  /** Clicking empty stage canvas outside the drawing clears the selection highlight so the element can be judged unobstructed. */
  const clickAway = (event: MouseEvent) => {
    if (!session.on || session.current === null || event.button !== 0) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (
      !target ||
      drawing?.contains(target) ||
      target.closest(KEEP_SELECTION)
    ) {
      return;
    }
    session.deselect();
  };

  let host = $state<HTMLElement | null>(null);
  /**
   * The marks' layer at the viewport's origin: the graph draws its stage
   * in a box that holds fixed boxes to itself, where the stage page's frame
   * is a viewport of its own, so the layer is moved back by that box's
   * place each frame and the marks stand where the overlay draws them.
   */
  const atViewport = (node: HTMLElement) => {
    let frame = 0;
    const place = () => {
      node.style.translate = "";
      const at = node.getBoundingClientRect();
      node.style.translate = `${-at.left}px ${-at.top}px`;
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  };
  let drawing = $state<HTMLElement | null>(null);
  /** The grip the screen opens with in hand, by its press on the overlay's own grip. */
  const handGrip = (how: "hover" | "hold") => {
    const grip = host?.shadowRoot?.querySelector<HTMLElement>(
      '[data-grip="across"]'
    );
    if (!grip) {
      return;
    }
    const at = grip.getBoundingClientRect();
    const point = {
      bubbles: true,
      clientX: at.left + at.width / 2,
      clientY: at.top + at.height / 2,
      button: 0,
    };
    grip.dispatchEvent(new PointerEvent("pointerenter", point));
    if (how === "hold") {
      grip.dispatchEvent(new PointerEvent("pointerdown", point));
    }
  };

  /** The screen as it opens: Tune on, and what the story's state left. */
  const open = (frame: HTMLElement, engine: TuneBench) => {
    setTune(true);
    if (opens === "nothing") {
      return;
    }
    if (opens === "badge" || opens === "badgeUse" || opens === "row") {
      engine.chooseFirst(frame, opens === "row" ? "row" : "badge");
      if (opens === "badgeUse") {
        // The place the rail's heading passes in picked: a change writes there.
        session.setSource("color:all", 3);
        session.set("color:all", "--color-tx-2");
      }
      return;
    }
    if (opens === "waiting") {
      engine.chooseFirst(frame, "retry");
      session.set("padding:x", "--spacing-items");
    }
    if (opens === "reading") {
      engine.chooseFirst(frame, "tile", null);
      return;
    }
    engine.chooseFirst(frame, "tile");
    if (opens === "sunk") {
      session.setScope("every");
    }
    if (opens === "waiting" || opens === "kept") {
      session.set("radius:all", "--radius-lg");
    }
    if (opens === "waiting") {
      session.set("padding:x", "--spacing-groups");
    }
    if (opens === "kept") {
      session.keep();
    }
    if (opens === "gripHovered" || opens === "gripHeld") {
      // Once the marks stand on the tile, a frame after its choosing.
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          handGrip(opens === "gripHeld" ? "hold" : "hover")
        )
      );
    }
  };

  // The bench comes up once the marks' layer and the drawing stand.
  $effect(() => {
    const layer = host;
    const frame = drawing;
    if (!(layer && frame)) {
      return;
    }
    const shadow = layer.shadowRoot ?? layer.attachShadow({ mode: "open" });
    const engine = new TuneBench({
      shadow,
      hear: (message) => session.heard(message),
    });
    bench = engine;
    const detach = engine.attach(frame);
    untrack(() => open(frame, engine));
    return () => {
      detach();
      engine.destroy();
      session.setOn(false);
      bench = null;
      shadow.replaceChildren();
    };
  });

  onMount(() => {
    link.heardSheet(sheet);
    link.loaded();
  });

  const MODE_GLYPHS = {
    interact: IconInteract,
    comment: IconComment,
    draw: IconPen,
  } as const satisfies Record<PreviewMode, unknown>;
</script>

<svelte:window onclick={clickAway} onkeydown={key} />

{#snippet modeBar()}
  <ModeSwitch
    mode={session.on ? "tune" : mode}
    onchange={setMode}
    ontune={() => setTune(true)}
    tunes
  />
{/snippet}
{#snippet modeMenu()}
  <DropdownMenu.RadioGroup
    onValueChange={(next) => {
      if (next === "tune") {
        setTune(true);
      } else if (next === "interact" || next === "comment" || next === "draw") {
        setMode(next);
      }
    }}
    value={session.on ? "tune" : mode}
  >
    <DropdownMenu.RadioItem value="interact"
      ><IconInteract /><span>{previewWords.modes.interact}</span
      ><DropdownMenu.Shortcut>V</DropdownMenu.Shortcut></DropdownMenu.RadioItem
    >
    <DropdownMenu.RadioItem value="comment"
      ><IconComment /><span>{previewWords.modes.comment}</span
      ><DropdownMenu.Shortcut>C</DropdownMenu.Shortcut></DropdownMenu.RadioItem
    >
    <DropdownMenu.RadioItem value="draw"
      ><IconPen /><span>{previewWords.modes.draw}</span><DropdownMenu.Shortcut
        >D</DropdownMenu.Shortcut
      ></DropdownMenu.RadioItem
    >
    <DropdownMenu.RadioItem value="tune"
      ><IconTune /><span>{previewWords.modes.tune}</span><DropdownMenu.Shortcut
        >T</DropdownMenu.Shortcut
      ></DropdownMenu.RadioItem
    >
  </DropdownMenu.RadioGroup>
{/snippet}
{#snippet modeCompact()}
  <ModeButton
    glyph={session.on ? IconTuneLinear : MODE_GLYPHS[mode]}
    keys="V, C, D, T"
    menu={modeMenu}
    word={session.on ? previewWords.modes.tune : previewWords.modes[mode]}
  />
{/snippet}
{#snippet face()}
  <TuneFace {session} />
{/snippet}

<!-- The stage page: its gutter, the drawing at the stage's width, its top
     clearing the stage's floating head (`--stage-room`), as the stage page
     pads its own. -->
{#snippet frame()}
  <div
    class={[
      "h-full min-h-0 overflow-auto ground-here px-inset pt-inset fold-room-inset",
      dark === true && "scheme-dark",
      dark === false && "scheme-light",
    ]}
  >
    <div aria-hidden="true" class="h-stage-room"></div>
    <!-- The overlay's marks: their own layer over the stage page, under
         what the graph floats over the stage (its room, its drawer), as the
         overlay's shadow root stands in the stage page's frame. -->
    <div
      bind:this={host}
      class="pointer-events-none fixed inset-0 z-1"
      data-slot="tune-marks"
      {@attach atViewport}
    ></div>
    <div
      data-cawco-story={standing}
      bind:this={drawing}
      {@attach frameSize(
        (node: HTMLElement) => ({
          tall: node.offsetHeight,
          wide: node.offsetWidth,
        }),
        (measured) => {
          ({ tall, wide } = measured);
        }
      )}
    >
      {#if drawn === "rail"}
        <div class="flex w-rail max-w-full flex-col gap-space-1">
          <SectionHeader hue="var(--color-tx-2)" label="Running">
            {#snippet right()}
              <Badge variant="outline">{RUNNING.length}</Badge>
            {/snippet}
          </SectionHeader>
          {#each RUNNING as row (row.id)}
            <SessionRow
              href="#{row.id}"
              instance={row}
              machineId={row.machineId}
              title={row.title ?? ""}
            />
          {/each}
        </div>
      {:else}
        <SectionFrame section="git">
          <WorkLands
            onchange={() => undefined}
            onretry={() => undefined}
            pending={[]}
            record={SITUATIONS["At rest"]}
            refused={standing === "PickRefused"
              ? { landing: REFUSED_WORDS }
              : {}}
          />
        </SectionFrame>
      {/if}
    </div>
  </div>
{/snippet}

<div
  class="flex h-dvh min-h-0 ground-here p-items pt-bench-top [&>*]:flex-1 max-phone:p-0 max-phone:pt-stage-room"
>
  <SideSurface
    label="Preview"
    onclose={() => undefined}
    placement={phone.current ? "sheet" : "beside"}
    title={drawn === "rail" ? "Running" : "Where code goes"}
  >
    <div class="absolute inset-0" data-slot="graph-host">
      <DesignGraph
        ask={drawn === "rail"
          ? "Tune the rail's Running section"
          : "Tune Where code goes at Pick refused"}
        files={[FILE]}
        {frame}
        {link}
        {modeCompact}
        modeTools={modeBar}
        ontune={(on) => {
          // The face closed from its own glyph turns Tune off.
          if (!on && session.on) {
            setTune(false);
          }
        }}
        spec={{}}
        tune={face}
        tuning={session.on}
      />
    </div>
  </SideSurface>
</div>
