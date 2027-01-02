<script lang="ts">
  /**
   * The app around a page: the Shell (rail, top bar, tab strips, the session
   * surface), the stages canvases stand on, the app's one socket and its
   * upkeep, and the toasts. Every route but the bare ones (an artifact's own
   * tab, a custom view) is in this group, so a bare route opens none of it.
   */
  import { detach } from "@cawco/core/detach";
  import { onDestroy, onMount, type Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { innerWidth } from "svelte/reactivity/window";
  import CanvasStages from "#lib/cawco/canvas/CanvasStages.svelte";
  import { ensureConnected } from "#lib/cawco/client.svelte.js";
  import { GROUPS } from "#lib/cawco/config/sections.js";
  import { providePlaces } from "#lib/cawco/find/place-marks.js";
  import { livePlaces } from "#lib/cawco/find/place-marks-live.js";
  import Onboarding from "#lib/cawco/first-run/Onboarding.svelte";
  import { PREFETCHES as CAW_PREFETCHES } from "#lib/cawco/home/Caw.svelte";
  import {
    hubAuth,
    lacksKey,
    mustPair,
    pairsFirst,
    readAuth,
    takeWayIn,
  } from "#lib/cawco/hub-auth.svelte.js";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import PairingScreen from "#lib/cawco/PairingScreen.svelte";
  import { startPresence } from "#lib/cawco/presence.js";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import { setPaneFleet } from "#lib/cawco/preview/pane-fleet.js";
  import { loadPanesAhead } from "#lib/cawco/preview/preview-pane-module.js";
  import { startUnsentMove } from "#lib/cawco/preview/unsent-start.js";
  import Shell from "#lib/cawco/Shell.svelte";
  import { startApp } from "#lib/cawco/start.js";
  import { firstRun } from "#lib/cawco/stores/first-run.svelte.js";
  import { tabIcon } from "#lib/cawco/tab-icon/tab-icon.svelte.js";
  import { composersUnder } from "#lib/cawco/transcript/composer-presence.svelte.js";
  import { startUpdateWatch } from "#lib/cawco/updates/update-notice.svelte.js";
  import { tabOfPath } from "#lib/cawco/workspace/tabs.js";
  import { Toaster } from "#lib/components/ui/sonner/index.js";
  import { NARROW_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { restWhenHidden } from "#lib/platform/motion/rest.js";
  import { leaving, plan, route } from "#lib/platform/motion/route.svelte.js";
  import { departAll } from "#lib/platform/motion/share.svelte.js";
  import { browser } from "$app/env";
  import { onNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import type { LayoutServerData } from "./$types";

  let { children, data }: { children: Snippet; data: LayoutServerData } =
    $props();

  // The stores' timers, listeners, effects and registrations (start.ts),
  // started once in the browser as the app starts, before any page under it
  // draws or the socket opens below; none runs on the server. Importing a
  // store starts none of them.
  if (browser) {
    onDestroy(startApp());
  }

  // Every artifact pane under the app (the session panel beside a
  // conversation) reads the fleet store (preview/pane-fleet.ts).
  setPaneFleet(fleetPane);
  // Every message's markdown under the app draws its references and skill
  // chips from the live store (markdown-fleet.ts).
  provideMarkdownFleet(() => liveMarkdown);
  // Every finder row under the app wears its project's and machine's own
  // marks from the stores (find/place-marks.ts).
  providePlaces(livePlaces);

  /**
   * Where toasts appear. A phone's bottom edge belongs to the composer, so
   * there they drop from the top, under the top bar; the sonner kit carries
   * the narrow placement. A desk keeps the corner.
   */
  const narrowToasts = new MediaQuery("(max-width: 640px)");

  /**
   * On a desk a composer can reach under the corner, its Send there, so the
   * toasts stand a step over those they would overlap, on whatever page
   * (composer-presence.svelte.ts), and never past the window's top: with no
   * room over a composer, they are read over it.
   */
  // sonner's own TOAST_WIDTH and VIEWPORT_OFFSET (svelte-sonner Toaster.svelte).
  const TOAST_WIDTH = 356;
  const TOASTS_REST = 24;
  /** How tall the toasts on screen stand, px. */
  let toastsTall = $state(0);
  const composerLift = $derived(
    innerWidth.current === undefined
      ? 0
      : composersUnder({
          from: innerWidth.current - TOAST_WIDTH - TOASTS_REST,
          rest: TOASTS_REST,
          tall: toastsTall,
        })
  );
  const toastOffset = $derived(
    composerLift > 0
      ? {
          bottom: `max(${TOASTS_REST}px, min(${composerLift}px + var(--spacing-items), 100dvh - ${toastsTall + TOASTS_REST}px))`,
        }
      : undefined
  );

  // Whether this browser must pair: as the server read it for this request
  // until the page has read it itself (hub-auth.svelte.ts). The store is the
  // client's alone: a server render never writes it, so one request never
  // reads another's.
  const pairing = $derived(
    hubAuth.known ? mustPair() : data.auth !== null && pairsFirst(data.auth)
  );
  /**
   * The app opens on its onboarding while nothing was ever started on this
   * hub, at the app's own address alone: an address that names a page opens
   * that page.
   */
  const onboarding = $derived(
    firstRun.owed && (page.url.pathname === "/session" || firstRun.leaving)
  );
  // One socket for the whole app; routes only read the state it fills in.
  // A browser that must pair opens none until it is paired: the server's
  // read for this request says so, and the socket opens on it, never behind
  // the page's own read, which one lost connection could leave waiting for
  // good with no socket asked for. Where the two differ the page's read has
  // the last word: it opens the socket the server's held, and a socket the
  // hub refuses stops trying on it (hub/socket.svelte.ts `socketClosed`). A
  // paired browser whose page holds no key waits for that read, which
  // brings the key the socket is opened with.
  onMount(() => {
    // A link that let this browser in before, opened again: the pairing
    // screen takes its own (PairingScreen), so what is left here is spent.
    takeWayIn();
    let connected = false;
    const connect = () => {
      if (connected || pairing || (!hubAuth.known && lacksKey(data.auth))) {
        return;
      }
      connected = true;
      ensureConnected();
      // This tab's presence beats from now on, whatever is in front.
      startPresence();
    };
    connect();
    detach(readAuth().then(connect), "readAuth");
  });
  // The update notice's upkeep: an old tab's update toast and its idle
  // reload, "running on N machines" leaving by itself. The notice itself is
  // a row of Caw's panel.
  onMount(startUpdateWatch);
  // An artifact's pane opens with its code here already.
  onMount(loadPanesAhead);
  // What pages kept unsent before an update, moved here once (preview/unsent-words.ts).
  onMount(startUnsentMove);
  // A hidden tab runs no loop on its page; its icon, still seen, keeps Caw's
  // plea while something needs the operator.
  onMount(restWhenHidden);
  // The tab's icon is app.html's link; across the app it follows the fleet.
  $effect(() => {
    const icon = document.querySelector('link[rel="icon"]');
    return icon instanceof HTMLLinkElement ? tabIcon(icon) : undefined;
  });

  /** Configure's sections in the rail's order, top to bottom. */
  const SECTION_ORDER: string[] = GROUPS.flatMap(({ sections }) =>
    sections.map((section) => section.slug)
  );
  const narrow = new MediaQuery(NARROW_QUERY);

  // Every route change moves the page the way the navigation went; the
  // sidebar, the top bar and the tab strips sit outside the keyed page and
  // hold still. The plan is written here, before the DOM changes, and read
  // by the page's own transitions (motion/route.svelte.ts). Same-page param
  // changes and moves between conversations re-key nothing, so they are
  // instant: the workspace store shows a pane and writes the URL with
  // `pushState`, which runs no navigation at all.
  onNavigate((navigation) => {
    if (navigation.shallow) {
      return;
    }

    if (!(navigation.from && navigation.to)) {
      return;
    }
    leaving(navigation.from.url);
    // Between two addresses the workspace shows (the board, a conversation,
    // a project's page) no page is swapped (Shell `pageKey`): the surface
    // shows the tab in place, and a row pressed for it departed with its
    // own click (share.svelte.ts). Taken here, every shared source's box
    // and the root's direction laid the page out in the press's task,
    // restyled since the press (166ms of style at 4x CPU, a phone's sidebar
    // press), for a swap that never comes.
    if (
      tabOfPath(navigation.from.url.pathname) !== undefined &&
      tabOfPath(navigation.to.url.pathname) !== undefined
    ) {
      return;
    }
    // What the page going away shares with the page arriving hands itself
    // over: its rects are taken now, before the DOM changes.
    departAll();
    route.travel = plan({
      from: navigation.from.url.pathname,
      to: navigation.to.url.pathname,
      history: navigation.type === "popstate" ? Math.sign(navigation.delta) : 0,
      rtl: getComputedStyle(document.documentElement).direction === "rtl",
      narrow: narrow.current,
      sections: SECTION_ORDER,
    });
  });
</script>

<svelte:head>
  <!-- Caw's runtime and his waiting file go to the HTTP cache at idle
       priority, so a wait that outlasts its grace shows him without fetching. -->
  {#each CAW_PREFETCHES as href (href)}
    <link crossorigin="anonymous" {href} rel="prefetch" />
  {/each}
</svelte:head>

<Toaster
  data-safe-bottom
  expand
  offset={toastOffset}
  bind:tall={toastsTall}
  position={narrowToasts.current ? "top-center" : "bottom-right"}
/>
{#if pairing}
  <PairingScreen />
{:else}
  <!-- As the first session starts, the app comes in under the onboarding,
       which goes once the words are in their conversation. -->
  {#if !onboarding || firstRun.leaving}
    <Shell railHidden={data.railHidden} railWidth={data.railWidth}
      >{@render children()}</Shell
    >
    <CanvasStages />
  {/if}
  {#if onboarding}
    <Onboarding />
  {/if}
{/if}
