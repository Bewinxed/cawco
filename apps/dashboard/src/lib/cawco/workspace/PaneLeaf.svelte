<script lang="ts" module>
  /**
   * A project's page, loaded as a project's tab first draws it: its views
   * (the board's flow, the calendar, the tables, the media players) are
   * 2.7 MB of source no conversation draws, which the session page loaded
   * and ran before its first frame. The server awaits it as it draws a
   * project's tab (the template's `await`), so its first paint stands as
   * before, and the page keeps the server's while it loads.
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
  import { flushSync, getAllContexts, untrack } from "svelte";
  import type { TransitionConfig } from "svelte/transition";
  import {
    edgeVariants,
    standOnPane,
  } from "#lib/components/ui/elevated/index.js";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import {
    dur,
    ease,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { land } from "#lib/platform/motion/share.svelte.js";
  import ServedRoot from "#lib/platform/served-root/ServedRoot.svelte";
  import {
    claimIn,
    servedPrefix,
    type TakenRoot,
    takeRoot,
  } from "#lib/platform/served-root/served-root.js";
  import { browser } from "$app/env";
  import { page } from "$app/state";
  import RegionBoundary from "../RegionBoundary.svelte";
  import type { TrayRow } from "../transcript/offer-stack.svelte";
  import {
    type ComposerBinding,
    composerBindings,
    provideServedBindings,
  } from "./composer-dock.svelte";
  import DockComposer from "./DockComposer.svelte";
  import { dropHint, paneDropTarget } from "./dnd.svelte";
  import { letGo, settling, slot } from "./dock.svelte";
  import { fullSize } from "./full-size.svelte";
  import { createSwipe } from "./gesture.svelte";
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
    /** The top bar is drawing this group's tabs; the group draws none of its own. */
    hosted = false,
  }: { leaf: LeafNode; swipeable?: boolean; hosted?: boolean } = $props();

  /**
   * The contexts a pane is rendered with on the server: the surface's, as
   * `PaneHost` hydrates it with in the browser, so read before this group
   * adds its own.
   */
  const served = browser ? undefined : provideServedBindings();
  const paneContext = browser ? undefined : new Map(getAllContexts());

  // What rises in the pane climbs from its own split level (`level-pane`).
  standOnPane();

  const swipe = createSwipe(() => leaf.id);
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
   * The row above the composer of every tab here that can be written to,
   * each kept built (Composer `TrayRow`): a switch shows the next one's.
   */
  const trayRows = $derived(
    leaf.tabs.flatMap((id): TrayRow[] => {
      const binding = composerBindings.get(id);
      return binding ? [trayRowOf(id, binding)] : [];
    })
  );
  function trayRowOf(id: string, binding: ComposerBinding): TrayRow {
    return { id, prompts: binding.prompts, delegatesOf: binding.delegatesOf };
  }

  /**
   * What a drop hovering this group would do, as the box it would fill:
   * half the group when a split is on offer, the whole of it when the drop
   * would join these tabs, nothing when no drop is over it.
   */
  const INSETS = {
    left: "0 50% 0 0",
    right: "0 0 0 50%",
    top: "0 0 50% 0",
    bottom: "50% 0 0 0",
  } as const;
  const previewInset = $derived.by(() => {
    const edge = dropHint.splits(leaf.id);
    if (edge) {
      return INSETS[edge];
    }
    return dropHint.joins(leaf.id) ? "0" : null;
  });
  /** The preview fades at the control tier. Opacity only, so it runs with or without motion. */
  function previewFade(_node: Element): TransitionConfig {
    return {
      duration: dur("--duration-fast"),
      easing: easeOut,
      css: (t) => `opacity: ${0.9 * t}`,
    };
  }

  const viewId = $derived(leaf.active ?? "");
  const activeIndex = $derived(leaf.tabs.indexOf(viewId));
  /** A pane's distance from the active tab along the strip; nowhere, with no tab showing. */
  const deltaOf = (paneId: string) =>
    activeIndex < 0 ? Number.NaN : leaf.tabs.indexOf(paneId) - activeIndex;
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
   * when there is another group to tell it from. With one group (a phone's
   * deck, an unsplit desk) it would be a line down the edge saying nothing;
   * in Full size this group alone is drawn, so neither has it.
   */
  const railShown = $derived(
    isFocusedLeaf && workspace.leaves.length > 1 && !fullSize.on
  );

  /* ── Slots ─────────────────────────────────────────────────────────
     The showing tab first, then every other open tab in the background,
     and kept, so neither a first visit nor a return waits on a mount. A
     group that swipes builds only the neighbours a swipe draws, and keeps
     only those and the tabs it showed last (`KEEP`). */

  /**
   * A swipe group keeps built the tabs a swipe draws (the one shown and its
   * neighbours) and the `KEEP` it showed last, and lets the rest go. Every
   * open tab kept built, a phone's page grew by a whole transcript each time
   * a swipe reached a tab it had not built (22 tabs on the phone bench: 1.3MB
   * of script heap and about 1,000 nodes a tab, each following its stream),
   * until iOS Safari killed it. Our call: four, so going back and forth
   * between a handful of conversations builds nothing again.
   */
  const KEEP = 4;
  /** The tabs this group showed, the latest first. */
  let lastShown: string[] = untrack(() => (leaf.active ? [leaf.active] : []));
  /** Whether a tab stays built: every one where the group does not swipe. */
  const kept = (id: string, at: number) =>
    !swipeable ||
    at < 0 ||
    Math.abs(leaf.tabs.indexOf(id) - at) <= 1 ||
    lastShown.includes(id);

  // Seeded with the showing tab so the server and the first client render
  // agree; later tabs are added by the effects below.
  let mounted = $state<string[]>(
    untrack(() => (leaf.active ? [leaf.active] : []))
  );

  $effect.pre(() => {
    const id = viewId;
    if (!id) {
      return;
    }
    untrack(() => {
      if (!mounted.includes(id)) {
        letGo.delete(id);
        mounted.push(id);
      }
    });
  });

  /**
   * Mount every other open conversation in the background, nearest first,
   * one at a time, once the showing one has settled. A tab clicked for the
   * first time after a reload then finds its pane already built and its
   * history already fetched, and the switch only reveals it; mounting it on
   * the click put the whole pane — fetch, rows, virtualiser — between the
   * click and the paint. Nearest first also parks the swipe neighbours
   * before anything further away. One pane per slot, so no single task
   * carries more than one mount.
   *
   * Each mount is a whole transcript built in one task, ~100ms on a long
   * one, and a click that lands during it waits for it. So they start only
   * once the strip has been left alone for `QUIET` — every open, close or
   * switch starts the wait again — and stand `GAP` apart, so a hand going
   * back to the strip mid-queue finds the page free more often than not.
   * Where the group swipes, the first of them is a neighbour the next swipe
   * reveals, so the queue starts at once there (`SOON`).
   */
  const QUIET = 800;
  const SOON = 120;
  const GAP = 300;
  $effect(() => {
    const here = leaf.active;
    if (!here) {
      return;
    }
    const at = leaf.tabs.indexOf(here);
    const queue = leaf.tabs
      .filter((id) => id !== here && kept(id, at))
      .sort(
        (a, b) =>
          Math.abs(leaf.tabs.indexOf(a) - at) -
          Math.abs(leaf.tabs.indexOf(b) - at)
      );
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      untrack(() => {
        const id = queue.find((q) => !mounted.includes(q));
        if (!id) {
          return;
        }
        letGo.delete(id);
        mounted.push(id);
        timer = setTimeout(next, GAP);
      });
    };
    timer = setTimeout(next, swipeable ? SOON : QUIET);
    return () => clearTimeout(timer);
  });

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
    get trayRows() {
      return browser ? trayRows : [trayRowOf(viewId, binding())];
    },
    get showing() {
      return viewId;
    },
    get switchDir() {
      return switchDir;
    },
  });

  /** The composer's ids, the server's and the hydrated one's alike. */
  const composerPrefix = $derived(servedPrefix(`composer:${leaf.id}`));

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

  /** The contexts the composer is made with: this group's, as the server rendered it with. */
  const composerContext = getAllContexts();
  let dockHost = $state<HTMLElement>();
  const composing = $derived(Boolean(bound && lent));
  $effect(() => {
    const host = dockHost;
    if (!(host && composing)) {
      return;
    }
    return untrack(() => {
      const claimed = claimIn(host);
      const box =
        claimed ??
        host.appendChild(
          Object.assign(document.createElement("div"), {
            className: "contents",
          })
        );
      let root: TakenRoot | null = null;
      const take = () => {
        root = takeRoot(DockComposer, {
          about: "Group composer",
          box,
          context: composerContext,
          failed: regionFailed,
          props: dockProps(() => lent as ComposerBinding),
          served: claimed !== null,
        });
      };
      // The server's composer is hydrated in a task of its own after its
      // pane's (PaneHost), with the page still drawing the server's
      // answers: in the pane's task, its tray's chips and their fit took
      // that task past 50ms.
      let task: ReturnType<typeof setTimeout> | undefined;
      let release = (): void => undefined;
      if (claimed) {
        release = firstRender.keep();
        task = setTimeout(() => {
          take();
          flushSync();
          release();
        });
      } else {
        take();
      }
      return () => {
        clearTimeout(task);
        release();
        root?.destroy();
        box.remove();
      };
    });
  });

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
      }
    });
  });

  // A swipe's settle has landed.
  $effect(() => {
    if (swipeable && !swipe.moving) {
      untrack(() => landed());
    }
  });

  // The glide is started in the next frame's callbacks, never in the task
  // that made the switch: the pane it moves is found and animated before
  // that frame's style, so the first frame the arriving transcript paints is
  // already the glide's first.
  $effect(() => {
    const id = viewId;
    const tabs = [...leaf.tabs];
    let frame = 0;
    /** This switch's landing, until its glide has started. */
    let unstarted: (() => void) | null = null;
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
        }
        return;
      }
      const track = stack;
      const dir = switchDir;
      if (!(dir && track && motionOk.current)) {
        landed();
        return;
      }
      const done = landed;
      unstarted = done;
      frame = requestAnimationFrame(() => {
        unstarted = null;
        const glide = track
          .querySelector<HTMLElement>(
            `:scope > [data-slot="pane"][data-pane="${CSS.escape(id)}"]`
          )
          ?.animate(
            [
              {
                transform: `translateX(calc(calc(var(--spacing) * 10) * ${dir}))`,
                opacity: 0.4,
              },
              { transform: "none", opacity: 1 },
            ],
            { duration: dur("--duration-slow"), easing: ease("--ease-drawer") }
          );
        if (glide) {
          glide.finished.then(done, done);
        } else {
          done();
        }
      });
    });
    // A glide that never started never lands: its composer lets go now.
    return () => {
      cancelAnimationFrame(frame);
      unstarted?.();
    };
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

  // A swipe group lets go of each conversation it no longer keeps once its
  // swipe has landed (never mid-settle, while a pane it moves may be one):
  // the host takes its pane down (PaneHost), and a swipe back builds it
  // again from what the stores hold.
  $effect(() => {
    const id = viewId;
    if (!swipeable || swipe.moving) {
      return;
    }
    const at = activeIndex;
    // A far tap's pane leaving is drawn beside the new one for its settle.
    const { leaving } = swipe;
    untrack(() => {
      if (id) {
        lastShown = [id, ...lastShown.filter((one) => one !== id)].slice(
          0,
          KEEP
        );
      }
      const far = mounted.filter((one) => !kept(one, at) && one !== leaving);
      if (far.length === 0) {
        return;
      }
      for (const one of far) {
        letGo.add(one);
      }
      mounted = mounted.filter((one) => !far.includes(one));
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
<!-- The session pane stands at its own split level on the surface ladder
     (tokens.css `level-pane`): its ground is bg-2, level -1 by day and 1 by
     night, so what is lifted in it (the reader's run, a chip, a control)
     stands a real step above it in both schemes. -->
<section
  data-slot="leaf"
  class="@container/leaf level-pane relative flex min-h-0 min-w-0 flex-auto flex-col overflow-hidden bg-(--ground)"
  data-leaf={leaf.id}
  onfocusincapture={() => workspace.focus(leaf.id)}
  onpointerdowncapture={() => workspace.focus(leaf.id)}
>
  <!-- The focus mark is graphite, never the accent: the one loud colour in
       this product means a session is asking for something, and "you are
       typing here" must not compete with it. Said on the mark itself: said
       on the group, every focus change invalidated the group's whole
       subtree, both panes and their composer. Which group the keyboard
       belongs to, said without colour: a hairline rail down the leading
       edge, and nothing at all on the others. Rank by position and weight —
       the accent budget belongs to "needs you". -->
  <span
    data-pane-leaf-shown={railShown || undefined}
    data-slot="rail"
    aria-hidden="true"
    class="pointer-events-none absolute inset-y-0 start-0 z-2 w-space-1 bg-tx-2 opacity-0 data-pane-leaf-shown:opacity-50 motion-safe:transition-[opacity] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
  ></span>

  <!-- Full size puts the strip away with the rail (full-size.svelte.ts). -->
  {#if !(hosted || bare)}
    <RegionBoundary barOver face="strip" part="tabs">
      <PaneTabs {leaf} travel={swipe.travel} />
    </RegionBoundary>
  {/if}

  <!-- Where a dropped conversation would go, shown as the shape it would
       take: half the group when a split is on offer, the whole of it when
       the drop would simply join these tabs. The indicator and the hitbox
       read the same 25% band, so the picture cannot promise something the
       drop will not do. One box, so moving between halves morphs it from
       one shape to the next instead of swapping boxes. -->
  {#if previewInset}
    <!-- Graphite and a hairline, never the accent — a drop preview is
         structure being proposed, not a session asking for something. -->
    <div
      data-slot="drop-preview"
      aria-hidden="true"
      class={[
        "pointer-events-none absolute z-3 bg-ui opacity-90 motion-safe:transition-[inset] motion-safe:duration-(--duration-base) motion-safe:ease-in-out",
        edgeVariants({ rise: "flat" }),
      ]}
      style:inset={previewInset}
      transition:previewFade
    ></div>
  {/if}

  <!-- Every open conversation has a slot, built in the background. Where
       the strip can be swiped, the two neighbours are also painted, parked
       either side, so a swipe reveals a current transcript; a pointer
       cannot swipe, so elsewhere only the active pane is shown. The ones a
       committed swipe or a tap brings into reach are painted once its
       settle runs, and a tap that jumps along the strip keeps the pane it
       left painted until it lands (gesture.svelte.ts, `veiled`, `leaving`). -->
  <!-- Parked by delta, flush, so the seam between two panes never shows. The
       swipe writes its travel inline over these and clears it after; only a
       pane that can be seen is promised to the compositor. Swipe groups
       only. A desktop pane is never parked or promoted: a transcript held on
       its own GPU layer cannot snap its text to the pixel grid, and wherever
       the rail's width leaves the pane on a fractional x the whole
       transcript reads soft and hazy. The switch glide promotes the pane
       only for its 260ms. -->
  <div
    data-slot="stack"
    data-swipe={swipeable || undefined}
    class="group/stack relative flex min-h-0 min-w-0 flex-auto overflow-hidden"
    style:--park-left="translate3d(-100%, 0, 0)"
    style:--park-here="translate3d(0, 0, 0)"
    style:--park-right="translate3d(100%, 0, 0)"
    data-drop-leaf={leaf.id}
    bind:this={stack}
    use:swipe.action={swipeable}
    use:paneDropTarget={leaf.id}
  >
    {#each mounted as paneId (paneId)}
      {@const isActive = paneId === viewId}
      {@const delta = deltaOf(paneId)}
      {@const shown =
        isActive ||
        (swipeable &&
          ((Math.abs(delta) <= 1 && !swipe.veiled.includes(paneId)) ||
            paneId === swipe.leaving))}
      {@const laidOut = settling.has(paneId) || warm.holds(leaf.id, paneId)}
      <!-- Inert only where it is drawn and not the one being worked in: a
           swipe's neighbours. A pane put away is out of reach already —
           skipped content "must not be accessible to user-agent features,
           such as find-in-page, tab-order navigation, etc., nor be selectable
           or focusable" (`content-visibility: hidden`, `.pane-hidden`) — and a
           pane laid out off screen is hidden (`.pane-settling`). Said again
           with `inert`, an inherited style (CSS `interactivity`), every switch
           set and lifted it on two panes, restyling each of their elements. -->
      <!-- Put away, it is also `data-offscreen` (motion/rest.ts): a skipped
           subtree still runs its loops, and a skeleton's sweep went on in a
           pane put away (tab-return, leg 3), so design.css's rest rule takes
           them, and its scroll-driven fades, off the animation path. Set
           and lifted with `.pane-hidden`, in the one update that already
           restyles the pane whole; the skip holds back that
           restyle under it, so the pane asks its loops' style once it has
           painted (`holdSkipped`). Laid out off screen (`.pane-settling`:
           its transcript built and not yet drawn) it is `data-offscreen`
           too: invisible, its veil's skeletons pulsed on, each one restyled
           every frame (3-5ms of style a frame, when every pane still to
           draw was laid out, a dozen at once for the first half minute of
           a 29-tab layout). -->
      <div
        data-pane-settling={(!shown && laidOut) || undefined}
        data-pane-hidden={!(shown || laidOut) || undefined}
        data-offscreen={!shown || undefined}
        data-slot="pane"
        class="absolute inset-0 flex group-data-swipe/stack:not-data-pane-hidden:not-data-pane-settling:will-change-transform group-data-swipe/stack:delta-minus-1:transform-(--park-left) group-data-swipe/stack:delta-0:transform-(--park-here) group-data-swipe/stack:delta-1:transform-(--park-right) data-pane-hidden:pointer-events-none data-pane-hidden:content-visibility-hidden data-pane-settling:invisible"
        data-delta={delta}
        data-pane={paneId}
        inert={shown && !isActive}
        use:slot={{
          id: paneId,
          front: {
            shown,
            active: isActive,
            focused: isActive && isFocusedLeaf,
          },
        }}
        {@attach holdSkipped(!(shown || laidOut))}
        {@attach land(() => (isActive ? `pane:${paneId}` : undefined), {
          mode: "clip",
        })}
      >
        {#if projectOfTab(paneId)}
          <!-- A project's tab: its page, drawn here while it is shown and
               read again as it comes back, as it was left (ProjectPage
               `here`); the server's read of the page entered at claimed
               once (project-seed.ts). -->
          {#if shown}
            {@const projectId = projectOfTab(paneId) ?? ""}
            {@const ProjectPage = (await projectPage()).default}
            <div class="flex min-h-0 min-w-0 flex-1 flex-col">
              <RegionBoundary face="page" part="page">
                <ProjectPage
                  front={isActive && seen}
                  {projectId}
                  seed={seedFor(projectId)}
                />
              </RegionBoundary>
            </div>
          {/if}
        {:else}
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
              }),
              held: () => true,
              tail: () =>
                servedTails.find((tail) => tail.viewId === paneId) ?? null,
            })}
          />
        {/if}
      </div>
    {/each}
  </div>

  <!-- Outside the stack the swipe moves, over the transcript's share of the
       group: a side preview beside the transcript keeps the rest. The
       composer's root (DockComposer), drawn here by the server. -->
  <div bind:this={dockHost} class="contents" data-slot="composer-root">
    <ServedRoot
      boxClass="contents"
      component={DockComposer}
      idPrefix={composerPrefix}
      key="composer:{leaf.id}"
      props={servedDock ?? Promise.resolve(null)}
    />
  </div>
</section>
