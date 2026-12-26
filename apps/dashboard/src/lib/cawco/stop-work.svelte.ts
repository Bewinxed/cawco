/**
 * Stopping a project's running sessions before an end of the caller's (a
 * forget, a delete for good, Caw turned off), kept by the work, not by its
 * tray (DESIGN.md, The Work Outlives Its Surface Rule). Every job's tray is
 * StopTray, which shows a job from here: its rows, how far each stop has
 * got, the end, a refusal. A forget's and a delete's stops every row (a
 * delete's also asks whether its files on disk go, `fromDisk`); Caw off's
 * rows are each checked to stop (`picked`), the unchecked ones kept running,
 * and its one confirm turns him off and stops the checked ones in one request.
 *
 * Cancel, Esc or Stop waiting puts the tray away. Before the stop is pressed
 * that drops the ask, since nothing has started; after it, the job is
 * parked and goes on: each stop lands as its machine confirms it, and the
 * end runs once none is left. Parked, it shows on the project's row in the
 * rail, and where it was asked (StopParked): the stops landing, then a
 * failure in words, which stands until the reader acts on it. A press there
 * brings the tray back where it was.
 *
 * Every job is kept in the tab's storage. A reload reads what still runs
 * from the hub: a stop under way whose session no longer runs has landed,
 * one still listed is still stopping, and the end runs once none is left.
 */

import type { Activity } from "@cawco/core/activity";
import { detach } from "@cawco/core/detach";
import type { ProjectStopFrame } from "@cawco/core/frames";
import type { PlaceProject } from "@cawco/core/place-nesting";
import type {
  CawRunning,
  ProjectConversationView,
} from "@cawco/core/project-conversation";
import { cawOffEndWords, cawOffWords } from "@cawco/core/words/caw-off";
import { type EndWords, projectEndWords } from "@cawco/core/words/project-ends";
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { z } from "zod";
import { StopJobSchema } from "#lib/cawco/stored-shapes.js";
import { hub } from "#lib/platform/hub.js";
import { failureWords, hubAsk, hubRefusal } from "#lib/platform/hub-read.js";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { route } from "#lib/platform/motion/route.svelte.js";
import { readJson, writeJson } from "#lib/platform/storage.js";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { type EndKind, endHost, offerBringBack } from "./project-end.svelte";
import { asksStore } from "./stores/asks.svelte";
import {
  cawOf,
  configureCaw,
  deleteProjectForGood,
  forgetProject,
  onProjectStop,
  projectRunning,
  type RunningSession,
  readProjects,
  stopProjectSessions,
} from "./stores/projects.svelte";

/** Where a tray stands. */
type StopPhase =
  "none" | "list" | "armed" | "stopping" | "fail" | "ending" | "done";

/** What a job ends in once nothing it stops still runs. */
export type StopKind = EndKind | "caw-off";

/** A listed session and how far its stop has got. */
export interface StopRow {
  /** Its tile has landed in the button: it counts toward the ring. */
  arrived: boolean;
  /** Its tile has left the row: the row is folding shut, or shut. */
  departed: boolean;
  error: string | null;
  /** The row has folded shut and is drawn no more. */
  gone: boolean;
  /** Its machine is away and the hub has recorded its stop for when it is back. */
  owed: boolean;
  s: RunningSession;
  /**
   * `away`: its machine is not connected; it stops when it is back. `kept`:
   * left unchecked as Caw went off, it runs to its end, not this job's.
   */
  state: "running" | "away" | "stopping" | "stopped" | "failed" | "kept";
  /** Its title, link and what it is, where the caller names them. */
  view: { href?: string; kind?: "attempt" | "delegate"; title?: string };
}

export interface StopJob {
  /** The place the tray stands in (`head:<id>`, `rail:<id>`, `caw:<id>`). */
  at: string;
  /** A delete only: its checkouts on disk and its sessions' transcripts go too. */
  fromDisk: boolean;
  kind: StopKind;
  /** Caw-off only: the first stop turned him off. */
  off: boolean;
  /** The tray stands; false: the job is parked. */
  open: boolean;
  phase: StopPhase;
  /** Caw off: the rows checked to stop, every one at first. */
  picked: string[];
  /**
   * A delete only: the project's checkouts as it listed them when asked,
   * each with the live projects whose checkout holds it; its files box
   * removes those CawCo made (`made`), and the rest stay on disk.
   */
  places: {
    machineId: string;
    made: boolean;
    path: string;
    within: PlaceProject[];
  }[];
  /** When the stop was pressed (Date.now()), for a slow row's seconds. */
  pressedAt: number;
  projectId: string;
  projectName: string;
  /** The end refused, or Caw off's turning off: the hub's words. */
  refusal: string | null;
  rows: StopRow[];
  /** How many were listed when the stop was pressed: the ring's whole. */
  total: number;
  /** A delete only: how many of the person's messages still wait for its sessions, and go with them. */
  waiting?: number;
}

/** A job's words, for its project: a delete's by its files box as it stands. */
export function endWordsOf(job: StopJob): EndWords {
  if (job.kind === "caw-off") {
    return cawOffEndWords(job.projectName);
  }
  return job.kind === "delete"
    ? projectEndWords.delete(
        job.projectName,
        job.fromDisk && job.places.some((place) => place.made)
      )
    : projectEndWords.forget(job.projectName);
}

/** A Caw-off row as the tray names it: what it is, its session, an attempt by its task. */
function cawView(one: CawRunning): StopRow["view"] {
  const href = `/session/${encodeURIComponent(one.id)}`;
  const title = one.taskTitle ?? one.title;
  return title ? { href, kind: one.kind, title } : { href, kind: one.kind };
}

const asRows = (
  listed: RunningSession[],
  view: (s: RunningSession) => StopRow["view"] = () => ({})
): StopRow[] =>
  listed.map((s) => ({
    s: {
      cwd: s.cwd,
      id: s.id,
      machineId: s.machineId,
      offline: s.offline,
      parentId: s.parentId,
      title: s.title,
    },
    view: view(s),
    state: s.offline ? "away" : "running",
    owed: false,
    departed: false,
    arrived: false,
    gone: false,
    error: null,
  }));

/**
 * The rows a stop now would cut mid-turn: still running here, and working
 * or waiting on the person as the rows themselves say (StopTray `statusOf`).
 * An idle session's stop ends nothing under way, so it is never asked twice.
 */
const midTurn = (
  job: StopJob,
  activityOf: (id: string) => Activity = (id) => asksStore.activityOf(id)
): StopRow[] =>
  job.rows.filter(
    (row) => row.state === "running" && activityOf(row.s.id) !== "idle"
  );

/** The key a job is kept under. */
const keyOf = (kind: StopKind, projectId: string) => `${kind}:${projectId}`;

/** Caw's switch's place (CawLeadSwitch): his off tray stands there when asked there. */
export const cawOffAt = (projectId: string): string => `caw:${projectId}`;

/**
 * His seat's switch's place on the project head (CawSeatSwitch), apart from
 * his settings' while both are drawn: a tray asked from one stands at it
 * alone.
 */
export const cawSeatAt = (projectId: string): string => `caw-seat:${projectId}`;

/** The key a tray travels under, into its parked place and back out. */
export const stopShare = (job: { kind: StopKind; projectId: string }): string =>
  `stop-tray:${keyOf(job.kind, job.projectId)}`;

/** A tray mounted for a job: how its stopped rows fly into its button. */
interface Flier {
  fly: (row: StopRow) => void;
}

const KEY = "cawco:stop-work";

class StopWork {
  jobs = $state<Record<string, StopJob>>({});
  /** The places drawn now that can hold a tray (`head:<id>`, `rail:<id>`, `caw:<id>`). */
  private readonly places = new SvelteSet<string>();
  private readonly timers = new Map<
    string,
    Set<ReturnType<typeof setTimeout>>
  >();
  private readonly fliers = new Map<string, Flier>();
  private readonly cawViews = new Map<
    string,
    Set<(view: ProjectConversationView) => void>
  >();
  /** Jobs ended by Keep project while their tray folds away: their end never runs. */
  private readonly abandoned = new WeakSet<StopJob>();
  /** The one `project.stop` listener every job hears through, once one stop runs. */
  private unhear: (() => void) | null = null;

  constructor() {
    if (typeof window === "undefined") {
      return;
    }
    // A job kept before a delete could be asked holds no files box and no
    // places: it reads as a forget with neither; one kept before a place
    // named the projects holding it names none, and one kept before a place
    // said CawCo made it names it the person's. So a stop parked across
    // the update is not dropped with the record it sits in.
    const kept = readJson(
      KEY,
      z.record(
        z.string(),
        z.preprocess((raw) => {
          if (!(raw && typeof raw === "object")) {
            return raw;
          }
          const job = { fromDisk: false, places: [], ...raw };
          return Array.isArray(job.places)
            ? {
                ...job,
                places: job.places.map((place: unknown) =>
                  place && typeof place === "object"
                    ? { made: false, within: [], ...place }
                    : place
                ),
              }
            : job;
        }, StopJobSchema)
      ),
      {},
      "session"
    );
    for (const job of Object.values(kept)) {
      // A tile in flight as the page went has landed.
      for (const row of job.rows) {
        row.departed = row.state === "stopped";
        row.arrived =
          row.state === "stopped" || row.owed || row.state === "kept";
        row.gone = row.state === "stopped";
      }
      job.phase = job.phase === "armed" ? "list" : job.phase;
    }
    this.jobs = kept;
  }

  /**
   * Each job the page held as it went, resumed: what still runs is read from
   * the hub. The app starts it once (start.ts `startApp`); making the store
   * only reads what the tab kept, and until then a kept job's tray stands as
   * the page left it. Returns its stop: the `project.stop` listener a resume
   * took up released.
   */
  start(): () => void {
    for (const key of Object.keys(this.jobs)) {
      detach(this.resume(key), "resume");
    }
    return () => {
      this.unhear?.();
      this.unhear = null;
    };
  }

  /** Writes every job to the tab's storage. */
  private keep(): void {
    // Read untracked: a write from inside an effect never makes it depend on every job.
    untrack(() => writeJson(KEY, $state.snapshot(this.jobs), "session"));
  }

  /** The job of `kind` on `projectId`, or null. */
  of(kind: StopKind, projectId: string): StopJob | null {
    return this.jobs[keyOf(kind, projectId)] ?? null;
  }

  /** Every job on `projectId`. */
  on(projectId: string): StopJob[] {
    return Object.values(this.jobs).filter(
      (job) => job.projectId === projectId
    );
  }

  /* ── Asking ─────────────────────────────────────────────────────── */

  /**
   * A forget or a delete asked at `at`, with what runs read: the tray stands
   * there. A delete keeps the project's checkouts for its files box.
   */
  askEnd(
    kind: EndKind,
    project: {
      id: string;
      name: string;
      places: {
        kind: string;
        machineId: string;
        made: boolean;
        path: string;
        within: PlaceProject[];
      }[];
    },
    at: string,
    sessions: RunningSession[],
    waiting: number
  ): void {
    this.ask({
      at,
      kind,
      waiting,
      projectId: project.id,
      projectName: project.name,
      rows: asRows(sessions),
      picked: [],
      places:
        kind === "delete"
          ? project.places
              .filter((place) => place.kind === "checkout")
              .map(({ machineId, made, path, within }) => ({
                machineId,
                made,
                path,
                within,
              }))
          : [],
    });
  }

  /** Delete's files box, before its stop is pressed. */
  setFromDisk(job: StopJob, on: boolean): void {
    if (!["none", "list", "armed"].includes(job.phase)) {
      return;
    }
    job.fromDisk = on;
    job.refusal = null;
    this.keep();
  }

  /** Caw turned off while what he started still runs: the tray stands under the switch, every row checked. */
  askCawOff(
    project: { id: string; name: string },
    at: string,
    running: CawRunning[]
  ): void {
    const views = new Map(running.map((one) => [one.id, cawView(one)]));
    this.ask({
      at,
      kind: "caw-off",
      projectId: project.id,
      projectName: project.name,
      rows: asRows(running, (s) => views.get(s.id) ?? {}),
      picked: running.map((one) => one.id),
      places: [],
    });
  }

  /** Caw off's boxes: the rows that stop. */
  pick(job: StopJob, ids: string[]): void {
    job.picked = ids;
    job.refusal = null;
    this.keep();
  }

  private ask(job: {
    at: string;
    kind: StopKind;
    picked: string[];
    places: StopJob["places"];
    projectId: string;
    projectName: string;
    rows: StopRow[];
    waiting?: number;
  }): void {
    const key = keyOf(job.kind, job.projectId);
    // A forget and a delete are one project's two ends: the one already
    // under way is the project's, and the tray comes back to it; one only
    // asked gives way to the new ask.
    const ends: StopKind[] =
      job.kind === "caw-off" ? ["caw-off"] : ["forget", "delete"];
    for (const kind of ends) {
      const standing = this.jobs[keyOf(kind, job.projectId)];
      if (!standing) {
        continue;
      }
      if (!["none", "list", "armed"].includes(standing.phase)) {
        this.reopen(standing, job.at);
        return;
      }
      if (kind !== job.kind) {
        this.drop(standing);
      }
    }
    this.quiet(key);
    this.jobs[key] = {
      ...job,
      fromDisk: false,
      open: true,
      off: false,
      phase: job.rows.length > 0 ? "list" : "none",
      pressedAt: 0,
      refusal: null,
      total: 0,
    };
    this.keep();
  }

  /** Hands the page's Caw the hub's view of him once a stop or a finish turned him off. */
  onCawView(
    projectId: string,
    take: (view: ProjectConversationView) => void
  ): () => void {
    const set = this.cawViews.get(projectId) ?? new Set();
    set.add(take);
    this.cawViews.set(projectId, set);
    return () => set.delete(take);
  }

  private settled(projectId: string, view: ProjectConversationView): void {
    for (const take of this.cawViews.get(projectId) ?? []) {
      take(view);
    }
  }

  /* ── The tray's presses ─────────────────────────────────────────── */

  /**
   * The confirm: Caw off turns him off and stops the checked rows; a forget
   * stops them all, arming first only when that would cut a turn short
   * (`midTurn`); either tries again, or ends with nothing running.
   */
  press(job: StopJob): void {
    if (
      job.kind === "caw-off" &&
      (job.phase === "list" || job.phase === "none")
    ) {
      this.turnOff(job);
    } else if (job.phase === "list" && midTurn(job).length > 0) {
      job.phase = "armed";
      this.keep();
    } else if (job.phase === "list" || job.phase === "armed") {
      job.total = job.rows.length;
      this.stop(
        job,
        job.rows.map((row) => row.s.id)
      );
    } else if (job.phase === "fail") {
      detach(this.retry(job), "retry");
    } else if (job.phase === "none") {
      detach(this.finish(job), "finish");
    }
  }

  /** One failed row's Try again: its stop alone. */
  stopOne(job: StopJob, id: string): void {
    this.stop(job, [id]);
  }

  /**
   * Caw off's confirm: the unchecked rows are kept (they run on, counted
   * as done for this job), and one request turns him off and stops the
   * checked ones. None checked, he is just turned off.
   */
  private turnOff(job: StopJob): void {
    const picked = new Set(job.picked);
    const ids = job.rows
      .filter((row) => picked.has(row.s.id))
      .map((row) => row.s.id);
    if (ids.length === 0) {
      detach(this.finish(job), "finish");
      return;
    }
    for (const row of job.rows) {
      if (!picked.has(row.s.id)) {
        row.state = "kept";
        row.arrived = true;
      }
    }
    job.total = ids.length;
    this.stop(job, ids);
  }

  /** Caw off refused before anything stopped: the ask again, its boxes as they were, the hub's words in it. */
  private unpress(job: StopJob, refusal: string | null): void {
    for (const row of job.rows) {
      if (row.state !== "stopped") {
        row.state = row.s.offline ? "away" : "running";
        row.arrived = false;
        row.error = null;
      }
    }
    job.total = 0;
    job.refusal = refusal;
    job.phase = job.rows.length > 0 ? "list" : "none";
    this.keep();
  }

  /**
   * Cancel, Esc, Stop waiting, Close: the tray goes. Before the stop it
   * drops the ask; after it, the job is parked and goes on; ended, it is done.
   */
  dismiss(job: StopJob): void {
    if (["none", "list", "armed", "done"].includes(job.phase)) {
      this.close(job);
      return;
    }
    job.open = false;
    // Nothing flies while the tray is away: each stop counts as it lands.
    for (const row of job.rows) {
      if (row.state === "stopped" && !row.arrived) {
        this.arrive(job, row);
      }
    }
    this.keep();
  }

  /**
   * Keep project, while the stops land or after a refusal: the attempt
   * ends here. Sessions already stopped stay stopped; the end never runs,
   * so the project stays as it is.
   */
  keepProject(job: StopJob): void {
    if (job.kind === "caw-off" || !["stopping", "fail"].includes(job.phase)) {
      return;
    }
    this.quiet(jobKey(job));
    this.abandoned.add(job);
    this.close(job);
  }

  /**
   * Whether Caw reads as awake on `projectId`: the hub's word (`on`), held
   * awake while his off tray stands and its stops still land. The hub turns
   * him off at the press, but the tray says "Caw is off" only at its end, so
   * his switch and his scene turn with it, never in the middle of the stops.
   */
  awake(projectId: string, on: boolean | null): boolean | null {
    const job = this.of("caw-off", projectId);
    return job?.open && job.off && job.phase !== "done" ? true : on;
  }

  /** Whether the place `at` is drawn now. */
  drawn(at: string): boolean {
    return this.places.has(at);
  }

  /**
   * An end is asked at `at`: what runs is still being read, or its tray
   * stands there. It holds the focus, so the menu that asked leaves it there
   * as it closes, whichever of the two comes first.
   */
  asksAt(at: string): boolean {
    return (
      endHost.at === at ||
      Object.values(this.jobs).some((job) => job.open && job.at === at)
    );
  }

  /** A place that can hold a tray is drawn; it is gone when the returned call runs. */
  place(at: string): () => void {
    this.places.add(at);
    return () => this.places.delete(at);
  }

  /**
   * One press on its parked place (`from`): the tray again where it stood,
   * while that place is drawn; else at `from`.
   */
  reopen(job: StopJob, from: string): void {
    const at = this.places.has(job.at) ? job.at : from;
    job.at = at;
    job.open = true;
    this.keep();
  }

  /** A tray drawn for `job` flies its stopped rows into its button. */
  attach(job: StopJob, flier: Flier): () => void {
    const key = keyOf(job.kind, job.projectId);
    this.fliers.set(key, flier);
    return () => {
      if (this.fliers.get(key) === flier) {
        this.fliers.delete(key);
      }
    };
  }

  /* ── Each stop, as the hub reports it ───────────────────────────── */

  private listen(): void {
    if (this.unhear) {
      return;
    }
    this.unhear = onProjectStop((frame: ProjectStopFrame) => {
      for (const job of Object.values(this.jobs)) {
        if (job.projectId === frame.projectId) {
          this.heard(job, frame.instanceId, frame.outcome, frame.error ?? null);
        }
      }
    });
  }

  /** Stops `ids` in one request; each row turns as the hub reports it. */
  private stop(job: StopJob, ids: string[]): void {
    job.phase = "stopping";
    job.refusal = null;
    job.pressedAt = Date.now();
    for (const row of job.rows) {
      // A row whose machine is away keeps saying so; the hub records its stop.
      if (ids.includes(row.s.id) && row.state !== "away") {
        row.state = "stopping";
        row.error = null;
      }
    }
    this.keep();
    this.listen();
    this.request(job, ids)
      .then((already) => {
        for (const id of already) {
          this.heard(job, id, "stopped", null);
        }
      })
      .catch((error: unknown) => {
        const reason = failureWords(error);
        if (job.kind === "caw-off" && !job.off) {
          // Turning him off was refused: nothing stopped, and he is still on.
          this.unpress(job, reason);
          return;
        }
        for (const id of ids) {
          this.heard(job, id, "failed", reason);
        }
      });
  }

  /**
   * The hub asked to stop `ids`; each one's end arrives as `project.stop`.
   * It answers the ids it says had already ended: stopped now. Caw off's
   * first stop turns him off, and the hub stops the ones checked.
   */
  private async request(job: StopJob, ids: string[]): Promise<string[]> {
    if (job.kind !== "caw-off" || job.off) {
      await stopProjectSessions(job.projectId, ids);
      return [];
    }
    const view = await configureCaw(job.projectId, {
      on: false,
      initiated: { stop: ids },
    });
    job.off = true;
    this.keep();
    this.settled(job.projectId, view);
    const still = new Set(view.running.map((one) => one.id));
    return ids.filter((id) => !still.has(id));
  }

  /** The failed rows again; a refused end reads what still runs and stops it. */
  private async retry(job: StopJob): Promise<void> {
    const failedIds = job.rows
      .filter((row) => row.state === "failed")
      .map((row) => row.s.id);
    if (failedIds.length > 0) {
      this.stop(job, failedIds);
      return;
    }
    if (job.kind === "caw-off") {
      // What still runs could not be read: read it again; nothing unchecked is stopped.
      job.refusal = null;
      job.phase = "stopping";
      await this.resume(jobKey(job));
      return;
    }
    let again: RunningSession[];
    try {
      again = await projectRunning(job.projectId);
    } catch (error) {
      job.refusal = failureWords(error);
      this.keep();
      return;
    }
    const known = new Set(job.rows.map((row) => row.s.id));
    job.rows = [
      ...job.rows.filter((row) => !row.gone),
      ...asRows(again.filter((s) => !known.has(s.id))),
    ];
    const fresh = again.map((s) => s.id);
    if (fresh.length === 0) {
      await this.finish(job);
      return;
    }
    job.total += fresh.filter((id) => !known.has(id)).length;
    this.stop(job, fresh);
  }

  private heard(
    job: StopJob,
    id: string,
    outcome: "stopped" | "failed" | "deferred",
    error: string | null
  ): void {
    const row = job.rows.find((each) => each.s.id === id);
    if (!row || row.state === "stopped" || this.jobs[jobKey(job)] !== job) {
      return;
    }
    if (outcome === "deferred") {
      // Its machine is away (or went away before it answered): the stop is
      // recorded for its return. Counted now; it stays where it is.
      row.state = "away";
      row.owed = true;
      row.error = null;
      this.arrive(job, row);
    } else if (outcome === "failed") {
      if (row.state === "stopping") {
        row.state = "failed";
        row.error = error;
      }
    } else {
      row.state = "stopped";
      row.error = null;
      const flier = job.open ? this.fliers.get(jobKey(job)) : undefined;
      if (flier) {
        // Its word and glyph turn first; its tile leaves after the fade.
        this.after(job, dur("--duration-base"), () => flier.fly(row));
      } else {
        row.departed = true;
        row.gone = true;
        this.arrive(job, row);
      }
    }
    settle(job);
    this.keep();
  }

  /**
   * A row has landed in the button (or, parked, counted): the ring takes its
   * share. Its lead may go next; the last one makes the ring whole, and after a
   * beat the end runs.
   */
  arrive(job: StopJob, row: StopRow): void {
    if (row.arrived) {
      return;
    }
    row.arrived = true;
    const parent = job.rows.find((each) => each.s.id === row.s.parentId);
    const flier = job.open ? this.fliers.get(jobKey(job)) : undefined;
    if (parent && flier) {
      this.after(job, dur("--duration-fast") / 2, () => flier.fly(parent));
    }
    if (job.rows.every((each) => each.arrived)) {
      this.after(job, dur("--duration-fast"), () => {
        detach(this.finish(job), "finish");
      });
    }
    this.keep();
  }

  /* ── The end ─────────────────────────────────────────────────────── */

  private async finish(job: StopJob): Promise<void> {
    if (
      job.phase === "ending" ||
      job.phase === "done" ||
      this.abandoned.has(job)
    ) {
      return;
    }
    const key = jobKey(job);
    job.phase = "ending";
    this.keep();
    const started = performance.now();
    try {
      if (job.kind === "forget") {
        await forgetProject(job.projectId);
      } else if (job.kind === "delete") {
        await deleteProjectForGood(job.projectId, job.fromDisk);
      } else if (!job.off) {
        // Nothing checked, or nothing he started still ran: he is turned off now, the rest finishing.
        this.settled(
          job.projectId,
          await configureCaw(job.projectId, {
            on: false,
            initiated: { stop: [] },
          })
        );
        job.off = true;
      }
    } catch (error) {
      if (this.jobs[key] !== job) {
        return;
      }
      if (job.kind === "caw-off") {
        this.unpress(job, failureWords(error));
        return;
      }
      job.refusal = failureWords(error);
      job.phase = job.rows.length > 0 ? "fail" : "none";
      this.keep();
      // Refused while something of it runs (a session started meanwhile):
      // what runs now stands in the tray, so its confirm stops it.
      await this.listStarted(job);
      return;
    }
    // The ending word is read before the ended one: an end quicker than the
    // label's morph waits for the morph to land.
    const morphing =
      job.rows.length > 0
        ? dur("--duration-base") - (performance.now() - started)
        : 0;
    if (morphing > 0 && job.open) {
      await new Promise<void>((resolve) => setTimeout(resolve, morphing));
    }
    // The ended word ("Forgotten") is said where the question was asked and
    // held there before the caller goes on (a forgotten project's page
    // leaves for home), so the end is seen in place. Parked, the end is the
    // outcome: the project's row goes with it, or Caw's switch says he is off.
    job.phase = "done";
    this.keep();
    if (job.open) {
      await new Promise<void>((resolve) =>
        setTimeout(resolve, dur("--duration-loop"))
      );
    }
    if (job.kind !== "caw-off") {
      await ended(job.projectId);
    }
    if (job.kind === "forget") {
      // Forgotten waits in the trash: the house's undo after the fact.
      offerBringBack({ id: job.projectId, name: job.projectName });
    }
    this.close(job);
  }

  /**
   * A refused end lists what runs now, when it is a session the tray does
   * not hold: the ask stands again on it, the refusal kept above the
   * confirm, which now stops it first.
   */
  private async listStarted(job: StopJob): Promise<void> {
    let running: RunningSession[];
    try {
      running = await projectRunning(job.projectId);
    } catch {
      return;
    }
    const held = new Set(
      job.rows.filter((row) => !row.gone).map((row) => row.s.id)
    );
    if (
      this.jobs[jobKey(job)] !== job ||
      running.every((one) => held.has(one.id))
    ) {
      return;
    }
    job.rows = asRows(running);
    job.total = 0;
    job.phase = "list";
    this.keep();
  }

  /** The tray folds away as it is (--duration-base), then the job goes. */
  private close(job: StopJob): void {
    if (!job.open) {
      this.drop(job);
      return;
    }
    job.open = false;
    this.keep();
    setTimeout(() => this.drop(job), dur("--duration-base"));
  }

  /* ── After a reload ─────────────────────────────────────────────── */

  /**
   * A job the page held as it went: what still runs is read from the hub. A
   * stop under way whose session no longer runs has landed; one still
   * listed is still stopping, and its end arrives as before. A forget whose
   * project the hub no longer has has ended.
   */
  private async resume(key: string): Promise<void> {
    const job = this.jobs[key];
    if (!job) {
      return;
    }
    if (job.phase === "done") {
      this.drop(job);
      return;
    }
    const read = await stillRunning(job);
    if (read === "gone") {
      // The project is gone: its end happened; a Caw off has no project to speak of.
      this.drop(job);
      if (job.kind !== "caw-off") {
        await readProjects();
      }
      return;
    }
    if (!Array.isArray(read)) {
      if (!["none", "list", "armed"].includes(job.phase)) {
        job.refusal = read.refused;
        job.phase = "fail";
        this.keep();
      }
      return;
    }
    const running = read;
    const still = new Map(running.map((s) => [s.id, s]));
    if (["none", "list", "armed"].includes(job.phase)) {
      this.askAgain(job, running);
      return;
    }
    if (
      job.kind === "caw-off" &&
      !job.off &&
      !(await this.wentOff(job, still))
    ) {
      return;
    }
    this.listen();
    for (const row of job.rows) {
      if (
        (row.state === "stopping" || row.state === "away") &&
        !still.has(row.s.id)
      ) {
        row.state = "stopped";
        row.departed = true;
        row.gone = true;
        row.arrived = true;
      }
    }
    if (job.phase === "ending") {
      job.phase = "stopping";
    }
    settle(job);
    this.keep();
    if (job.rows.every((row) => row.arrived)) {
      await this.finish(job);
    }
  }

  /** The ask, again on what runs now: a session that ended since leaves the list. */
  private askAgain(job: StopJob, running: RunningSession[]): void {
    const still = new Set(running.map((s) => s.id));
    if (job.kind === "caw-off") {
      job.rows = job.rows.filter((row) => still.has(row.s.id));
      job.picked = job.picked.filter((id) => still.has(id));
    } else {
      job.rows = asRows(running);
    }
    job.phase = job.rows.length > 0 ? "list" : "none";
    this.keep();
  }

  /**
   * Caw off whose page went while he was being turned off: the hub's
   * answer is whether he is, and so whether the stops went. Still on, the
   * ask stands again on what still runs; unread, the failure is said.
   */
  private async wentOff(
    job: StopJob,
    still: Map<string, RunningSession>
  ): Promise<boolean> {
    let view: ProjectConversationView;
    try {
      view = await cawOf(job.projectId);
    } catch (error) {
      job.refusal = failureWords(error);
      job.phase = "fail";
      this.keep();
      return false;
    }
    if (view.on) {
      job.rows = job.rows.filter((row) => still.has(row.s.id));
      job.picked = job.picked.filter((id) => still.has(id));
      this.unpress(job, null);
      return false;
    }
    job.off = true;
    return true;
  }

  private after(job: StopJob, ms: number, run: () => void): void {
    const key = jobKey(job);
    const set = this.timers.get(key) ?? new Set();
    this.timers.set(key, set);
    const timer = setTimeout(() => {
      set.delete(timer);
      if (this.jobs[key] === job) {
        run();
      }
    }, ms);
    set.add(timer);
  }

  private quiet(key: string): void {
    for (const timer of this.timers.get(key) ?? []) {
      clearTimeout(timer);
    }
    this.timers.delete(key);
  }

  private drop(job: StopJob): void {
    const key = jobKey(job);
    if (this.jobs[key] !== job) {
      return;
    }
    this.quiet(key);
    delete this.jobs[key];
    this.keep();
  }
}

function jobKey(job: StopJob): string {
  return keyOf(job.kind, job.projectId);
}

/** What of the project still runs after a reload; "gone" when the hub no longer has the project. */
async function stillRunning(
  job: StopJob
): Promise<RunningSession[] | "gone" | { refused: string }> {
  try {
    const answer = await hubAsk(
      hub.api.projects({ id: job.projectId }).running.get()
    );
    if (answer.ok) {
      return answer.value.sessions;
    }
    if (answer.refused.error.status === 404) {
      return "gone";
    }
    throw hubRefusal(answer.refused, cawOffWords.stillRunningUnreadThen);
  } catch (error) {
    return { refused: failureWords(error) };
  }
}

/** Nothing is still stopping and something failed: offer Try again. */
function settle(job: StopJob): void {
  if (
    job.phase === "stopping" &&
    !job.rows.some((row) => row.state === "stopping") &&
    job.rows.some((row) => row.state === "failed")
  ) {
    job.phase = "fail";
  }
}

/** The project is gone: the reader is taken off its page, which no longer exists, before the list drops it. */
async function ended(id: string): Promise<void> {
  if (page.url.pathname === `/project/${id}`) {
    await goto(route.spoke, { replace: true });
  }
  await readProjects();
}

export const stopWork = new StopWork();
