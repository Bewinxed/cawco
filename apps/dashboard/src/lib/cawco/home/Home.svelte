<script lang="ts">
  import { machineLabel } from "@cawco/core/machine-names";
  /**
   * The home: a status line, and the sessions in the one Recent list
   * (RecentList). What needs the operator, and every notice, is Caw's
   * panel's (NeedsCaw); a session waiting on them keeps its place in Recent
   * too, with its mark. The same list is the phone's home page (`page`) and
   * the wide screen's sidebar (`rail`), where the transcripts take the rest
   * of the screen. Fleet on a desk (`wide`) is the hub and the machines
   * alone: the sidebar beside it already lists the sessions.
   *
   * What it never does: claim the fleet is empty while the hub is not live.
   * Then the rows stay as last known and greyed, there is no Caw, and the
   * status line says the hub is gone.
   *
   * A fleet with no project yet is a first run: the phone's home page is the
   * first-run row (FirstRunHere), the steps to a first project, in place of
   * the machines guide and Caw's lone line, and the rail keeps no Caw of its
   * own beside the desk's row.
   */
  import { untrack } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { IconPlus } from "#lib/icons.js";
  import { page } from "$app/state";
  import { crossIn, crossOut } from "../../platform/motion/curves.svelte";
  import { reflow } from "../../platform/motion/rows.svelte";
  import MachinesEmpty from "../MachinesEmpty.svelte";
  import MachinesList from "../MachinesList.svelte";
  import { ScreenRows, setScreenRows } from "../rail-build.svelte";
  import { openNewSession } from "../spawn/new-session.svelte";
  import Runway from "../usage/Runway.svelte";
  import { workspace } from "../workspace/workspace.svelte";
  import Caw from "./Caw.svelte";
  import FirstRunHere from "./FirstRunHere.svelte";
  import { firstRunSteps } from "./first-run.svelte";
  import { grouping, sectionPath } from "./grouping.svelte";
  import { home } from "./home-state.svelte";
  import RecentList from "./RecentList.svelte";
  import StatusLine from "./StatusLine.svelte";

  /** The phone's Start session: the page's act, but for a first run, whose next step is (FirstRunHere). */
  const claim = claimPrimary();

  let {
    variant,
    wide = false,
    active,
  }: {
    /** `page` is the phone's home; `rail` is the wide screen's sidebar. */
    variant: "page" | "rail";
    /**
     * Fleet on a desk, beside the rail (SessionSurface): the hub and the
     * machines, each machine with its harnesses and its limits, at the
     * reading measure. No session list: the sidebar holds it.
     */
    wide?: boolean;
    /** The conversation in front, for its Recent row's pill; the page reads it itself. */
    active?: string | null;
  } = $props();

  // The phone's home page draws its first screen of Recent's rows and a
  // screen more as it is scrolled (rail-build `ScreenRows`), as the wide
  // rail does; the rail's home takes the rail's own budget (Sidebar).
  if (untrack(() => variant) === "page") {
    setScreenRows(new ScreenRows('[data-home-variant="page"]'));
  }

  /** The conversation in front: the rail's own answer, else the page's. */
  const current = $derived.by(() => {
    if (active !== undefined) {
      return active;
    }
    return page.url.pathname.startsWith("/session")
      ? workspace.activeSessionId
      : null;
  }); /**
   * Nothing anywhere yet: the one empty state the home keeps. Asked of the
   * home's `empty`, never of Recent: this home is in the rail on every page,
   * and reading the list here built it — every stored transcript on every
   * machine, mapped and sorted — on every turn that ended anywhere.
   */
  /**
   * No machine registered, or none online: then the board's place guides
   * the reader to one (MachinesEmpty), on the phone's page here and on a
   * wide screen in the detail area (SessionSurface), and Caw's first-run
   * line does not stand in for it.
   */
  const machineless = $derived(
    home.machines === "none" || home.machines === "offline"
  );
  /** A first run: the first-run row stands (FirstRunHere), and no guide or Caw here beside it. */
  const firstRunning = $derived(firstRunSteps() !== null);
  /**
   * The fleet state the page shows, from the moment it is wanted until it has
   * gone: from the first render where the fleet's state is known then (the
   * server's, from its read of the hub's machines), so the server draws the
   * guide where it stands and nothing under it moves as the page takes over.
   */
  let machinesThere = $state<"none" | "offline" | null>(
    untrack(() =>
      variant === "page" &&
      home.ready &&
      machineless &&
      !firstRunning &&
      (home.machines === "none" || home.machines === "offline")
        ? home.machines
        : null
    )
  );
  const firstRun = $derived(
    !firstRunning &&
      home.ready &&
      home.live &&
      !machineless &&
      machinesThere === null &&
      home.needs.length === 0 &&
      home.empty
  );
  /** Caw is on the page: from a first run until he has faded out. */
  let cawThere = $state(false);
  $effect(() => {
    if (firstRun) {
      cawThere = true;
    }
  });
  /** One Caw at a time: the guide comes once the first-run Caw has gone. */
  const machinesShown = $derived(
    variant === "page" &&
      home.ready &&
      machineless &&
      !cawThere &&
      !firstRunning
  );
  $effect(() => {
    const fleet = home.machines;
    if (machinesShown && (fleet === "none" || fleet === "offline")) {
      machinesThere = fleet;
    }
  });
  /** In the rail, Recent folded to its name: this home stands as that folded part does (design.css `rail-parts`). */
  const folded = $derived(
    variant === "rail" && grouping.folded(sectionPath("recent"))
  );
  /** No machine at all: the page is the guide alone, with nothing to list or start. */
  const noFleet = $derived(machinesThere === "none");
  /**
   * In the rail, the block over the groups with nothing in it: the status
   * line says only that the first read is coming (the hub's connection is
   * the band's, HubBand), so it is silent otherwise. It takes no room then,
   * not its padding either.
   */
  const bare = $derived(variant === "rail" && home.status !== "reading");
  /**
   * What Caw's line says. "No sessions" is a claim, so it waits on the data:
   * while any machine has not answered, the line names who it is waiting
   * for (§8: a cross-fade cannot hide a wrong state).
   */
  const cawLine = $derived.by(() => {
    const [first, ...rest] = home.waitingOn;
    if (first) {
      return rest.length > 0
        ? `Waiting for ${rest.length + 1} machines to answer.`
        : `Waiting for ${machineLabel(first.hostname)} to answer.`;
    }
    return "Your sessions will land here.";
  });
</script>

<!-- Every state change here travels (motion/rows `reflow`): a row arriving
     opens its place while what follows slides down, one leaving (Done)
     closes, and Caw comes and goes by his own clips. With less motion, only
     the fades run. In the rail the home is one box of the rail's own
     reflow, so what is under it slides as it grows. -->
<!-- In the rail it is one block of the rail's own scroller, at its full
     height: the rail scrolls, the home does not shrink into it. -->
<section
  aria-label="Home"
  class={[
    "flex min-h-0 min-w-0 flex-col",
    variant === "page" &&
      "flex-auto overflow-y-auto fold-room-0 has-data-sticky-foot:scroll-pb-sticky-foot-room",
    variant === "rail" && "flex-none",
  ]}
  data-chrome
  data-ends={folded ? "folded" : undefined}
  data-home-variant={variant}
  data-flip={variant === "rail" ? "box" : undefined}
  data-regroup-root={variant === "page" || undefined}
  {...reflow({ on: ["data-bare"] })}
>
  <!-- Bare, nothing in it: in the rail, live and read with nothing needing
       the reader; on the page, the empty fleet, whose block stands where New
       project's ask does. -->
  <div
    data-slot="top"
    class={[
      "flex flex-col gap-items data-bare:p-0",
      variant === "page" && "px-inset pt-inset pb-items",
      wide && "w-full max-w-measure",
      variant === "rail" && "px-inset pb-groups",
    ]}
    data-bare={bare || machinesThere !== null || undefined}
  >
    <!-- The line every other line on this screen is believed by; live and
         read, it says nothing and takes no room. -->
    <StatusLine />
    {#if variant === "page" && home.limitsShown}
      <!-- The phone has no rail: the rail's usage meter stands here, the same
           bars (the owner, 19 Dec: "Bars there too"), on the home's own
           ground, while a machine is online (home `limitsShown`). Fleet on a
           desk shows the limits too: the hub and the machines are what it is
           for. -->
      <!-- The meter's row runs to the page's edges and takes the inset itself,
           as a rail row does (`row-inset`), so its bars stand on the status
           line's and Recent's text edge. -->
      <div class="-mx-inset">
        <Runway />
      </div>
    {/if}
  </div>

  <div
    class={[
      "flex flex-col",
      variant === "page" && "gap-groups px-inset pt-items pb-inset",
      wide && "w-full max-w-measure",
      variant === "rail" && "gap-groups",
    ]}
  >
    {#if wide && !noFleet && !machineless}
      <!-- Fleet on a desk: each machine, its harnesses and its state (its
           menu on right-click), then Add machine. -->
      <section aria-label="Machines" class="flex flex-col gap-items" data-flip>
        <h2 class="m-0 px-items type-label text-tx">Machines</h2>
        <MachinesList />
      </section>
    {/if}

    {#if machinesThere}
      <!-- Anchored as New project's ask is (its page pads 24px on a
           phone): the groups' own top padding and this margin make that. -->
      <div
        data-slot="machines"
        data-words
        class="mx-0 mt-groups mb-groups"
        data-flip
      >
        <MachinesEmpty
          fleet={machinesThere}
          ongone={() => {
            machinesThere = null;
          }}
          present={machinesShown}
        />
      </div>
    {/if}

    {#if cawThere}
      <!-- Caw only on a fleet with nothing in it yet, or while a machine
           has not answered: the one empty state then. Nothing is going on,
           so he sleeps; while a machine is awaited he is awake. With sessions
           somewhere, Recent says what it holds itself. He comes in
           by his enter, or by a fade where his status has none, and fades
           out, keeping his place until he has gone. -->
      <figure
        class="mx-0 my-groups flex flex-col items-center gap-items"
        data-flip
      >
        <Caw
          next={["ready", "sleeping"]}
          ongone={() => {
            cawThere = false;
          }}
          present={firstRun}
          size={variant === "rail" ? 112 : 160}
          status={home.waitingOn.length > 0 ? "ready" : "sleeping"}
        />
        <!-- The line's states share one cell and cross-fade (§8). -->
        <figcaption class="relative type-body text-center text-tx-2">
          {#if firstRun}
            {#key cawLine}
              <span in:crossIn out:crossOut>{cawLine}</span>
            {/key}
          {/if}
        </figcaption>
      </figure>
    {/if}

    {#if variant === "page" && firstRunning}
      <div
        data-slot="first-run"
        data-words
        class="mx-0 mt-groups mb-groups"
        data-flip
      >
        <FirstRunHere />
      </div>
    {/if}
  </div>

  {#if !(wide || noFleet)}
    <!-- The one Recent list: the rail's section, or the phone's page of it. -->
    <div class={[variant === "page" && "mb-sections"]}>
      <RecentList active={current} {variant} />
    </div>
  {/if}

  {#if variant === "page" && !wide && !noFleet && !machineless}
    <!-- The phone's thumb reaches the bottom; Start session lives there,
         while a machine is online to start one on, over the rows that
         scroll under it as every sticky foot stands (`z-1`). -->
    <div
      data-slot="dock"
      class="sticky bottom-0 z-1 mt-auto bg-(image:--dock-fade) px-inset pt-items pb-safe-inset"
      data-safe-bottom
      data-sticky-foot
      style:--dock-fade={"linear-gradient(var(--ground-clear), var(--ground) calc(var(--spacing) * 4))"}
    >
      <Button
        primary={firstRunning ? undefined : claim}
        class="w-full"
        onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
          openNewSession(undefined, event.currentTarget)}
        size="lg"
      >
        <IconPlus />
        <span>Start session</span>
      </Button>
    </div>
  {/if}
</section>
