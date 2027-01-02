<script lang="ts">
  /**
   * The one place conversations are made live. A pane is taken the first
   * time a group asks for it (a slot appears) and kept until the
   * conversation is closed everywhere, whatever happens to the groups in
   * between. Where it is drawn is the slot's business; see `dock.svelte.ts`.
   *
   * Each pane is a root of its own (pane-root.ts), owned here through
   * Svelte's `hydrate()`, `mount()` and `unmount()`. The pane the server drew
   * in its slot (PaneLeaf, ServedRoot) is hydrated on the server's nodes, in
   * a task after the page's own hydration, so the page's and the pane's are
   * two tasks and nothing the server drew is built again. A pane asked for
   * later is mounted into a box of its own.
   *
   * The pen a mounted pane is born in is the surface's full box, hidden
   * rather than collapsed, and each pane in it stands over the whole of it
   * (one grid cell), so a transcript that measures before its first dock
   * measures a real viewport and not a zero one. As a block, the pen left a
   * pane its content's height (9px): a pane built there mounted no row,
   * drew its empty list, and built its rows only once docked.
   */
  import {
    flushSync,
    getAllContexts,
    onDestroy,
    onMount,
    untrack,
  } from "svelte";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import { surfaceLeaving } from "#lib/platform/motion/drag.svelte.js";
  import { pressTiming } from "#lib/platform/press-timing.js";
  import {
    claimServed,
    type TakenRoot,
    takeRoot,
  } from "#lib/platform/served-root/served-root.js";
  import type { ServerTail } from "../stores/transcript-reads.svelte";
  import { builtPanes, dock, paneFronts, slots } from "./dock.svelte";
  import PaneRoot from "./PaneRoot.svelte";
  import { PANE_BOX, paneKey, paneProps, regionFailed } from "./pane-root";
  import { swipeHeld } from "./swiping.svelte";
  import { warm } from "./warm.svelte";
  import { workspace } from "./workspace.svelte";

  let {
    tails = [],
  }: {
    /** The first screens this page's server drew, one a pane (+page.server.ts). */
    tails?: ServerTail[];
  } = $props();

  /** The contexts every pane root is made with: the surface's, as the server rendered the panes with (PaneLeaf `paneContext`). */
  const context = getAllContexts();

  let hosted = $state<string[]>([]);
  /** Whether the page has painted: what is asked for before then is built with it. */
  let entered = false;
  onMount(() => {
    const frame = requestAnimationFrame(() => {
      entered = true;
    });
    return () => cancelAnimationFrame(frame);
  });

  /**
   * A pane is built only once its slot is shown: the tab in front, or one a
   * motion draws (PaneLeaf `shown`), and never while a finger holds a
   * swipe: building a transcript under it held the drag still (iOS 27.3: a
   * 361ms frame), so a neighbour drawn for the first time stands as its
   * bones under the finger (PaneLeaf) and is built once the finger lets go,
   * as its settle runs on the compositor. A slot nobody shows builds nothing.
   *
   * Nor while a sheet or a dialog is on its way out (drag `surfaceLeaving`):
   * its slide is drawn by the page's own frames, and a pane built under it
   * held it where it stood for the whole build (the phone's sidebar over a
   * conversation pressed in it, 1.3s at 4x CPU in Chromium at 390). The
   * sheet slides off over the conversation's head, its composer and its
   * bones, or its pane already built, and a pane still to build is built
   * as it lands.
   *
   * A pane asked for after the page is up is built once the frame that
   * answered the ask has painted. Building one is a whole transcript — rows,
   * virtualiser, a first layout, ~100ms on a long one — and done in the
   * change that opened or chose its tab, the tab itself was not drawn until
   * it finished. The tab answers in its own frame now and the conversation
   * follows it. An ask withdrawn before then (a tab passed over in a burst
   * of switching, or closed) builds nothing. The panes of the first render
   * are taken with it, so a reload's conversation is live at once.
   *
   * The conversation a press reaches for before it has a tab (warm
   * `ahead`) is asked for too, with no slot: built at once, in the pen, the
   * finger still down, as the press's own frame has long painted; kept
   * while a sheet leaves, as its tab opens under it; and let go once the
   * reach has cooled unless its click opened its tab, which keeps it.
   */
  $effect.pre(() => {
    const held = swipeHeld() || surfaceLeaving();
    const ahead = warm.aheadOf();
    const asked = [...slots.keys()].filter(
      (id) => !held && (paneFronts.get(id)?.shown ?? false)
    );
    const open = new Set(workspace.openIds);
    if (ahead) {
      open.add(ahead);
      if (!held) {
        asked.push(ahead);
      }
    }
    const arriving = untrack(() => {
      const keep = hosted.filter((id) => open.has(id));
      if (
        keep.length !== hosted.length ||
        keep.some((id, i) => id !== hosted[i])
      ) {
        hosted = keep;
      }
      return asked.filter((id) => open.has(id) && !keep.includes(id));
    });
    if (arriving.length === 0) {
      return;
    }
    if (!entered || (arriving.length === 1 && arriving[0] === ahead)) {
      untrack(() => {
        hosted = [...hosted, ...arriving];
      });
      return;
    }
    let task: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      // A frame's callbacks run before it paints; a task queued from them
      // runs after.
      task = setTimeout(() => {
        hosted = [...hosted, ...arriving.filter((id) => !hosted.includes(id))];
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(task);
    };
  });

  let pen = $state<HTMLElement>();

  /** A pane this host owns: its box, docked into its slot, and its root once taken. */
  interface Hosted {
    readonly destroy: () => void;
  }
  const panes = new Map<string, Hosted>();

  /**
   * Takes `id`'s pane: the server's box hydrated, in a task of its own with
   * the page's first answers held (`firstRender.keep`) so the pane draws
   * what the server drew it with; or a new box in the pen, mounted at once.
   */
  function host(id: string, into: HTMLElement): Hosted {
    const served = claimServed(paneKey(id));
    let box = served;
    if (!box) {
      box = document.createElement("div");
      box.className = PANE_BOX;
      into.append(box);
    }
    const held = $state({ current: served !== null });
    const props = paneProps(id, {
      front: () => paneFronts.get(id),
      held: () => held.current,
      tail: () => tails.find((tail) => tail.viewId === id) ?? null,
    });
    const target = box;
    const stop = $effect.root(() => {
      // A pane not shown is built where nobody sees it (`data-offscreen`):
      // what it measures as it mounts waits for the next frame's delivery
      // (frameSize).
      $effect(() => {
        const shown = paneFronts.get(id)?.shown ?? false;
        target.toggleAttribute("data-offscreen", !shown);
        if (shown) {
          pressTiming.mark("slot shown", id);
        }
      });
      const docked = dock(target, id);
      return () => docked.destroy();
    });
    let root: TakenRoot | null = null;
    const take = () => {
      pressTiming.mark("pane build", id);
      root = takeRoot(PaneRoot, {
        about: "Conversation pane",
        box: target,
        context,
        failed: regionFailed,
        props,
        served: served !== null,
      });
      held.current = false;
      builtPanes.add(id);
      pressTiming.mark("pane built", id);
    };
    let task: ReturnType<typeof setTimeout> | undefined;
    let release = (): void => undefined;
    if (served) {
      release = firstRender.keep();
      task = setTimeout(() => {
        take();
        // The pane's first effects, the binding it lends its group's
        // composer among them, and the composer the group hydrates from it
        // (PaneLeaf), while the page still draws the server's answers.
        flushSync();
        release();
      });
    } else {
      take();
    }
    return {
      destroy() {
        clearTimeout(task);
        release();
        builtPanes.delete(id);
        root?.destroy();
        stop();
        target.remove();
      },
    };
  }

  $effect(() => {
    const want = hosted;
    const into = pen;
    if (!into) {
      return;
    }
    untrack(() => {
      for (const [id, pane] of panes) {
        if (!want.includes(id)) {
          pane.destroy();
          panes.delete(id);
        }
      }
      for (const id of want) {
        if (!panes.has(id)) {
          panes.set(id, host(id, into));
        }
      }
    });
  });

  onDestroy(() => {
    for (const pane of panes.values()) {
      pane.destroy();
    }
    panes.clear();
  });
</script>

<div
  bind:this={pen}
  class="pointer-events-none invisible absolute inset-0 grid overflow-hidden fold-flat *:col-start-1 *:row-start-1"
></div>
