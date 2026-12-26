<script lang="ts">
  import type { Activity } from "@cawco/core/activity";
  import { startedInOf } from "@cawco/core/protocol";
  import { resolveSessionTitle } from "@cawco/core/title";
  import { cawOffWords } from "@cawco/core/words/caw-off";
  import { commonWords } from "@cawco/core/words/common";
  import { awaySendWords } from "@cawco/core/words/held-sends";
  import type { EndWords } from "@cawco/core/words/project-ends";
  import { projectEndWords } from "@cawco/core/words/project-ends";
  import { tick } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  /**
   * Every turn-off's tray (a forget, a delete for good, Caw turned off):
   * one tray that changes shape as a stop goes,
   * never a second dialog (Family, benji.org/family-values: trays that
   * "expand, contract, and adapt"). It stands in the page under whatever
   * asked for it, unfolding there (DESIGN.md, The Open Page Rule): no scrim,
   * nothing held, the page live around it. Pressing something else while it
   * stands breaks nothing: each stop is the hub's to confirm, and the end
   * the hub refuses while anything still runs is said here.
   *
   * It draws a job of stop-work.svelte.ts, which holds the work (The Work
   * Outlives Its Surface Rule): Cancel or Escape before the stop drops the
   * ask; after it, Stop waiting, Close or Escape puts the tray away and the
   * job parks on the project's row (StopParked), the stops still landing
   * and the end still running once none is left. The tray travels into
   * that line as it goes and comes back out of it on a press there. A
   * reload brings it back as it stood.
   *
   * With nothing running it is the plain question: the kind's end, its
   * ended word held in place, then gone.
   *
   * A delete asks one more thing before its press: "Also delete its files
   * on disk", a checkbox under its words. Checked, the checkouts it removes
   * stand listed, each its machine and path; unchecked, it says what it
   * leaves (its sessions' transcripts, which a machine may list again as
   * sessions with no project). Once pressed, the box holds what was chosen.
   *
   * With sessions running it lists them as the rail nests them (each lead
   * with its delegates) on one button, "Stop 3 and …", whose press stops
   * them all in one request. Only when that would cut a turn short (a row
   * Working or Needs you, `midTurn`) does the first press arm instead,
   * "Stop 3 mid-turn and …", its words growing the warning in place, and
   * the second one stops. A row turns Stopped only
   * when the hub says its machine confirmed the end (`project.stop`), never
   * at the ask; then its tile leaves the row and flies into the button's
   * icon slot, where a ring fills a share per landing while the row folds
   * shut behind it (delegates before the session that started them). The last landing makes
   * the ring whole, the kind's end runs ("Forgetting…"), and the ring
   * becomes the check ("Forgotten"), held where it was asked before the
   * page goes on. A failure keeps the state: the row says why, and Try
   * again stops what is left.
   *
   * A session whose machine is away cannot be stopped now: its row says
   * "Stops when <machine> is back" from the start. The second press has the
   * hub record its stop, which the machine's next register carries out; once
   * it is recorded (`deferred`) the ring counts it, and it neither flies nor
   * folds. A session that keeps such a delegate stays with it.
   *
   * Caw off (`caw-off`) asks which of what he started stops: each row has
   * its box, all checked, and over them "All N running" checks or clears
   * them all (checking a row checks everything under it; unchecking it
   * unchecks everything under it and the leads above it, so a stopped lead
   * never leaves its delegates running). Its confirm turns him off and
   * stops the checked rows; the unchecked ones are kept, run on, fold out
   * of the list as it is pressed and are not counted. The boxes stay
   * through the stops, settled, so nothing under them moves. While it asks
   * and stops, its line says what asleep means; once he is off, what
   * stopped. Its Cancel while the stops land is Stop waiting, which parks
   * them: nothing calls back a Caw already off.
   *
   * It stands in the page as a tile (`section`), or is the whole of a card
   * hung from Caw's switch (`card`): the card is its surface, so it draws
   * no tile of its own, its words and actions a row gap in from the rows'
   * fills. Either way every fold, flight and morph plays.
   *
   * Each state has its own height (the body's morph): the list, one line
   * shorter armed, a row shorter per landing, the short "Stopped 3
   * sessions." at the end, a line taller for a failure.
   */
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { comes, goes, Unfold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconArchive, IconDeleteForGood, IconMoonSleep } from "#lib/icons.js";
  import { appear, crossIn, crossOut } from "#lib/platform/arrives.js";
  import { crossfades } from "#lib/platform/crossfades.svelte.js";
  import { CURVE, dur, motionOk } from "../platform/motion/curves.svelte";
  import { refolds } from "../platform/motion/fold.svelte";
  import { morph } from "../platform/motion/morph.svelte";
  import { departBox, land } from "../platform/motion/share.svelte";
  import { styleRan } from "../platform/motion/style-ran";
  import { STOPPED_LABEL, STOPPING_LABEL } from "./activity";
  import FromDiskBox from "./FromDiskBox.svelte";
  import RowFault from "./RowFault.svelte";
  import SessionMark from "./SessionMark.svelte";
  import StatusGlyph from "./StatusGlyph.svelte";
  import type { StopJob, StopRow } from "./stop-work.svelte";
  import TreeLine from "./TreeLine.svelte";
  import type { MarkStatus } from "./TreeMark.svelte";
  import { flatTree, lineAttrs } from "./tree-lines";

  const primary = claimPrimary();

  let {
    class: className,
    job,
    words,
    share,
    activityOf,
    nameOf,
    agentOf,
    trailOf,
    onconfirm,
    oncancel,
    onkeep,
    onfromdisk,
    onpick,
    onstopone,
    onarrive,
    ondepart,
    ongone,
    look = "section",
    ...rest
  }: {
    /** The host's indent for the tray (`--ask-indent`, `--ask-end`). */
    class?: string;
    /** The end as it stands: read here, changed only through the events below. */
    job: StopJob;
    /** Its end's words (`endWordsOf`). */
    words: EndWords;
    /** The key it travels under, into its parked place and back (`stopShare`). */
    share: string;
    /** What each row's turn is doing. */
    activityOf: (id: string) => Activity;
    /** A machine's name by its id. */
    nameOf: (machineId: string) => string;
    /** The harness a row's session runs on, whose mark leads it (null: the neutral mark). */
    agentOf: (row: StopRow) => string | null;
    /** A row's trailing figure: its turn's age, or how long its stop has waited. */
    trailOf: (row: StopRow) => string;
    /** The confirm, pressed. */
    onconfirm: () => void;
    /** Cancel before the press, Close once done, or Escape: the tray goes (stops under way park). */
    oncancel: () => void;
    /** Keep project, while the stops land or after a refusal: the end does not run. */
    onkeep: () => void;
    /** Delete's files box, changed. */
    onfromdisk: (on: boolean) => void;
    /** Caw off's boxes, changed: the ids now checked (none but his have them). */
    onpick?: (ids: string[]) => void;
    /** A failed row's Try again. */
    onstopone: (id: string) => void;
    /** A stopped row's tile landed in the button (or, without its flight, was counted). */
    onarrive: (row: StopRow) => void;
    /** A stopped row's tile left it. */
    ondepart: (row: StopRow) => void;
    /** A stopped row folded shut. */
    ongone: (row: StopRow) => void;
    /**
     * Where it stands: a tile in the page (`section`), or the whole of a
     * card hung from Caw's switch (`card`), whose surface it is.
     */
    look?: "section" | "card";
    /** Its attachments (where it stands, its place to park): on its section. */
    [key: symbol]: unknown;
  } = $props();

  /** This tray's own: its rows' tiles fly under it into the button, and its title is named by it. */
  const uid = $props.id();

  /** A tile copy in the button's slot, flying in from its row. */
  interface Arrival {
    agent: string | null;
    id: string;
  }

  const rows = $derived(job.rows);
  const phase = $derived(job.phase);
  const total = $derived(job.total);
  /** Caw off: each row is checked to stop, the unchecked ones kept running. */
  const picks = $derived(job.kind === "caw-off");
  /** Before the press: a delete's box and Caw off's boxes can still change. */
  const choosing = $derived(
    phase === "none" || phase === "list" || phase === "armed"
  );
  /** The rows a stop now would cut mid-turn (stop-work `midTurn`). */
  const cut = $derived(
    rows.filter(
      (row) => row.state === "running" && activityOf(row.s.id) !== "idle"
    ).length
  );
  let arrivals = $state<Arrival[]>([]);
  /** The press that armed it is still settling: no press carries through. */
  let inert = false;
  let tile = $state<HTMLElement | null>(null);

  const timers = new Set<ReturnType<typeof setTimeout>>();
  const after = (ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  };
  // Its place left the page (a page navigated away, a row dropped): nothing
  // of this tray's own keeps running; the job goes on in the store.
  $effect(() => () => {
    for (const timer of timers) {
      clearTimeout(timer);
    }
  });

  /** Each row's element and its tile, for its fold and its flight. */
  const items = new Map<string, HTMLElement>();
  const item = (id: string) => (node: HTMLElement) => {
    items.set(id, node);
    return () => {
      if (items.get(id) === node) {
        items.delete(id);
      }
    };
  };

  /* ── Caw off's boxes ────────────────────────────────────────────── */

  const on = $derived(new Set(job.picked));
  const under = (id: string): string[] => [
    id,
    ...rows
      .filter((row) => row.s.parentId === id)
      .flatMap((row) => under(row.s.id)),
  ];
  const leadsOf = (id: string): string[] => {
    const lead = rows.find((row) => row.s.id === id)?.s.parentId;
    return lead ? [lead, ...leadsOf(lead)] : [];
  };

  /** A row's box: everything under it turns with it; unchecked, so do the leads above it. */
  function toggle(id: string, next: boolean): void {
    const set = new Set(job.picked);
    for (const each of under(id)) {
      if (next) {
        set.add(each);
      } else {
        set.delete(each);
      }
    }
    if (!next) {
      for (const lead of leadsOf(id)) {
        set.delete(lead);
      }
    }
    onpick?.(rows.filter((row) => set.has(row.s.id)).map((row) => row.s.id));
  }

  const picked = $derived(rows.filter((row) => on.has(row.s.id)).length);
  /** "All N running": while it asks and through the stops, over a list of more than one. */
  const allShown = $derived(
    picks &&
      rows.length > 1 &&
      (choosing || phase === "stopping" || phase === "ending")
  );

  /** What the confirm stops: every row, or Caw off's checked ones. */
  const listed = $derived(picks ? picked : rows.length);
  const stopped = $derived(
    rows.filter((row) => row.state === "stopped").length
  );
  /** Left to stop: neither stopped nor recorded for its machine's return. */
  const left = $derived(
    total -
      stopped -
      rows.filter((row) => row.owed && row.state === "away").length
  );
  /** Landed in the button: a kept row is counted done for the job, never for the ring. */
  const arrivedCount = $derived(
    rows.filter((row) => row.arrived && row.state !== "kept").length
  );
  const plural = (n: number, one: string, many: string) =>
    n === 1 ? one : many;

  /**
   * Puts the tray away. Stops under way are parked and go on: the tray
   * travels into the place they are parked (The One Object Rule).
   */
  export function leave(): void {
    if (
      tile &&
      (phase === "stopping" || phase === "fail" || phase === "ending")
    ) {
      departBox(share, tile, false);
    }
    arrivals = [];
    oncancel();
  }

  /* ── The presses ────────────────────────────────────────────────── */

  function press(): void {
    if (inert) {
      return;
    }
    pressedLabel = confirmLabel;
    if (phase === "list" && cut > 0) {
      // A double-click never carries through the arming morph into the stop.
      inert = true;
      after(dur("--duration-slow"), () => {
        inert = false;
      });
    }
    onconfirm();
  }

  /* ── A stopped row's flight ─────────────────────────────────────── */

  /** The last tile to leave a row, for the stagger between departures. */
  let lastLeft = Number.NEGATIVE_INFINITY;

  /**
   * The row's tile leaves for the button and the row folds shut behind it.
   * A session waits for its delegates' tiles to leave first; a tile leaving
   * within a flight of the one before goes --duration-step after it.
   */
  export function fly(row: StopRow): void {
    if (row.departed || row.state !== "stopped" || !job.open) {
      return;
    }
    const kids = rows.filter((each) => each.s.parentId === row.s.id);
    if (kids.some((kid) => !(kid.departed || kid.arrived))) {
      return;
    }
    if (kids.some((kid) => !kid.departed)) {
      // A delegate stays (its machine is away): its parent stays with it,
      // counted, so the tree under it is never folded away.
      onarrive(row);
      return;
    }
    const at = performance.now();
    const due = lastLeft + dur("--duration-fast") / 2;
    if (at - lastLeft < dur("--duration-slow") && due > at) {
      after(due - at, () => fly(row));
      return;
    }
    lastLeft = at;
    ondepart(row);
    const node = items.get(row.s.id);
    const rowTile = node?.querySelector<HTMLElement>(
      ':scope > [data-slot="rin"] [data-slot="tile"]'
    );
    // The row folds shut behind the tile, with the gap over it, once it is
    // drawn departed (design.css `folds-away`); with less motion it fades
    // where it stands, and nothing flies.
    if (node) {
      tick()
        .then(() => styleRan(node))
        .then(() => gone(row));
    } else {
      gone(row);
    }
    if (motionOk.current && rowTile) {
      departBox(`${uid}-stop:${row.s.id}`, rowTile, false);
      arrivals.push({ id: row.s.id, agent: agentOf(row) });
      after(dur("--duration-slow"), () => {
        arrive(row);
        beat = beat === "again" ? "once" : "again";
      });
    } else {
      arrive(row);
    }
  }

  function gone(row: StopRow): void {
    ongone(row);
  }

  /** The tile has landed: it fades into the ring, which takes its share. */
  function arrive(row: StopRow): void {
    arrivals = arrivals.filter((each) => each.id !== row.s.id);
    onarrive(row);
  }

  /**
   * A tile has landed in the confirm: it takes a press for one beat, down to
   * --press-scale and back, --duration-base each way (design.css
   * `press-beat`); none with reduced motion.
   */
  let beat = $state<"again" | "once">();

  /* ── What each part says ─────────────────────────────────────────── */

  const heading = $derived(phase === "done" ? words.titleDone : words.title);
  /** A line that changes height folds to it on the morph's clock. */
  const LINE_FOLD = {
    get ms() {
      return dur("--duration-base");
    },
    easing: CURVE.drawer,
  };
  const line = $derived(
    words.line(
      phase,
      phase === "list" || phase === "armed" ? listed : total,
      cut,
      done()
    )
  );
  /** The line, and before the end is pressed, what of the person's own goes with it. */
  const description = $derived(
    job.waiting && ["none", "list", "armed"].includes(phase)
      ? `${line} ${awaySendWords.goWithIt(job.waiting)}`
      : line
  );
  /** What the stops did: "Stopped 2 sessions. 1 stops when build-box is back."; nothing when none ran. */
  function done(): string {
    if (rows.length === 0) {
      return "";
    }
    const away = rows.filter((row) => row.state === "away");
    const endedLine = `Stopped ${stopped} ${plural(stopped, "session", "sessions")}.`;
    if (away.length === 0) {
      return endedLine;
    }
    const machines = [...new Set(away.map((row) => nameOf(row.s.machineId)))];
    if (picks) {
      return cawOffWords.done(
        stopped,
        away.length,
        machines.length === 1 ? (machines[0] ?? null) : null
      );
    }
    const back =
      machines.length === 1
        ? `when ${machines[0]} is back`
        : "when their machines are back";
    const later = `${away.length} ${plural(away.length, "stops", "stop")} ${back}.`;
    return stopped > 0 ? `${endedLine} ${later}` : later;
  }
  const confirmLabel = $derived.by(() => {
    switch (phase) {
      case "none":
        return words.plain;
      case "list":
        // Caw off with none checked just turns him off.
        return listed === 0 ? words.plain : words.stop(listed);
      case "armed": {
        // A turn that ended while armed leaves nothing to warn of.
        return cut > 0 ? words.armed(listed, cut) : words.stop(listed);
      }
      case "fail":
        return commonWords.tryAgain;
      case "done":
        return words.ended;
      case "ending":
      case "stopping":
        break;
    }
    // While the stops land and the end runs: what was pressed.
    return total > 0 ? words.stop(total) : words.plain;
  });
  // The count winds down as stops land, and holds at the last one while its
  // tile is still on its way: the ending word is next.
  const pendingLabel = $derived(
    phase === "stopping" ? `Stopping ${Math.max(left, 1)}…` : words.ending
  );
  const pending = $derived(phase === "stopping" || phase === "ending");
  /** The confirm's words as pressed (an armed warning among them). */
  let pressedLabel = $state<string | null>(null);
  /**
   * Every wording the confirm takes from here to its end, held in its
   * cell (Button `words`): as wide as the widest from the start, and as
   * the one pressed once it is, so nothing in the row moves as its words
   * change ("Stop 3 and turn off", "Stopping 3…", "Caw is off").
   */
  const confirmWords = $derived([
    words.ended,
    commonWords.tryAgain,
    ...(pressedLabel !== null && !choosing ? [pressedLabel] : []),
  ]);
  /** Every wording in Cancel's place, held the same way. */
  const cancelWords = $derived([
    projectEndWords.cancel,
    words.keep,
    picks ? cawOffWords.close : words.keep,
    projectEndWords.close,
  ]);
  /**
   * The button in Cancel's place says what it does: before the press it
   * drops the ask; while the stops land or after a refusal it ends the
   * attempt and keeps the project; while the end itself runs nothing can
   * call it back, so it is not there; once done it closes.
   */
  const cancelLabel = $derived.by(() => {
    switch (phase) {
      case "stopping":
        return words.keep;
      case "fail":
        return picks ? cawOffWords.close : words.keep;
      case "done":
        return projectEndWords.close;
      case "ending":
        return null;
      case "none":
      case "list":
      case "armed":
        return projectEndWords.cancel;
    }
  });
  /** Stop waiting parks Caw off's stops: nothing calls back a Caw already off. */
  const cancelPress = () =>
    (phase === "stopping" || phase === "fail") && !picks ? onkeep() : leave();
  /** The confirm's role: the tray's one prominent act, so the primary (Caw off with nothing to stop, a forget, which can be brought back); destructive where it stops work or deletes for good; neutral once ended. */
  const confirmLook = $derived.by(() => {
    if (phase === "done") {
      return "neutral";
    }
    if (picks) {
      return choosing && listed === 0 ? "primary" : "destructive";
    }
    return job.kind === "delete" ? "destructive" : "primary";
  });
  /** It holds the tray's claim on the primary where its role is the primary. */
  const confirmVariant = $derived(
    confirmLook === "primary" ? "neutral" : confirmLook
  );

  /** Still listed: not folded shut; Caw off's, once pressed, only what he stops. */
  const shown = (row: StopRow) =>
    !row.gone && (!picks || choosing || on.has(row.s.id));
  /**
   * The list stands while a row is listed, and through the stops once
   * there were any (emptied as each row folds away) until the end is said.
   */
  const listing = $derived(
    rows.some(shown) || (rows.length > 0 && phase !== "done")
  );
  /** A row's place in the tree: under its nearest listed lead, else a root of its own. */
  function rootOf(row: StopRow): string | null {
    let lead = row.s.parentId;
    while (lead !== null) {
      const at = rows.find((each) => each.s.id === lead);
      if (!at) {
        return null;
      }
      if (shown(at)) {
        return lead;
      }
      lead = at.s.parentId;
    }
    return null;
  }
  /** The rows still listed under `parentId`: a lead's own, or the roots. */
  const shownUnder = (parentId: string | null) =>
    rows.filter((row) => shown(row) && rootOf(row) === parentId);
  /** The rows as one flat tree on the nesting lines (tree-lines.ts). */
  const tree = $derived(
    flatTree(
      shownUnder(null),
      (row) => shownUnder(row.s.id),
      (row) => row.s.id
    )
  );
  /** The ring's share: only a tray with sessions to stop counts. */
  const progress = $derived.by(() => {
    if (rows.length === 0) {
      return;
    }
    return total > 0 ? arrivedCount / total : 0;
  });

  /* ── A row ───────────────────────────────────────────────────────── */

  /** What a row says it is doing, before and through its stop. */
  function statusOf(row: StopRow) {
    if (row.state === "stopping") {
      return { word: STOPPING_LABEL, dot: null, tone: "busy" } as const;
    }
    if (row.state === "stopped") {
      return { word: STOPPED_LABEL, dot: "done", tone: "quiet" } as const;
    }
    if (row.state === "failed") {
      return { word: "Couldn't stop", dot: "failed", tone: "failed" } as const;
    }
    if (row.state === "away") {
      const machine = nameOf(row.s.machineId);
      return {
        // Caw off's unchecked row runs on: only its machine is away.
        word:
          picks && choosing && !on.has(row.s.id)
            ? cawOffWords.away(machine)
            : `Stops when ${machine} is back`,
        dot: "away",
        tone: "quiet",
      } as const;
    }
    const activity = activityOf(row.s.id);
    if (activity === "blocked") {
      return { word: "Needs you", dot: "needs", tone: "attention" } as const;
    }
    if (activity === "working") {
      return { word: "Working", dot: "working", tone: "working" } as const;
    }
    return { word: "Idle", dot: "idle", tone: "quiet" } as const;
  }

  /** What a row's mark plays: what its session is doing, then how its stop went. */
  function markOf(row: StopRow): MarkStatus {
    switch (row.state) {
      case "failed":
        return "fail";
      case "away":
        return "away";
      case "stopped":
        return "done";
      case "kept":
      case "stopping":
        return "idle";
      case "running":
        break;
      default:
        return row.state satisfies never;
    }
    const activity = activityOf(row.s.id);
    if (activity === "blocked") {
      return "attn";
    }
    return activity === "working" ? "live" : "idle";
  }

  /** The rows' columns: mark and title, status, trailing figure, and Caw off's box. */
  const trayCols = $derived(
    `minmax(0, 1fr) max-content max-content${picks ? " max-content" : ""}`
  );

  /** The confirm's rest icon, what the end does: the slot the tiles land in. */
  const CONFIRM_ICON = {
    forget: IconArchive,
    delete: IconDeleteForGood,
    "caw-off": IconMoonSleep,
  } as const;

  /** What a row's status says as it stops: its column is as wide as the widest. */
  const STOP_WORDS = [STOPPING_LABEL, STOPPED_LABEL] as const;

  /** A landed tile fades into the ring where it stands. */
  const intoRing = appear;
</script>

{#snippet branch()}
  {#each tree as entry (entry.key)}
    {const { line, node: row } = $derived(entry)}
    {const status = $derived(statusOf(row))}
    {const kids = $derived(shownUnder(row.s.id))}
    {const shownAs = $derived(row.view)}
    {const title = $derived(
      shownAs.title ??
        resolveSessionTitle({
          title: row.s.title,
          cwd: startedInOf(row.s),
          id: row.s.id,
        })
    )}
    <!-- Away, on a phone's tray, its status takes a second line: its mark
         stands at the top of a first line as tall as the mark, and its
         lines meet it there. A row that leaves the list unflown (Caw off's
         kept rows as he is pressed off) or comes back to it (the press
         refused) folds; a stopped one has already folded shut behind its
         tile. -->
    <li
      class="folds-away kit-tree-row col-span-full grid grid-cols-subgrid @min-xs/stop-tray:@max-sm/stop-tray:has-data-away:kit-tree-on-mark"
      {...lineAttrs(line)}
      data-row={row.s.id}
      style:--line-depth={line.depth}
      {@attach item(row.s.id)}
      {@attach refolds(() => row.state === "away", LINE_FOLD)}
      data-flown={row.departed || undefined}
      in:comes
      out:goes
    >
      <TreeLine {line} />
      <div
        data-slot="rin"
        class="col-span-full grid min-w-0 grid-cols-subgrid motion-safe:transition-[opacity] duration-(--duration-base) ease-out motion-safe:in-data-flown:opacity-0"
        style:--fault-indent="var(--spacing-items)"
        style:--fault-end="var(--spacing-items)"
      >
        <!-- The row's three cells stand on the list's columns (subgrid): its
             mark and title, then its status as wide as the widest status
             shown, then its trailing figure, so the title takes all the
             room the others leave; Caw off's box last. A nested list's
             inset moves only the first. Caw off's whole row is its box's
             label, its element one for the whole run: changed at the press,
             the row was drawn anew and its words swapped with no fade. -->
        <svelte:element
          this={picks ? "label" : "div"}
          for={picks && choosing ? `${uid}-${row.s.id}` : undefined}
          data-slot="row"
          class={[
            "group col-span-full grid min-h-row-compact grid-cols-subgrid items-center py-0 pr-items pl-items text-tx",
            picks && "rounded-sm",
            picks && choosing && "row-fill press-tint",
          ]}
          data-away={row.state === "away" || undefined}
          data-picking={(picks && choosing) || undefined}
        >
          <span
            data-slot="lead"
            class="flex min-w-0 items-center mark-inside mark-line"
            data-box
          >
            <SessionMark
              agent={agentOf(row)}
              count={kids.length}
              status={markOf(row)}
            />
            <span
              data-slot="title"
              class="m-0 min-w-0 flex-auto overflow-clip text-balance text-ellipsis whitespace-nowrap text-tx type-label"
              ><span class="sr-only">{status.word}: </span>
              {#if shownAs.href && !(picks && choosing)}
                <a
                  class="text-inherit no-underline hover:underline hover:underline-offset-3"
                  href={shownAs.href}>{title}</a
                >
              {:else}
                {title}
              {/if}</span
            >
          </span>
          <!-- Away, on a phone's tray: its long status takes a line of its
               own under the title. -->
          <span
            data-slot="status"
            class="inline-flex items-center gap-inside mark-line type-label whitespace-nowrap text-tx-2 @min-xs/stop-tray:@max-sm/stop-tray:group-data-away:col-span-full @min-xs/stop-tray:@max-sm/stop-tray:group-data-away:row-start-2 @min-xs/stop-tray:@max-sm/stop-tray:group-data-away:ps-stat-away-indent @min-xs/stop-tray:@max-sm/stop-tray:group-data-away:pb-inside"
            data-stop-tray-tone={status.tone}
            data-box
          >
            <span class="contents @max-sm/stop-tray:hidden" data-box
              ><StatusGlyph status={status.dot} /></span
            >
            <!-- In the rail's room the glyph says it alone, at the row's
                 end, its words in its tooltip; the title's hidden words say
                 them to a reader. -->
            <Tip label={status.word} tap>
              {#snippet children(tip)}
                <span
                  {...tip}
                  class="grid place-items-center @min-xs/stop-tray:hidden"
                  data-box
                  data-slot="status-mark"
                  ><StatusGlyph status={status.dot} /></span
                >
              {/snippet}
            </Tip>
            <!-- A new word cross-fades over the old one where it stands
                 (crossIn/crossOut, the leaving one pinned out of the flow),
                 the cell as wide as the widest word the stop says (a line
                 of no height each), so the column holds its width and
                 nothing beside it moves as a row stops. The cell is a box
                 on the mark line; its word is the run it trims. -->
            <span
              class={[
                "relative inline-block @max-xs/stop-tray:hidden",
                status.tone === "failed" && "text-danger",
              ]}
              data-box
            >
              {#key status.word}
                <span class="block mark-text" in:crossIn out:crossOut
                  >{status.word}</span
                >
              {/key}
              {#each STOP_WORDS as word (word)}
                <span
                  aria-hidden="true"
                  class="invisible block h-0 overflow-clip fold-flat"
                  >{word}</span
                >
              {/each}
            </span>
          </span>
          <span
            data-slot="num"
            class="text-end whitespace-nowrap text-tx-2 type-meta num @max-sm/stop-tray:group-data-away:col-start-3 @max-sm/stop-tray:group-data-away:row-start-1 @max-xs/stop-tray:hidden"
            >{trailOf(row)}</span
          >
          {#if picks}
            <!-- Settled through the stops: only checked rows stand then. -->
            <span
              data-slot="pick"
              class="grid flex-none place-items-center @max-sm/stop-tray:group-data-away:col-start-4 @max-sm/stop-tray:group-data-away:row-start-1"
              data-box
            >
              <Checkbox
                id="{uid}-{row.s.id}"
                aria-label={cawOffWords.stopOne(title)}
                checked={on.has(row.s.id)}
                disabled={!choosing}
                onCheckedChange={(next) => toggle(row.s.id, next)}
              />
            </span>
          {/if}
        </svelte:element>
        <RowFault
          again={() => onstopone(row.s.id)}
          class="col-span-full"
          reason={row.state === "failed" ? row.error : null}
        />
      </div>
    </li>
  {/each}
{/snippet}

{#snippet landed()}
  {#each arrivals as arrival (arrival.id)}
    <span
      class="absolute inset-0 grid place-items-center"
      out:intoRing
      {@attach land(() => `${uid}-stop:${arrival.id}`, { uniform: true })}
      ><AgentMark agent={arrival.agent ?? ""} size="dot" state="done" /></span
    >
  {/each}
{/snippet}

{#if job.open}
  <!-- Unfolds under what asked for it, in the page's flow. In a card, its
       words and actions stand on the card's inset, the rows' fills an item's
       room past them. -->
  <Unfold class={className}
    ><section
      aria-labelledby="{uid}-title"
      class={[
        "@container/stop-tray min-w-0 ps-ask-indent pe-ask-end",
        look === "section" && "py-inside",
      ]}
      data-stop-tray={job.projectId}
      data-stop-kind={job.kind}
      data-phase={phase}
      style:--ask-indent={look === "card" ? "0px" : undefined}
      style:--ask-end={look === "card" ? "0px" : undefined}
      {...rest}
    >
      <!-- One column as wide as the tile, never its rows' widest title: a
         row truncates inside it rather than pushing the confirm out. In a
         card the card is its surface. Its height tweens to each state's.
         A flex column, as the list in it is: what folds out of one gives
         its gap back with it (`Unfold`), which a grid's gap,
         a track of its own, never lets go of. -->
      <div
        bind:this={tile}
        data-slot="tile"
        class={[
          "flex flex-col gap-items",
          look === "section" && elevatedVariants({ look: "inset" }),
        ]}
        {@attach land(() => share)}
        {@attach morph()}
      >
        <div data-slot="head" class="flex min-w-0 gap-items">
          <div data-slot="words" class="grid min-w-0 flex-auto gap-inside">
            <!-- Its words cross-fade where they stand as he is off. -->
            <p
              data-slot="title"
              class="m-0 min-w-0 flex-auto overflow-clip text-balance text-ellipsis whitespace-nowrap text-tx type-label"
              id="{uid}-title"
              {@attach crossfades(() => heading)}
            >
              {heading}
            </p>
            <!-- As wide as the head, whatever its words: sized to them, it
               followed the morph's own box and narrowed mid-morph. Its
               words say each state ("Stopped 3 sessions."), so they are
               announced as they change. -->
            <!-- No line where its words are empty (a delete with nothing
               stopped, once it runs). -->
            <!-- A new line cross-fades over the old one where it stands
               (crossfades: the old one pinned out of the flow beside it). -->
            <!-- A line of another height folds to it on the morph's clock. -->
            <p
              aria-live="polite"
              class="m-0 text-pretty text-tx-2 type-meta data-empty:hidden"
              data-empty={description === "" || undefined}
              {@attach crossfades(() => description)}
              {@attach refolds(() => description, LINE_FOLD)}
            >
              {description}
            </p>
          </div>
        </div>
        {#if listing}
          <!-- It stands, emptied as each row folds behind its tile, until the
             end is said: its last row's fold is the last resize the
             landings make, and it folds away whole at the end, the body's
             morph on its clock. -->
          <Unfold class={look === "card" ? "-mx-items" : undefined}
            ><div data-slot="list" class="flex min-w-0 flex-col gap-inside">
              {#if allShown}
                <!-- Caw off's box over the rows, in their box column, checks or
                 clears them all. It stays through the stops, settled, so the
                 list under it holds its place. -->
                <Unfold
                  ><label
                    for="{uid}-all"
                    data-slot="all"
                    class={[
                      "flex min-h-row-compact items-center gap-items rounded-sm mark-line ps-items pe-items",
                      choosing && "row-fill press-tint",
                    ]}
                    data-picking={choosing || undefined}
                  >
                    <span data-box class="min-w-0 flex-auto text-tx type-label"
                      >{cawOffWords.all(rows.length)}</span
                    >
                    <span
                      data-box
                      class="grid size-icon-16 flex-none place-items-center"
                    >
                      <Checkbox
                        id="{uid}-all"
                        checked={picked === rows.length}
                        disabled={!choosing}
                        indeterminate={picked > 0 && picked < rows.length}
                        onCheckedChange={(next) => {
                          onpick?.(next ? rows.map((row) => row.s.id) : []);
                        }}
                      />
                    </span>
                  </label></Unfold
                >
              {/if}
              <!-- The rows scroll here past a third of the window, so the
                 title and the confirm are read together however many run. -->
              <ul
                data-slot="sessions"
                aria-label={picks ? cawOffWords.list : "Running sessions"}
                class="kit-tree kit-edge-fade-block fade-len-row fold-flat grid max-h-dvh-32 grid-cols-(--tray-cols) gap-x-items overflow-y-auto"
                data-roots="touch"
                style:--tray-cols={trayCols}
              >
                {@render branch()}
              </ul>
            </div></Unfold
          >
        {/if}
        {#if job.kind === "delete"}
          <FromDiskBox
            checked={job.fromDisk}
            disabled={!choosing}
            onchange={onfromdisk}
            places={job.places.map((place) => ({
              machine: nameOf(place.machineId),
              made: place.made,
              path: place.path,
              within: place.within.map((one) => one.name),
            }))}
          />
        {/if}
        <!-- The end refused: the hub's words, beside the confirm that goes on
           from here, from the title's own start. -->
        <RowFault end="0" indent="0" reason={job.refusal} />
        <div data-slot="actions" class="flex flex-wrap justify-end gap-items">
          <!-- While the end itself runs nothing can call it back: it fades
             where it stands, holding its place, and Close fades in there. -->
          <span
            class={[
              "inline-flex transition-[opacity] duration-(--duration-fast) ease-out",
              cancelLabel === null && "pointer-events-none opacity-0",
            ]}
            inert={cancelLabel === null}
          >
            <Button
              data-stop-cancel
              label={cancelLabel ?? words.keep}
              onclick={cancelPress}
              size="sm"
              variant="ghost"
              words={cancelWords}
            />
          </span>
          <Button
            arrivals={landed}
            data-beat={beat}
            data-stop-confirm
            failed={phase === "fail"}
            icon={CONFIRM_ICON[job.kind]}
            label={confirmLabel}
            onclick={press}
            {pending}
            {pendingLabel}
            {progress}
            size="sm"
            primary={confirmLook === "primary" ? primary : undefined}
            variant={confirmVariant}
            words={confirmWords}
          />
        </div>
      </div>
    </section></Unfold
  >
{/if}
