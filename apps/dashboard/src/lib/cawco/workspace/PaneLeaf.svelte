<script lang="ts" module>
  /**
   * A project's page, loaded as a project's tab first draws it: its views
   * (the board's flow, the calendar, the tables, the media players) are
   * 2.7 MB of source no conversation draws, which the session page loaded
   * and ran before its first frame (LateModule).
   */
  const projectPage = () => import("../project/ProjectPage.svelte");
</script>

<script lang="ts">
  /**
   * One group: a strip of tabs, the identity bar for whichever is showing,
   * and a slot per conversation stacked behind it.
   *
   * This is the unit the grid splits. Everything that used to be "the session
   * layout" lives here now, once per group rather than once per app, which is
   * what lets two conversations be worked in side by side. The conversations
   * themselves are not this group's to mount: `PaneHost` keeps each one
   * alive once and docks it into the slot here, so a split, a move or a
   * change of grid rearranges the DOM without rebuilding a transcript.
   *
   * The group also draws the composer: one, outside the panes, over
   * whichever conversation is the active tab. A tab switch or a swipe
   * changes only the transcript; the box being typed in, its focus and its
   * keyboard stay, and the same box then shows the new conversation's draft
   * and sends to its session.
   */
  import { getAllContexts, tick, untrack } from "svelte";
  import { edgePull } from "#lib/cawco/edge-pull.js";
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import LateModule from "#lib/platform/LateModule.svelte";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { land } from "#lib/platform/motion/share.svelte.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";
  import OwnRoot from "#lib/platform/served-root/OwnRoot.svelte";
  import ServedRoot from "#lib/platform/served-root/ServedRoot.svelte";
  import { servedPrefix } from "#lib/platform/served-root/served-root.js";
  import { browser } from "$app/env";
  import { page } from "$app/state";
  import RailFloat from "../RailFloat.svelte";
  import RegionBoundary from "../RegionBoundary.svelte";
  import type {
    StackRow,
    StackStrip,
  } from "../transcript/composer-stack.svelte";
  import TranscriptWaiting from "../transcript/TranscriptWaiting.svelte";
  import {
    type ComposerBinding,
    composerBindings,
    provideServedBindings,
  } from "./composer-dock.svelte";
  import DockComposer from "./DockComposer.svelte";
  import DropPreview from "./DropPreview.svelte";
  import { paneDropTarget } from "./dnd.svelte";
  import { builtPanes, settling, slot } from "./dock.svelte";
  import FocusRail from "./FocusRail.svelte";
  import { fullSize } from "./full-size.svelte";
  import { createSwipe } from "./gesture.svelte";
  import { gridView } from "./grid-view.svelte";
  import { layoutPolicy } from "./layout-policy.svelte";
  import PaneRoot from "./PaneRoot.svelte";
  import PaneTabs from "./PaneTabs.svelte";
  import { PANE_BOX, paneKey, paneProps, regionFailed } from "./pane-root";
  import { type ProjectSeed, takeProjectSeed } from "./project-seed";
  import { projectOfTab } from "./tabs";
  import { warm } from "./warm.svelte";
  import { type LeafNode, workspace } from "./workspace.svelte";

  let {
    leaf,
    /** Only the phone's single group takes the swipe. */
    swipeable = false,
    /**
     * The group in front, in the server's paint, before the page can say
     * whether its tabs are swiped (`swipeable`): its tabs stand on the strip
     * they will be swiped on from the first paint (`pager`). Given it only by
     * the page, WebKit moved the scroller in the tab in front from one layer
     * to another, and a conversation flicked as its page loaded stopped there
     * (586 to 781px of a flick, 1,670 to 1,989 with the layer there from the
     * start; iOS 27.3).
     */
    sides = false,
    /**
     * The top bar is drawing this group's tabs, and the group draws none of
     * its own; `"wide"`, only on the wide side of the narrow line, the group
     * drawing its own on the narrow side (the server's paint, before the
     * page has asked the line: PaneGrid `sides`).
     */
    hosted = false,
  }: {
    leaf: LeafNode;
    swipeable?: boolean;
    sides?: boolean;
    hosted?: boolean | "wide";
  } = $props();

  /**
   * The contexts a pane is rendered with on the server: the surface's, as
   * `PaneHost` hydrates it with in the browser, so read before this group
   * adds its own.
   */
  const served = browser ? undefined : provideServedBindings();
  const paneContext = browser ? undefined : new Map(getAllContexts());

  const swipe = createSwipe(() => leaf.id);
  /** The group's tabs are swiped, and a tap's switch settles as a swipe does. */
  const parks = $derived(swipeable);
  /** Full size, this group's project in front: its strip is put away. */
  const bare = $derived(
    fullSize.on &&
      workspace.focusedLeafId === leaf.id &&
      projectOfTab(leaf.active) !== null
  );

  /**
   * The server's read of a project's page, for the tab that page named:
   * claimed once in the browser (project-seed.ts), read off this render's
   * own data on the server.
   */
  const seedFor = (projectId: string): ProjectSeed | null => {
    if (browser) {
      return takeProjectSeed(projectId);
    }
    const { seed } = page.data;
    return seed?.id === projectId ? seed : null;
  };

  /**
   * The server's first screens, one a conversation it draws a pane for: the
   * address's (or the one the layout landed the board's address on), and
   * each other group's chosen tab beside it (+page.server.ts).
   */
  const servedTails = $derived(page.data.tails ?? []);

  /** The active conversation, as this group's composer writes to it; none when it cannot be written to. */
  const bound = $derived(
    leaf.active ? composerBindings.get(leaf.active) : undefined
  );
  /**
   * What the dock's composer reads: the active conversation's bindings, kept
   * as last lent while the composer goes. Its own deferred reads (a font
   * load re-fitting its hint, queued as it mounts) can land after the
   * binding is gone in the same tick, before the composer is torn down: a
   * session restarting under another account drops its binding so.
   */
  let lent = $state.raw<ComposerBinding | undefined>(untrack(() => bound));
  $effect.pre(() => {
    if (bound) {
      lent = bound;
    }
  });
  /**
   * What queues on every tab here that can be written to, each pile kept
   * built on the composer's stack (Composer `StackRow`): a switch shows the
   * next one's.
   */
  const stacks = $derived(
    leaf.tabs.flatMap((id): StackRow[] => {
      const binding = composerBindings.get(id);
      return binding ? [stackRowOf(id, binding)] : [];
    })
  );
  function stackRowOf(id: string, binding: ComposerBinding): StackRow {
    return {
      ask: binding.ask,
      id,
      awayNote: binding.awayNote,
      layers: binding.layers,
      offer: binding.offer,
      riders: binding.riders,
      trayStands: binding.trayStands,
    };
  }

  const viewId = $derived(leaf.active ?? "");
  /**
   * The tabs stand side by side in a scroller of their own, the phone's
   * strip (gesture.svelte.ts, design.css `pager`): where the group is
   * swiped, and in the server's paint, before the page can say whether it
   * is, on the side of the narrow line or a touch screen, where it will be.
   */
  const pager = $derived(parks || sides);
  /**
   * The server's paint stands the tab in front at the strip's start, which
   * the strip takes back as it first stands at it (gesture.svelte.ts
   * `surface`): said once, as the group is first drawn, and never again.
   */
  const unscrolled = untrack(() => pager);
  /**
   * Each tab's share of the strip, in percent of its track, and where the
   * strip's slots and stops stand: written on each box as its own
   * `--pager-left` and `--pager-width`, which are not inherited (design.css
   * `pager`). Read off custom properties on the strip (`--tabs`, `--front`),
   * each change (the tab in front moving on every switch, a tab opening)
   * restyled every element of the pane in front and the composer under the
   * strip, 1,803 elements in the press that shows a conversation (36ms at 1x
   * CPU). The server's paint stands the tab
   * in front at the start: each slot moved back by the screens before the
   * tab in front as the group is first drawn (`--pager-from`, design.css
   * `pager`), a value that never changes.
   */
  const share = $derived(pager ? 100 / Math.max(1, leaf.tabs.length) : 0);
  const firstFront = untrack(() => Math.max(0, leaf.tabs.indexOf(viewId)));
  const stripAt = (index: number): string => `${index * share}%`;
  /** Where the composer's piles lie on the strip: each at its tab's screen, as its pane is (ComposerStack). */
  const pileStrip: StackStrip = {
    left: (id) => {
      const at = leaf.tabs.indexOf(id);
      return at < 0 ? undefined : stripAt(at);
    },
    get width() {
      return stripAt(1);
    },
    near: (id) =>
      leaf.tabs.includes(id) &&
      Math.abs(leaf.tabs.indexOf(id) - leaf.tabs.indexOf(viewId)) === 1,
  };
  /** The group has its own strip, which the phone's bar floats over, its toggle under the strip. */
  const railFloats = $derived(!(hosted === true || bare));
  /** Whether the reader's keyboard belongs to this group. */
  const isFocusedLeaf = $derived(workspace.focusedLeafId === leaf.id);
  /**
   * This group's chosen tab is the one seen: every group's on a grid; on a
   * deck, which draws one group at a time and keeps the others mounted,
   * the focused group's alone (ProjectPage `front`).
   */
  const seen = $derived(isFocusedLeaf || !layoutPolicy.deck);
  /**
   * The focus rail marks which group the keyboard is in, so it shows only
   * when there is another group on screen to tell it from. With one group
   * (an unsplit desk), or one shown at a time (a phone's deck, however many
   * it holds), it would be a line down the edge saying nothing; in Full size
   * this group alone is drawn, so neither has it.
   */
  const railShown = $derived(
    isFocusedLeaf &&
      workspace.leaves.length > 1 &&
      !layoutPolicy.deck &&
      !fullSize.on
  );

  /* ── Slots ─────────────────────────────────────────────────────────
     A tab's slot is made the first time the tab is drawn: chosen, or
     uncovered by a swipe's finger (gesture.svelte.ts `drawn`). Then it is
     kept, put away while another tab is in front, so a return, or a swipe
     that uncovers it, finds it as it was left and builds nothing. A tab
     never drawn is never built: nothing is built in the background for a
     visit or a swipe that may not come. Where the panes slide, a slot whose
     conversation was never built shows the transcript's bones, cheap to
     draw in the drag's frame, and the conversation is built once the
     finger lets go (PaneHost), while the settle runs on the compositor.
     Built, it draws its own wait, so one skeleton stands in a slot. */

  // Seeded with the showing tab so the server and the first client render
  // agree; the effect below adds each tab as it is first drawn.
  let mounted = $state<string[]>(
    untrack(() => (leaf.active ? [leaf.active] : []))
  );
  /** The tab the server drew its pane for: its slot holds the server's pane, never bones. */
  const servedTab = untrack(() => leaf.active);

  $effect.pre(() => {
    const ids = [viewId, ...swipe.drawn];
    untrack(() => {
      for (const id of ids) {
        if (id && !mounted.includes(id)) {
          mounted.push(id);
        }
      }
    });
  });
  /**
   * The slots in the stack: those kept, and the tab in front or one a
   * motion draws for the first time, in the same flush as the switch or
   * the motion asks for it (a switch's settle moves the slot it lands on as
   * the switch renders), ahead of the effect above keeping it.
   */
  const slotted = $derived([
    ...new Set([...mounted, viewId, ...swipe.drawn].filter(Boolean)),
  ]);

  /* ── The switch ────────────────────────────────────────────────────
     Where the group can be swiped, a tab chosen any other way — a tap on
     the strip, a key, a jump — lands the way a swipe does: the panes slide
     by their distance on the swipe's own spring (gesture.svelte.ts,
     `prepare` and `arrive`). Elsewhere the arriving transcript glides in
     from the side of the tab it came from and fades up, over --duration-slow on
     --ease-drawer (the app's own curve), so the eye reads which
     way it went. The side is read off the strip as it was before the
     switch, so a tab that closed still says where it stood. Only the
     showing transcript is painted there, so it alone moves. */
  let stack = $state<HTMLElement>();
  /** What the group last showed, and its strip then. Not reactive: only the effects below read them. */
  let shownId = untrack(() => viewId);
  let shownTabs = untrack(() => [...leaf.tabs]);
  /** A switch between two tabs that were both already in the strip, the one left still open. */
  const tabSwitch = (from: string, to: string) =>
    from !== to && leaf.tabs.includes(from) && shownTabs.includes(to);

  /**
   * Which way the last switch went along the strip: 1 to a tab on the
   * right, -1 to one on the left, 0 when either end is not on it. Read off
   * the strip as it was, else as it is, and set before the switch renders,
   * so the composer handed the new draft in that same pass knows the side.
   */
  let switchDir = $state(0);

  /**
   * The tab a swipe's settle is leaving, until the settle lands: it stays
   * out of `inert` until then. `inert` is an inherited style (CSS
   * `interactivity`): set on a pane in the release's own flush, it restyled
   * and repainted the whole pane leaving, in the frame the settle waits on
   * to start (WebKit: about 4ms of style and the pane's every row painted
   * again, of a 90-140ms release frame). Set once the settle lands, nothing
   * is moving; the pane is off screen by then and was out of reach the
   * whole settle.
   */
  let outgoing = $state<string | null>(null);

  /**
   * The last switch's transcript motion, for the composer: it keeps the
   * height it had until `done`, so a field fitting the new draft never
   * moves a transcript that is still sliding in. `done` settles when the
   * glide or the swipe's settle lands, at once when none runs, and when a
   * newer switch takes over; `ms` is how long the motion has left.
   */
  let landing = $state<{ done: Promise<void>; ms: () => number }>({
    done: Promise.resolve(),
    ms: () => 0,
  });
  let landed: () => void = () => undefined;

  /* ── The composer ──────────────────────────────────────────────────
     A root of its own (DockComposer), drawn by the server from the binding
     its active pane lent there (`ServedBindings`), and made live here once
     the pane, hydrated after the page, lends it again: on the server's
     nodes, so the composer the first paint showed is the one typed in. A
     binding lent later is mounted; one withdrawn takes it down. */

  /** What the composer is handed, read live; `binding` the conversation it writes to. */
  const dockProps = (binding: () => ComposerBinding) => ({
    get lent() {
      return binding();
    },
    get held() {
      return swipe.moving;
    },
    get landing() {
      return landing;
    },
    get stacks() {
      return browser ? stacks : [stackRowOf(viewId, binding())];
    },
    get showing() {
      return viewId;
    },
    get switchDir() {
      return switchDir;
    },
    get strip() {
      return pager ? pileStrip : undefined;
    },
  });

  /**
   * On the server, the composer's props once the active pane has lent its
   * binding: none for a project's tab, or a pane that takes no messages.
   */
  const servedDock = browser
    ? null
    : (async () => {
        const id = untrack(() => leaf.active);
        if (!(served && id) || projectOfTab(id)) {
          return null;
        }
        const binding = await served.when(id);
        return binding ? dockProps(() => binding) : null;
      })();

  const composing = $derived(Boolean(bound && lent));
  /** The composer's props in the browser, its group's binding read live. */
  const dockLive = dockProps(() => lent as ComposerBinding);

  // Before the switch renders, so what the settle paints is decided in the
  // same pass as the switch itself and no pane is revealed and hidden again.
  $effect.pre(() => {
    const id = viewId;
    untrack(() => {
      // Shown, it is no longer reached for (warm.svelte.ts `reached`).
      if (id) {
        warm.chosen(id);
      }
      const from = shownId;
      if (!(from && id) || from === id) {
        return;
      }
      const order = [shownTabs, leaf.tabs].find(
        (tabs) => tabs.includes(from) && tabs.includes(id)
      );
      switchDir = order
        ? Math.sign(order.indexOf(id) - order.indexOf(from))
        : 0;
      landed();
      const settle = swipeable && tabSwitch(from, id);
      landing = {
        done: new Promise((resolve) => {
          landed = resolve;
        }),
        ms: () => (settle ? swipe.settleMs : dur("--duration-slow")),
      };
      if (settle) {
        swipe.prepare(from, id);
        outgoing = from;
      }
    });
  });

  // A swipe's settle has landed.
  $effect(() => {
    if (swipeable && !swipe.moving) {
      untrack(() => {
        landed();
        outgoing = null;
      });
    }
  });

  /** The conversation gliding in from its tab's side, until it has landed. */
  let gliding = $state.raw<{ from: number; id: string } | null>(null);
  $effect(() => {
    const id = viewId;
    const tabs = [...leaf.tabs];
    untrack(() => {
      const from = shownId;
      const settle = swipeable && tabSwitch(from, id);
      shownId = id;
      shownTabs = tabs;
      if (!(from && id) || from === id) {
        return;
      }
      if (settle) {
        swipe.arrive(from, id);
        if (!swipe.moving) {
          landed();
          outgoing = null;
        }
        return;
      }
      const done = landed;
      if (!(switchDir && stack && motionOk.current)) {
        done();
        return;
      }
      const glide = { from: switchDir, id };
      gliding = glide;
      tick()
        .then(() => {
          const pane = stack?.querySelector(
            `[data-slot="pane"][data-pane="${CSS.escape(id)}"]`
          );
          return pane ? styleRan(pane) : undefined;
        })
        .then(() => {
          if (gliding === glide) {
            gliding = null;
          }
          done();
        });
    });
  });

  $effect(() => {
    const open = new Set(leaf.tabs);
    untrack(() => {
      const keep = mounted.filter((id) => open.has(id));
      if (keep.length !== mounted.length) {
        mounted = keep;
      }
    });
  });
</script>

<!-- The whole group answers to a click by taking focus, so typing goes where
     the reader just looked. `focusin` rather than `click`: reaching the
     composer with the keyboard should move focus too. -->
<!-- A split pane can be 370px wide inside a 1400px window, so the chrome
     inside it has to answer to the PANE, not the viewport. Viewport media
     queries are the wrong instrument here and produce exactly what they did
     before this: a full-width identity bar clipped in half. -->
<!-- The session pane stands at its own level on the surface ladder
     (tokens.css `level-pane`): level 1, a step above the shell's ground (the
     page's, level 0) in both schemes, so it reads as the one raised surface
     beside the rail, and what is lifted in it (the
     reader's run, a chip, a control) stands a real step above it. -->
<LadderRoot
  as="section"
  data-slot="leaf"
  data-leaf={leaf.id}
  {@attach gridView.box(leaf.id)}
  onfocusincapture={() => workspace.focus(leaf.id)}
  onpointerdowncapture={() => workspace.focus(leaf.id)}
>
  <FocusRail shown={railShown} />

  <!-- Full size puts the strip away with the rail (full-size.svelte.ts). -->
  {#if railFloats}
    <div class={["contents", hosted === "wide" && "wide:hidden"]} data-chrome>
      <RegionBoundary barOver face="strip" part="tabs">
        <PaneTabs {leaf} travel={swipe.travel} />
      </RegionBoundary>
    </div>
  {/if}

  <!-- Where a dropped conversation would go, shown as the shape it would
       take: half the group when a split is on offer, the whole of it when
       the drop would simply join these tabs. The indicator and the hitbox
       read the same 25% band, so the picture cannot promise something the
       drop will not do. One box, so moving between halves morphs it from
       one shape to the next instead of swapping boxes. -->
  <DropPreview leafId={leaf.id} />

  <!-- What stands under the strip: the conversations, and the composer over
       them. The composer's column runs from this box's top, so nothing it
       stands up (the away note, a grown ask, a layer) reaches the strip
       or the phone's bar floating over it. On a phone the sidebar's toggle
       and the pane's float at its two top corners (RailFloat, SideSplit),
       and what it holds clears their row at rest (`--head-room`), whether
       or not the conversation has a pane: added as its first thing to show
       came, the room left a conversation read at its end 44px short of it. -->
  <div
    data-slot="under-strip"
    class={[
      "relative flex min-h-0 min-w-0 flex-auto flex-col",
      railFloats && "max-desk:clears-band max-phone:clears-bar-float",
    ]}
  >
    {#if railFloats}
      <RailFloat />
    {/if}
    <!-- A slot for each tab chosen so far. Only the tab in front is shown;
         where the strip can be swiped, a motion also shows what it moves:
         the neighbour a finger uncovers, and the tab a switch leaves, until
         it lands (gesture.svelte.ts `drawn`). -->
    <!-- The phone's strip: a slot per tab, in the strip's order, the scroller
         the finger moves (`pager`); in the server's paint it stands the tab
         in front at its start (`data-unscrolled`), as the page then stands
         the scroller at it. A desktop pane is stacked in one place and never
         promoted: a transcript held on its own GPU layer cannot snap its
         text to the pixel grid, and wherever the rail's width leaves the
         pane on a fractional x the whole transcript reads soft and hazy. The
         switch glide promotes the pane only for its 260ms. -->
    <div
      data-slot="stack"
      data-swipe={parks || undefined}
      data-sides={sides || undefined}
      data-pager={pager || undefined}
      data-unscrolled={unscrolled || undefined}
      class="group/stack relative flex min-h-0 min-w-0 flex-auto fold-flat pager"
      style:--pager-from={unscrolled ? `${-firstFront * 100}%` : undefined}
      data-drop-leaf={leaf.id}
      bind:this={stack}
      {@attach swipe.surface(() => swipeable)}
      {@attach paneDropTarget(() => leaf.id)}
    >
      <div
        data-slot="pager-track"
        class={pager ? "pager-track" : "contents"}
        style:--pager-width={pager ? `${leaf.tabs.length * 100}%` : undefined}
      >
        {#if pager}
          <!-- Where the strip stops: one screen each, in the tabs' order. -->
          {#each leaf.tabs as stop, at (stop)}
            <div
              aria-hidden="true"
              class="pager-stop"
              style:--pager-left={stripAt(at)}
              style:--pager-width={stripAt(1)}
            ></div>
          {/each}
        {/if}
        {#each slotted as paneId (paneId)}
          {const isActive = $derived(paneId === viewId)}
          {const shown = $derived(
            isActive || (parks && swipe.drawn.includes(paneId))
          )}
          {const laidOut = $derived(
            settling.has(paneId) || warm.holds(leaf.id, paneId)
          )}
          <!-- Inert only where it is drawn and not the one being worked in: a
             swipe's neighbours. A pane put away is out of reach already —
             skipped content "must not be accessible to user-agent features,
             such as find-in-page, tab-order navigation, etc., nor be selectable
             or focusable" (`content-visibility: hidden`, `.pane-hidden`) — and a
             pane laid out off screen is hidden (`.pane-settling`). Said again
             with `inert`, an inherited style (CSS `interactivity`), every switch
             set and lifted it on two panes, restyling each of their elements.
             The pane's own box, skipped or not, still takes the pointer over
             the one shown, so a pane put away is clipped to nothing
             (`clipped-away`), which hit-testing honours: `pointer-events`,
             inherited, restyled every element of both panes a switch, the
             one shown in its frame and the one put away once its loops were
             asked for (`holdSkipped`; 25,435 elements, 227ms at 1x, with a
             Changes tab of 810 files in each). -->
          <!-- Put away, it is also `data-offscreen` (motion/rest.ts): a skipped
             subtree still runs its loops, and a skeleton's sweep went on in a
             pane put away (tab-return, leg 3), so design.css's rest rule takes
             them off the animation path. Set
             and lifted with `.pane-hidden`; the skip holds back the loops'
             restyle under it, so the pane asks its loops' style once it has
             painted (`holdSkipped`). Laid out off screen (`.pane-settling`:
             its transcript built and not yet drawn) it is `data-offscreen`
             too: invisible, its veil's skeletons pulsed on, each one restyled
             every frame (3-5ms of style a frame, when every pane still to
             draw was laid out, a dozen at once for the first half minute of
             a 29-tab layout). -->
          <div
            data-arriving={gliding?.id === paneId || undefined}
            data-pane-settling={(!shown && laidOut) || undefined}
            data-pane-hidden={!(shown || laidOut) || undefined}
            data-offscreen={!shown || undefined}
            data-slot="pane"
            class={[
              "travels travels-from-side absolute inset-0 flex data-pane-hidden:clipped-away data-pane-hidden:content-visibility-hidden data-pane-settling:invisible",
              pager && "pager-slot",
            ]}
            data-pane={paneId}
            style:--pager-left={pager
              ? stripAt(leaf.tabs.indexOf(paneId))
              : undefined}
            style:--pager-width={pager ? stripAt(1) : undefined}
            inert={shown && !isActive && paneId !== outgoing}
            style:--arrive-side={gliding?.id === paneId
              ? gliding.from
              : undefined}
            {@attach slot(() => ({
              id: paneId,
              front: {
                shown,
                active: isActive,
                focused: isActive && isFocusedLeaf,
                seen,
              },
            }))}
            {@attach holdSkipped(!(shown || laidOut))}
            {@attach land(() => (isActive ? `pane:${paneId}` : undefined), {
              mode: "clip",
            })}
            {@attach edgePull}
          >
            {#if projectOfTab(paneId)}
              <!-- A project's tab: its page, drawn here while it is shown and
                 read again as it comes back, as it was left (ProjectPage
                 `here`); the server's read of the page entered at claimed
                 once (project-seed.ts). -->
              {#if shown}
                {const projectId = $derived(projectOfTab(paneId) ?? "")}
                <div
                  class="flex min-h-0 min-w-0 flex-1 flex-col under-bar-float"
                >
                  <RegionBoundary face="page" part="page">
                    <LateModule load={projectPage}>
                      {#snippet children({ default: ProjectPage })}
                        <ProjectPage
                          front={isActive && seen}
                          {projectId}
                          seed={seedFor(projectId)}
                        />
                      {/snippet}
                    </LateModule>
                  </RegionBoundary>
                </div>
              {/if}
            {:else}
              <!-- Sliding in before its conversation is built (a neighbour a
                 finger uncovers, a tab tapped for the first time): its
                 transcript's bones, until the pane stands and draws its own,
                 which alone know what stands beside the transcript and under
                 it. -->
              {#if parks && paneId !== servedTab && shown && !builtPanes.has(paneId)}
                <div
                  class="pointer-events-none absolute inset-0 z-2 flex flex-col under-bar-float"
                  data-slot="pane-bones"
                >
                  <TranscriptWaiting grace={false} />
                </div>
              {/if}
              <!-- A conversation: the server draws its pane here as a root of
                 its own (ServedRoot), which PaneHost hydrates on these nodes
                 and docks; a pane opened later PaneHost mounts. -->
              <ServedRoot
                boxClass={PANE_BOX}
                component={PaneRoot}
                context={paneContext}
                idPrefix={servedPrefix(paneKey(paneId))}
                key={paneKey(paneId)}
                rendered={() => served?.settle(paneId)}
                props={paneProps(paneId, {
                  front: () => ({
                    shown,
                    active: isActive,
                    focused: isActive && isFocusedLeaf,
                    seen,
                  }),
                  held: () => true,
                  tail: () =>
                    servedTails.find((tail) => tail.viewId === paneId) ?? null,
                })}
              />
            {/if}
          </div>
        {/each}

        <!-- Over the transcript's share of the group: a side preview beside
           the transcript keeps the rest. On the phone's strip it lies over
           the strip's whole track (`pager-composer`): its pill stands still
           as the strip moves and each pile goes with its pane (Composer's
           dock), and a sideways drag that starts on it or on a card moves
           the strip as any other does. The composer's root (DockComposer),
           drawn here by the server and hydrated in its pane's task
           (PaneHost), as the pane lends it its binding. -->
        <div class={pager ? "pager-composer" : "contents"}>
          <OwnRoot
            about="Group composer"
            boxClass="contents"
            component={DockComposer}
            failed={regionFailed}
            key="composer:{leaf.id}"
            live={composing}
            props={dockLive}
            served={servedDock ?? Promise.resolve(null)}
            part="composer-root"
          />
        </div>
      </div>
    </div>
  </div>
</LadderRoot>
