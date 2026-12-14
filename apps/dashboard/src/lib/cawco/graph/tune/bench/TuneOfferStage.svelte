<script lang="ts" module>
  import { seedSidebar } from "../../../sidebar-fixture";

  // The fleet the rail reads (sidebar-fixture.ts), as the sidebar's own
  // states file seeds it: the open session's row is the one tuned.
  seedSidebar();

  /** Where a state opens: what a click, a handle or a press has left. */
  export type OfferOpens =
    | "chosen"
    | "paddingPointed"
    | "cornerPointed"
    | "paddingHandle"
    | "cornerHandle"
    | "everyUseHandle"
    | "cornerMoved"
    | "waiting"
    | "sent"
    | "working"
    | "checked"
    | "missed";
</script>

<script lang="ts">
  /**
   * One state of the agent offer's looks (TuneOfferScreen, drawn anew for
   * each state and each press of Play again): the real rail (Sidebar) on
   * the page's ground, its open session's row chosen; over it the
   * overlay's real marks (tune-marks.ts) on a real TuneBench; beside it
   * the real Controls face (TuneFace) on the session that plays the
   * agent's part (tune-offer-session.svelte.ts). The row's trace is the
   * story's (tune-offer-fixtures.ts); a run's landed value stands on the
   * row as the agent's edit would draw it.
   */
  import { TUNE_MARK, type TuneMark } from "@cawco/core/stage-tune";
  import { untrack } from "svelte";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import Sidebar from "../../../Sidebar.svelte";
  import TuneFace from "../TuneFace.svelte";
  import { TuneBench } from "../tune-bench";
  import { sessionRow } from "../tune-offer-fixtures";
  import type { TuneAgentRun, TuneOfferLook } from "../tune-offers";
  import type { FieldKey } from "../tune-session.svelte";
  import { type Landed, TuneOfferSession } from "./tune-offer-session.svelte";

  let {
    look = "mark",
    opens = "chosen",
  }: {
    /** How a value whose edit goes to the agent differs from a write. */
    look?: TuneOfferLook;
    opens?: OfferOpens;
  } = $props();

  /** The longhands a landed value stands on, by field. */
  const STANDS: Partial<Record<FieldKey, string[]>> = {
    "padding:x": ["padding-inline"],
    "padding:y": ["padding-block"],
    "radius:all": ["border-radius"],
    "background-color:all": ["background-color"],
    "color:all": ["color"],
  };

  let host = $state<HTMLElement | null>(null);
  let drawing = $state<HTMLElement | null>(null);
  let bench: TuneBench | null = null;
  /** The row the story tunes. */
  let row: Element | null = null;

  const session: TuneOfferSession = new TuneOfferSession({
    post: (message) => {
      // The marks hear which values go to the agent: a grip whose source
      // hands its edit over says so, its steps live.
      if (message.type === TUNE_MARK) {
        const mark = message as unknown as TuneMark & { type: string };
        const grips = { ...mark.grips };
        for (const grip of Object.keys(grips) as (keyof typeof grips)[]) {
          if (session.offerOf(session.gripKey(grip)) === "agent") {
            grips[grip] = {
              ...grips[grip],
              stop: { code: "agent", words: "", offers: ["pin"], pin: "" },
            };
          }
        }
        bench?.post({ ...mark, grips });
        return;
      }
      bench?.post(message);
    },
    keep: (keep) =>
      bench ? bench.keep(keep) : Promise.resolve({ tuned: [], refused: [] }),
    tell: () => Promise.resolve(),
    land: ({ key, value }: Landed) => {
      const rows =
        session.element?.scope === "every"
          ? [...(drawing?.querySelectorAll("[data-session-row-row]") ?? [])]
          : [row];
      for (const one of rows) {
        if (one instanceof HTMLElement) {
          for (const name of STANDS[key] ?? []) {
            one.style.setProperty(name, value);
          }
        }
      }
    },
  });
  untrack(() => {
    session.look = look;
  });

  /** A handle in hand, by its own press on the overlay's grip: pointed at, or pressed open. */
  const press = (handle: string, pressed = true) => {
    const grip = host?.shadowRoot?.querySelector<HTMLElement>(
      `[data-handle="${handle}"]`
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
      pointerId: 1,
    };
    grip.dispatchEvent(new PointerEvent("pointerenter", point));
    if (!pressed) {
      return;
    }
    grip.dispatchEvent(new PointerEvent("pointerdown", point));
    grip.dispatchEvent(new PointerEvent("pointerup", point));
  };
  /** Once the marks stand on the row, a frame after its choosing. */
  const later = (then: () => void) =>
    requestAnimationFrame(() => requestAnimationFrame(then));

  const HELD: Partial<Record<OfferOpens, TuneAgentRun["kind"]>> = {
    sent: "sent",
    working: "working",
    checked: "checked",
    missed: "missed",
  };

  /** The state as it opens: Tune on, the row chosen, and what the state left. */
  const open = (engine: TuneBench) => {
    session.setOn(true);
    if (!row) {
      return;
    }
    engine.chooseOn(row);
    if (opens === "paddingPointed") {
      later(() => press("across-r", false));
    } else if (opens === "cornerPointed") {
      later(() => press("corner-tr", false));
    } else if (opens === "paddingHandle") {
      later(() => press("across-r"));
    } else if (opens === "cornerHandle") {
      later(() => press("corner-tr"));
    } else if (opens === "everyUseHandle") {
      session.setScope("every");
      later(() => press("across-r"));
    } else if (opens === "cornerMoved") {
      session.set("radius:all", "--radius-lg");
      later(() => press("corner-tr"));
    } else if (opens !== "chosen") {
      session.set("background-color:all", "--color-ui-2");
      session.set("radius:all", "--radius-lg");
      session.set("color:all", "--color-tx-2");
      const held = HELD[opens];
      if (held) {
        session.holds = held;
        session.misses = held === "missed";
        if (look === "own") {
          session.offers.onsend();
        }
        session.keep();
      }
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
      traced: (el, id, name) =>
        el.matches("[data-session-row-row]") ? sessionRow(id, name) : null,
    });
    bench = engine;
    const detach = engine.attach(frame);
    // The rail draws its rows once its lists have read the fleet: the
    // state opens on the open session's row as soon as it stands (watched
    // by its mutations, which a frame drawn out of sight still delivers).
    const find = () => {
      row =
        frame.querySelector('[data-session-row-row][aria-current="page"]') ??
        frame.querySelector("[data-session-row-row]");
      if (row) {
        watch.disconnect();
        untrack(() => open(engine));
      }
    };
    const watch = new MutationObserver(find);
    watch.observe(frame, { childList: true, subtree: true });
    find();
    return () => {
      watch.disconnect();
      session.stop();
      detach();
      engine.destroy();
      session.setOn(false);
      bench = null;
      shadow.replaceChildren();
    };
  });

  /**
   * The marks' layer at the viewport's origin, wherever the stage draws
   * the story: moved back by its own place each frame, as the overlay's
   * shadow root stands in the page's frame.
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
</script>

<!-- The rail and the face beside it, as Tune stands over a drawing (a
     handle's popover opens over the face, as it does over a face that
     floats near the element): the frame is cut to them (the states files'
     crop), a panel's width. -->
<div class="flex h-dvh min-h-0 ground-here">
  <div
    bind:this={host}
    class="pointer-events-none fixed inset-0 z-1"
    data-offer-look={look}
    data-slot="tune-marks"
    {@attach atViewport}
  ></div>
  <div
    class="flex h-144 min-h-0 flex-none items-start gap-space-6 overflow-clip pe-space-3 pt-space-3"
    data-slot="tune-offer"
  >
    <div
      bind:this={drawing}
      class="flex h-full w-rail min-h-0 flex-none flex-col overflow-clip"
      data-cawco-story="TuneOffer"
    >
      <Sidebar narrow={false} scroller={() => undefined} />
    </div>
    <div
      class={[
        floatingSurface({ motion: "pop" }),
        "flex max-h-full w-72 min-h-0 flex-none flex-col overflow-hidden p-space-3",
      ]}
      data-slot="graph-rising"
    >
      <TuneFace offers={session.offers} {session} />
    </div>
  </div>
</div>
