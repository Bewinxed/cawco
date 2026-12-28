/**
 * The New Session form's state, one per opening: the picks over the defaults
 * it opens on, what the hub and the machines say of them, and the one list
 * of what holds Start, each hold read from the rule the hub refuses by.
 */

import { accountNameAmong, providerOf } from "@cawco/core/accounts";
import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";
import { modeUnchosen, type PermissionMode } from "@cawco/core/harness/modes";
import { traitsOf } from "@cawco/core/harness/traits";
import { moveSize } from "@cawco/core/move";
import { repoLeaf } from "@cawco/core/protocol";
import type {
  StartAsk,
  StartCheck,
  StartRefusal,
} from "@cawco/core/start-check";
import { commonWords } from "@cawco/core/words/common";
import { spawnWords } from "@cawco/core/words/spawn";
import {
  machineHue,
  machineIcon,
} from "#lib/components/ui/machine-row/index.js";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { EFFORT_OPTIONS } from "../effort-levels";
import { fleetCommands, refreshFleetCommands } from "../fleet-commands.svelte";
import { harnessBlockOf } from "../harness-block.svelte";
import {
  harnessesAt,
  harnessOff,
  harnessOffer,
  runsKeyless,
} from "../harness-offer.svelte";
import { connectionStore } from "../hub/socket.svelte";

import { ASK_SETTLE_MS, identity, KeyedRead } from "../keyed-read.svelte";
import { awayWords } from "../machine-wait.svelte";
import { markColour, markHue } from "../mark";
import { models } from "../models.svelte";
import { fullSendCopy, permissionModesFor } from "../permission-modes";
import {
  checkoutOf,
  checkoutOn,
  folderOf,
  type ProjectRow,
  placedOn,
} from "../projects";
import { folderCommands, withFleetCommands } from "../slash-commands";
import { rememberedMachine, spawnPrefs } from "../spawnPrefs.svelte";
import { accountsStore } from "../stores/accounts.svelte";
import { boardStore } from "../stores/board.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { ComposerDraft } from "../transcript/composer-draft.svelte";
import { Continuation } from "./ContinueSection.svelte";
import { Move } from "./MoveStep.svelte";
import { hostOf, machineOf, tilde } from "./machine-rows";
import type { ModelEntry } from "./model-entries";
import { pickedModel } from "./modelUse.svelte";
import type {
  ContinueSource,
  MachineItem,
  ProjectItem,
  SessionDraft,
  SpawnPrefill,
} from "./ns-types";
import { effortNotExposed } from "./ToolChips.svelte";

/**
 * Why this page can't start a session over its link to the hub, said as it
 * is: a page older than the hub's build reads nothing until it reloads, a
 * socket within its reconnect grace is reconnecting, and only past that is
 * the hub unreachable. False while the link is up.
 */
const hubHold = (): string | false => {
  if (connectionStore.olderWire) {
    return spawnWords.form.pageOlder;
  }
  switch (connectionStore.hub) {
    case "connected":
      return false;
    case "connecting":
      return spawnWords.form.hubReconnecting;
    case "unreachable":
      return spawnWords.form.hubUnreachable;
    default:
      return connectionStore.hub satisfies never;
  }
};

/**
 * With no machine picked, why Start waits: a pick to make, or, with none
 * online to pick, that.
 */
const machineHold = (): Omit<Hold, "at"> & { at: "foot" | "line" } => {
  const { boardRead, machines } = boardStore;
  const [first] = machines;
  if (!boardRead || machines.some((row) => row.status === "online")) {
    return { at: "foot", words: spawnWords.held.machine };
  }
  const { noneCheckedIn, noneOnline, onlyOffline } = spawnWords.machines;
  if (!first) {
    return { at: "line", words: noneCheckedIn };
  }
  return {
    at: "line",
    words: machines.length === 1 ? onlyOffline(first.hostname) : noneOnline,
  };
};

const TRAILING = /\/+$/u;
/** Where the form says what the check refuses: beside Start, on the reading line, or in a notice. */
const SAID: Record<StartRefusal["about"] | "unchosen" | "refused", Hold["at"]> =
  {
    where: "foot",
    clean: "foot",
    unchosen: "foot",
    folder: "line",
    machine: "line",
    refused: "notice",
    start: "notice",
    mode: "notice",
  };

/**
 * What of a start each refusal is about. The hub's last answer stands while
 * the next is read, but a refusal only while what it is about is as it was
 * when it was given: "Choose a folder" says nothing of the folder chosen
 * since, nor one harness's refusal of another.
 */
const SUBJECT: Record<StartRefusal["about"], (ask: StartAsk) => unknown[]> = {
  where: ({ machineIds, move, start }) => [
    machineIds,
    move,
    start.cwd,
    start.bootstrap,
  ],
  folder: (ask) => SUBJECT.where(ask),
  machine: ({ machineIds }) => machineIds,
  mode: ({ machineIds, start }) => [
    machineIds,
    start.harness,
    start.permissionMode,
  ],
  clean: ({ start }) => [start.harness, start.clean],
  start: ({ machineIds, start }) => [
    machineIds,
    start.harness,
    start.model,
    start.account,
    start.projectId,
  ],
};
const alike = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** What a start names, as the hub's press and its check read it. */
export const startOf = (picks: SessionDraft) => ({
  harness: picks.harness,
  cwd: picks.cwd || undefined,
  model:
    picks.usedModel === "default" ? undefined : picks.usedModel || undefined,
  permissionMode: picks.permissionMode ?? undefined,
  effort: picks.effort ?? undefined,
  account: picks.account,
  scratch: picks.scratch,
  clean: picks.clean,
  bootstrap:
    picks.repo === undefined
      ? undefined
      : { repo: picks.repo, baseDir: picks.baseCwd },
  projectId: picks.projectId,
});

export type Chip = "machines" | "project" | "location" | "lifetime" | "context";
/** Why Start is held, said on the reading line, in a notice over Start, under the model list, beside Start, or where shown. */
export interface Hold {
  at: "line" | "notice" | "model" | "foot" | "shown";
  words: string;
}

/** Where a continued session runs, as a plain New Session opens there. */
export const placeOfSource = ({
  machineId,
  cwd,
}: ContinueSource): SpawnPrefill => ({ machineId, cwd });

export class NewSessionDraft {
  readonly prompt = new ComposerDraft();
  prefill = $state.raw<SpawnPrefill>();
  /** The session it continues, until its chip is deleted ({@link leaveSource}). */
  continueFrom = $state.raw<ContinueSource>();
  /** A fork its source had no mode for: it runs where its conversation is. */
  readonly fork: SpawnPrefill["fork"];
  readonly move: Move;
  continuation = $state.raw<Continuation>();
  readonly #kept: SessionDraft | undefined;
  readonly #opened: { machineId: string; cwd: string };
  readonly #first: Pick<SessionDraft, "harness" | "model" | "effort"> & {
    account: string | null;
  };
  readonly #last = rememberedMachine();

  projectId = $state<string>();
  repo = $state<string>();
  unlocked = $state(false);
  /** The folder a move takes: the one opened on, or the project's picked. */
  named = $state<{ machineId: string; path: string } | null>(null);
  spinOff = $state(false);
  clean = $state(false);
  /** The harness chosen: pressed here, carried in, or the one last started on; none before a first start. */
  harnessPick = $state<HarnessKind | null>(spawnPrefs.lastHarness);
  modePick = $state<PermissionMode | null>(null);
  pickedHere = $state(false);
  pressed = $state(false);
  popover = $state<Chip | null>(null);

  constructor(
    {
      prefill,
      continueFrom,
    }: { prefill?: SpawnPrefill; continueFrom?: ContinueSource },
    kept?: SessionDraft,
    step = false
  ) {
    const machineId = continueFrom?.machineId || prefill?.machineId || "";
    const cwd = continueFrom?.cwd || prefill?.cwd || "";
    const target = continueFrom?.target;
    this.prefill = prefill;
    this.continueFrom = continueFrom;
    this.fork = continueFrom ? undefined : prefill?.fork;
    this.#kept = kept;
    this.#opened = { machineId, cwd };
    this.named = machineId && cwd ? { machineId, path: cwd } : null;
    this.projectId = kept ? kept.projectId : prefill?.projectId;
    this.repo = kept?.repo;
    this.unlocked = kept
      ? kept.baseCwd !== cwd || kept.machineIds[0] !== machineId
      : false;
    this.spinOff = kept
      ? kept.scratch !== undefined
      : Boolean(prefill?.spinOff);
    this.clean = kept?.clean === true;
    this.modePick = kept?.permissionMode ?? null;
    this.harnessPick =
      kept?.harness ??
      target?.harness ??
      this.fork?.harness ??
      this.harnessPick;
    this.#first = {
      harness: this.harnessPick ?? spawnPrefs.harness,
      model: kept?.usedModel ?? target?.model ?? "",
      effort: kept?.effort ?? null,
      account: kept?.account ?? null,
    };
    this.move = new Move(this, kept?.moveFrom, step);
    this.continuation =
      continueFrom && new Continuation(() => this.selected, continueFrom, kept);
    if (!kept && prefill?.prompt) {
      this.prompt.restore(prefill.prompt.text, prefill.prompt.extras);
    }
  }

  /**
   * The source chip deleted: a plain New Session from here, in the machine,
   * folder and project the continued session was in, the words and picks as
   * they stand. A project with no place on that machine is left out: Start
   * would move it there.
   */
  leaveSource(): void {
    const source = this.continueFrom;
    if (!source) {
      return;
    }
    const project = this.sourceProject;
    this.projectId =
      project && placedOn(project, source.machineId) ? project.id : undefined;
    this.prefill = placeOfSource(source);
    this.continueFrom = undefined;
    this.continuation = undefined;
  }

  // Where it runs until a pick: as kept, as opened, the opener's project's
  // checkout, the last start's machine, or the only one that can take it.
  readonly #checkout = $derived.by(() => {
    const id = this.prefill?.projectId;
    const row = id && projectsStore.projects.find((one) => one.id === id);
    return row ? checkoutOf(row) : undefined;
  });
  /** The only machine that could take it, once there was one: another coming online never takes the choice back. */
  #only: string | undefined;
  readonly #onlyId = $derived.by(() => {
    if (!this.#only && boardStore.boardRead) {
      const online = boardStore.machines.filter(
        (row) => row.status === "online"
      );
      this.#only = online.length === 1 ? online[0].machineId : undefined;
    }
    return this.#only ?? "";
  });
  readonly #homeId = $derived.by(
    () =>
      this.#opened.machineId ||
      (this.prefill?.projectId ? this.#checkout : machineOf(this.#last))
        ?.machineId ||
      this.#onlyId
  );
  readonly #homeCwd = $derived.by(
    () =>
      this.#opened.cwd ||
      (this.#opened.machineId ? "" : this.#checkout?.path) ||
      ""
  );
  /** The machines picked; none until a pick, and a machine coming or going leaves it as it is. */
  #machinePicks = $state.raw<string[]>();
  readonly #homeIds = $derived.by(() => {
    if (this.#kept) {
      const { machineIds } = this.#kept;
      return machineIds.length || !this.#onlyId ? machineIds : [this.#onlyId];
    }
    return this.#homeId ? [this.#homeId] : [];
  });
  get machineIds(): string[] {
    return this.#machinePicks ?? this.#homeIds;
  }
  set machineIds(ids: string[]) {
    this.#machinePicks = ids;
  }
  cwd = $derived.by(() => this.#kept?.baseCwd ?? this.#homeCwd);

  readonly machine = $derived(machineOf(this.machineIds[0]));
  readonly machineName = $derived(
    this.machine?.hostname ?? this.machineIds[0] ?? ""
  );
  readonly project = $derived(
    projectsStore.projects.find((row) => row.id === this.projectId)
  );
  /** The continued session's project: the new one starts in it. */
  readonly sourceProject = $derived.by(() => {
    const row = boardStore.instanceIndex.byId.get(
      this.continueFrom?.instanceId ?? ""
    );
    return row?.projectId ? projectsStore.project(row.projectId) : null;
  });
  /** The folder the session works in: the one named, or the clone in it. */
  readonly workdir = $derived(
    this.repo === undefined
      ? this.cwd.trim()
      : `${this.cwd.trim().replace(TRAILING, "")}/${repoLeaf(this.repo)}`
  );
  readonly locked = $derived.by(
    () =>
      !this.unlocked &&
      this.repo === undefined &&
      Boolean(this.#opened.machineId || this.#opened.cwd || this.projectId)
  );

  toggleMachine(id: string): void {
    const { machineIds, project } = this;
    const ids = machineIds.includes(id)
      ? machineIds.filter((one) => one !== id)
      : [...machineIds, id];
    this.machineIds = ids;
    this.unlocked = true;
    // One machine without the project moves it there; several with none of
    // it start in no project.
    if (
      project &&
      ids.length !== 1 &&
      !ids.some((one) => placedOn(project, one))
    ) {
      this.projectId = undefined;
    }
  }
  addMachine(id: string): void {
    if (!this.machineIds.includes(id)) {
      this.machineIds = [...this.machineIds, id];
    }
  }
  pickProject(row: { id: string; machineId: string; path: string }): void {
    if (!this.machineIds.includes(row.machineId)) {
      this.machineIds = [row.machineId, ...this.machineIds];
    }
    this.projectId = row.id;
    this.cwd = row.path;
    this.named = { machineId: row.machineId, path: row.path };
    this.move.fromPick = undefined;
    this.repo = undefined;
    this.unlocked = false;
    this.popover = null;
  }
  clearProject(): void {
    this.projectId = undefined;
    this.cwd = "";
    this.named = null;
    this.move.fromPick = undefined;
    this.unlocked = true;
    this.popover = null;
  }
  /** A folder typed or browsed to: while the project moves, where it goes. */
  setFolder(path: string): void {
    if (this.move.to) {
      this.move.at = path.trim() || undefined;
    } else {
      this.cwd = path;
      this.unlocked = true;
      this.projectId = undefined;
    }
  }
  unlock(): void {
    if (this.move.to) {
      this.move.unlocked = true;
    } else {
      this.unlocked = true;
    }
  }
  setSource(source: "dir" | "repo"): void {
    this.repo = source === "repo" ? (this.repo ?? "") : undefined;
    if (source === "repo") {
      this.projectId = undefined;
      this.unlocked = true;
      this.cwd ||= "~";
    }
  }

  /** Every machine as its chip and the `@` menu draw it, with the project's place there. */
  readonly machineItems = $derived(
    boardStore.machines.map((row, i): MachineItem => {
      const online = row.status === "online";
      const running = boardStore.liveOn(row.machineId).length;
      const place = this.project && checkoutOn(this.project, row.machineId);
      const { bytes } = this.move;
      const clone = bytes === undefined ? "" : ` ${moveSize(bytes)}`;
      const { machines } = spawnWords;
      let load: string = machines.offline;
      if (online) {
        load = running ? machines.running(running) : machines.idle;
      }
      return {
        id: row.machineId,
        name: row.hostname,
        os: row.os,
        icon: machineIcon(row.os),
        online,
        load,
        hue: machineHue(i, online),
        place: place
          ? tilde(place.path)
          : this.project && machines.willClone + clone,
      };
    })
  );
  /** Each project where it is on a chosen machine (on every one, with none), in its folder's hue. */
  readonly projectItems = $derived.by((): ProjectItem[] => {
    const ids = this.machineIds;
    const every = boardStore.machines.map((row) => row.machineId);
    const hue = (row: ProjectRow) => markColour(markHue(folderOf(row)));
    const item = (row: ProjectRow, machineId: string, path: string) => {
      const machine = ids.length ? undefined : hostOf(machineId);
      return {
        id: row.id,
        name: row.name,
        machineId,
        path,
        machine,
        hue: hue(row),
      };
    };
    const listed = projectsStore.projects.flatMap((row) => {
      const places = (ids.length ? ids : every)
        .map((id) => checkoutOn(row, id))
        .filter((place) => place !== undefined);
      const shown = ids.length ? places.slice(0, 1) : places;
      return shown.map((at) => item(row, at.machineId, at.path));
    });
    // The project moving stays listed where it goes.
    const { project, move } = this;
    return project && move.to && !checkoutOn(project, move.to)
      ? [...listed, item(project, move.to, move.destination)]
      : listed;
  });

  /** The start as it is picked now, and the move it would make first: what the hub is asked about. */
  readonly #asked = $derived.by(() => {
    const { machineIds, move, projectId } = this;
    const moves = move.to &&
      projectId && { project: projectId, from: move.from?.id, path: move.at };
    return {
      machineIds: [...machineIds],
      start: startOf(this.picks),
      move: moves || undefined,
    };
  });

  /**
   * The hub's check of this start: its press's own checks run alone on
   * each machine (hub server.ts `checkStarts`), and a move's estimate.
   */
  readonly check = new KeyedRead(
    () => {
      const ask = this.#asked;
      const { machineIds } = this;
      // Asked again as the hub comes back, a machine comes, drops or is given
      // up on (its start is kept only while it reconnects), its report of the
      // harness moves (installed, signed in, its models listed: the check
      // judges by it, and it comes a moment after the act it reports), and
      // the hub's accounts move (Auto never names an account since run out).
      const links = machineIds.map((id) => {
        const machine = machineOf(id);
        return [
          machine?.status,
          machine?.reconnectingUntil ?? null,
          machine?.harnesses?.find((one) => one.harness === ask.start.harness),
        ];
      });
      const view = accountsStore.accounts;
      const hubLinked = connectionStore.hub === "connected";
      return machineIds.length
        ? { ask, links, hubLinked, view: view ? identity(view) : 0 }
        : null;
    },
    async ({ ask }, signal) => ({
      ask,
      ...(await hubData(hub.api.starts.check.post(ask, { fetch: { signal } }))),
    }),
    ASK_SETTLE_MS
  );
  /** The check's answer; the last stands while the next is read. */
  get checked(): (StartCheck & { ask: StartAsk }) | undefined {
    return this.check.value ?? this.check.last;
  }
  get #here() {
    return this.checked?.machines[0];
  }
  /** The first thing the press would refuse, on any machine. */
  get refusal(): StartRefusal | undefined {
    return this.#refused?.refusal;
  }
  get #refused() {
    const { checked } = this;
    return checked?.machines.find(
      ({ refusal }) => refusal && this.#stillOf(refusal.about, checked.ask)
    );
  }
  /** Whether what `about` names is, in the start as it is now, as it was in `ask`. */
  #stillOf(about: StartRefusal["about"], ask: StartAsk): boolean {
    const subject = SUBJECT[about];
    return alike(subject(ask), subject(this.#asked));
  }
  /** The hub's answer in hand is of this very start, whether or not it is being asked again. */
  get answered(): boolean {
    return this.checked !== undefined && alike(this.checked.ask, this.#asked);
  }
  /** The machine {@link refusal} is of, by its name. */
  get refusedOn(): string {
    return hostOf(this.#refused?.machineId ?? "");
  }
  /** The hub's refusal is of the model or its account, and the list offers others. */
  get #refusedModel(): boolean {
    return (
      this.refusal?.fix === "accounts" &&
      models.forHarness(this.harness, this.machineIds).length > 0
    );
  }
  /** That Start makes the folder, on the machines without it. */
  get folderNote(): string {
    const { checked } = this;
    if (!(checked && this.#stillOf("where", checked.ask))) {
      return "";
    }
    const hosts = checked.machines
      .filter((one) => one.makesFolder)
      .map((one) => hostOf(one.machineId));
    return hosts.length ? spawnWords.form.folderMissing(hosts.join(", ")) : "";
  }
  /**
   * What the harness itself lists before a folder is chosen: in the machine's
   * home, its commands and the person's own skills there.
   */
  readonly #homeCommands = new KeyedRead(() => {
    const { machine, harness } = this;
    return machine?.home
      ? { machineId: machine.machineId, harness, cwd: machine.home, model: "" }
      : null;
  }, folderCommands);
  /** The `/` menu in the folder chosen, once it is there: its own skills too. */
  readonly #folderCommands = new KeyedRead(() => {
    const [machineId] = this.machineIds;
    const here = this.#here;
    const away = ["where", "folder", "machine"].includes(
      here?.refusal?.about ?? ""
    );
    const { harness, model } = this;
    const cwd = this.cwd.trim();
    // The last check stands while the next is read: one of another harness
    // placed the start on that harness's account, never one to read this on.
    const placed = this.checked?.ask.start.harness === harness;
    const account = traitsOf(harness).accountDir ? this.#placed : null;
    return machineId &&
      cwd &&
      here &&
      placed &&
      !(away || here.makesFolder || this.move.to)
      ? { machineId, harness, cwd, account, model }
      : null;
  }, folderCommands);
  /**
   * The `/` menu: every skill and plugin CawCo has, wherever the session is to
   * run, and what the harness has besides, in the folder, else the machine's
   * home.
   */
  readonly commands = $derived.by(() =>
    withFleetCommands(
      this.#folderCommands.value ?? this.#homeCommands.value ?? [],
      fleetCommands(this.projectId)
    )
  );
  /** Why the `/` menu may lack a name of the machine's own; none once it is read whole. */
  commandsUnread(): string | undefined {
    const home = this.#homeCommands;
    const folder = this.#folderCommands;
    if (!this.machine || folder.value) {
      return;
    }
    const waits = folder.away ?? home.away;
    if (waits) {
      return awayWords(waits, Date.now());
    }
    // A folder is read once the check says it is there.
    const checking = this.cwd.trim() !== "" && this.check.pending;
    if (checking || folder.pending || home.pending) {
      return spawnWords.form.reading;
    }
    // A folder the start is refused in may not be there to read.
    return (this.refusal ? undefined : folder.error) ?? home.error;
  }
  /** A `/` menu that failed to read is read again as it is opened. */
  rereadCommands(): void {
    refreshFleetCommands(this.projectId);
    for (const read of [this.#homeCommands, this.#folderCommands]) {
      if (read.error) {
        read.again();
      }
    }
  }

  /**
   * The harness Start starts, and the one the form shows chosen. A choice
   * stands wherever it is taken: on a machine it can't start on, the form
   * says why and holds Start ({@link harnessHold}), and never starts another
   * in its place. With none made yet, the first the machine offers.
   */
  readonly harness = $derived.by(() => {
    if (this.harnessPick) {
      return this.harnessPick;
    }
    const { offered } = harnessOffer(this.machine);
    const { harness: first } = spawnPrefs;
    return offered.includes(first) ? first : (offered[0] ?? first);
  });
  /** What the ModelSection says of where it runs. */
  readonly runsOn = $derived.by(() => {
    const { machine, fork, machineIds } = this;
    const at = harnessesAt(machine, this.machineName);
    return {
      ...at,
      ...(fork
        ? {
            installed: [fork.harness],
            unsigned: at.unsigned.filter((kind) => kind === fork.harness),
          }
        : {}),
      machineIds,
      refusal: machine && {
        blockOf: (kind: HarnessKind) => harnessBlockOf(machine, kind),
        machineId: machine.machineId,
        online: machine.status === "online",
      },
    };
  });
  /** Why the harness chosen can't start on the machine the model list is of, which says it in the list's place with the way on (ModelSection); a fork's is its source's, whose list says nothing of it. Signed out holds no model that runs without a sign-in. */
  readonly harnessHold = $derived.by(() => {
    const off = this.fork ? null : harnessOff(this.harness, this.runsOn);
    return off?.kind === "signed-out" && runsKeyless(this.harness, this.model)
      ? null
      : off;
  });
  /** The hub's refusal is of that same harness there: the list says it. */
  get refusedInList(): boolean {
    return (
      this.harnessHold !== null &&
      this.refusal?.about === "start" &&
      this.#refused?.machineId === this.machine?.machineId
    );
  }
  // A model, effort or account picked holds for the harness (or model) it
  // was picked on; another opens on its defaults.
  model = $derived.by(() =>
    this.harness === this.#first.harness ? this.#first.model : ""
  );
  effort = $derived.by(() =>
    this.model === this.#first.model ? this.#first.effort : null
  );
  accountPick = $derived.by(() =>
    this.harness === this.#first.harness ? this.#first.account : null
  );
  readonly #report = $derived(
    this.machine?.harnesses?.find((row) => row.harness === this.harness)
      ?.capabilities
  );
  /**
   * With nothing carried in or remembered, the harness's own default mode
   * (Ask first), shown on the chip and sent, so a first start is never held
   * on a mode nobody was asked about.
   */
  readonly #harnessDefault = $derived(
    modeUnchosen(traitsOf(this.harness).permissionModes)
  );
  /**
   * The mode it is asked in: the one carried in, else the person's last
   * (the hub's for the harness there, else this browser's); none on a
   * harness that reports none (pi), as every start sends it.
   */
  readonly mode = $derived(
    this.#report?.permissionModes.length === 0
      ? null
      : (this.modePick ??
          this.machine?.chosenModes?.[this.harness] ??
          spawnPrefs.permissionMode ??
          this.#harnessDefault)
  );
  /** The mode the hub would start it in: Bypass for an Auto the harness lacks. */
  readonly settledMode = $derived(this.#here?.mode ?? this.mode);
  readonly autoElsewhere = $derived(
    this.mode === "auto" && this.settledMode !== "auto"
  );
  /**
   * The picker's modes, each the machine refuses disabled with why: none
   * only on a harness that reports none (pi). With none chosen yet the
   * picker still offers them, its chip saying the harness's default.
   */
  readonly modes = $derived(
    this.#report?.permissionModes.length === 0
      ? []
      : permissionModesFor(this.harness).map(({ value }) => {
          const reason = this.#here?.modeRefusals[value];
          return { value, disabled: reason !== undefined, reason };
        })
  );
  readonly fullSend = $derived(
    this.settledMode === "fullSend" && !this.#here?.modeRefusals.fullSend
      ? fullSendCopy(this.harness)?.warning
      : undefined
  );
  pickMode(mode: PermissionMode): void {
    this.modePick = mode;
    this.pickedHere = true;
  }
  /**
   * The model's row, and the efforts it reaches: its own scale, unless the
   * harness on the machine picked says it takes none. Before a machine is
   * picked the model's scale stands, so the chip never drops out and back.
   */
  readonly selected = $derived(pickedModel(this.harness, this.model));
  readonly efforts = $derived(
    EFFORT_OPTIONS.map(({ value }) => value).filter(
      (level) =>
        this.#report?.effort !== false && this.selected?.effort.includes(level)
    )
  );
  readonly effortOff = $derived(
    this.#report?.effort === false ? effortNotExposed(this.harness) : null
  );
  get effortSent(): EffortLevel | null {
    return this.effort && this.efforts.includes(this.effort)
      ? this.effort
      : null;
  }

  /** The account a continuation's offer prefilled, while its run stands. */
  readonly #prefilled = $derived.by(() => {
    const target = this.continueFrom?.target;
    const stands =
      target?.harness === this.harness && target.model === this.model;
    return stands ? target.account : undefined;
  });
  /** Auto's account and why, as the check places it on the first machine. */
  get preview() {
    return this.#here?.placement;
  }
  /** The provider's accounts signed in on the machine, when it has two or more. */
  readonly accounts = $derived.by(() => {
    const view = accountsStore.accounts;
    const { preview } = this;
    if (!(view && preview) || this.continueFrom || this.fork) {
      return [];
    }
    const provider =
      view.accounts.find((one) => one.id === preview.accountId)?.provider ??
      providerOf(this.harness, preview.model);
    const here = (id: string) =>
      view.signins.some(
        (one) =>
          one.accountId === id &&
          one.machineId === this.machineIds[0] &&
          one.state === "signed-in"
      );
    const own = view.accounts.filter(
      (one) => one.provider === provider && here(one.id)
    );
    return own.length < 2 ? [] : own.sort((a, b) => a.order - b.order);
  });
  /** The account a start names: the one picked, or the offer's. */
  get account(): string | undefined {
    return this.accountPick ?? this.#prefilled;
  }
  readonly #placed = $derived(
    this.accountPick ?? this.preview?.accountId ?? null
  );
  /** Why a model can't go on the account placed, whose catalog lacks it. */
  offAccount = (entry: ModelEntry): string | undefined => {
    const view = accountsStore.accounts;
    const placed = view?.accounts.find((one) => one.id === this.#placed);
    const kept = view?.catalogs.find((one) => one.accountId === placed?.id);
    const lists = kept?.models.some(
      (row) => row.value === entry.id || row.resolvedModel === entry.id
    );
    return placed &&
      kept &&
      !lists &&
      traitsOf(this.harness).modelCatalog === "account"
      ? spawnWords.model.notOnAccount(
          accountNameAmong(placed, view?.accounts ?? [])
        )
      : undefined;
  };

  /** Everything that holds Start, in the order said: what this page knows, then the hub's check. */
  readonly holds = $derived.by((): Hold[] => {
    const { move, prompt, refusal } = this;
    const unpicked = this.machineIds.length ? undefined : machineHold();
    const all: [Hold["at"], unknown][] = [
      ["line", hubHold()],
      ["foot", prompt.uploading && spawnWords.held.uploading],
      ["foot", prompt.unready && spawnWords.form.notUploaded],
      [unpicked?.at ?? "foot", unpicked?.words],
      ["shown", this.harnessHold?.words],
      ["line", this.check.error],
      [
        this.#refusedModel
          ? "model"
          : SAID[refusal?.mode ?? refusal?.about ?? "start"],
        refusal?.words,
      ],
      move.hold,
      ["shown", this.continuation?.held],
    ];
    return all.flatMap(([at, words]) =>
      typeof words === "string" && words ? [{ at, words }] : []
    );
  });
  readonly startLabel = $derived.by(
    () =>
      (this.continueFrom && spawnWords.form.continue) ||
      (this.fork && spawnWords.form.fork) ||
      (this.move.moving &&
        (this.move.step ? spawnWords.moveIt : spawnWords.moveAndStart)) ||
      (this.machineIds.length > 1
        ? spawnWords.form.startMany(this.machineIds.length)
        : spawnWords.startSession)
  );
  /** The form's name, or step 2's question. */
  readonly title = $derived.by(
    () =>
      (this.move.step && this.move.estimate?.ask?.title) ||
      (this.continueFrom && spawnWords.continueSession) ||
      (this.fork && spawnWords.forkSession) ||
      commonWords.newSession
  );

  /** The picks without the prompt: what a start goes with, and what is kept. */
  get picks(): SessionDraft {
    const { continuation, workdir } = this;
    return {
      machineIds: [...this.machineIds],
      baseCwd: this.cwd.trim(),
      cwd: workdir,
      prompt: "",
      extras: {},
      harness: this.harness,
      permissionMode: this.mode,
      model: this.model,
      usedModel: this.model,
      effort: this.effortSent,
      scratch: this.spinOff ? {} : undefined,
      // A fork or a continuation carries its conversation: never clean.
      clean: this.clean && !this.fork && !continuation ? true : undefined,
      repo: this.repo?.trim(),
      projectId: this.projectId,
      account: this.account,
      moveFrom: this.move.fromPick,
      summarizer: {
        ...(continuation?.summarizer ?? { harness: this.harness, model: "" }),
      },
      asks: continuation?.carry === "asks",
    };
  }
}
