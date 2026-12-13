/**
 * The New Session form's state, one per opening: the picks over the defaults
 * it opens on, what the hub and the machines say of them, and the one list
 * of what holds Start, each hold read from the rule the hub refuses by.
 */

import { accountNameAmong, providerOf } from "@cawco/core/accounts";
import { cleanStartRefusal } from "@cawco/core/harness";
import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";
import { HARNESSES } from "@cawco/core/harness/kinds";
import { modeRefusal } from "@cawco/core/harness/mode-refusal";
import { modeOn, type PermissionMode } from "@cawco/core/harness/modes";
import { traitsOf } from "@cawco/core/harness/traits";
import { machinePath } from "@cawco/core/machine-path";
import { takesStarts } from "@cawco/core/machine-starts";
import { moveSize } from "@cawco/core/move";
import { isGitUrl, repoLeaf } from "@cawco/core/protocol";
import { commonWords } from "@cawco/core/words/common";
import { spawnWords } from "@cawco/core/words/spawn";
import {
  machineHue,
  machineIcon,
} from "#lib/components/ui/machine-row/index.js";
import type { ContinueSource, SessionDraft } from "../continue.svelte";
import { EFFORT_OPTIONS } from "../effort-levels";
import { harnessBlockOf } from "../harness-block.svelte";
import { harnessOffer, installedOn } from "../harness-offer.svelte";
import { connectionStore } from "../hub/socket.svelte";
import { ASK_SETTLE_MS, identity, KeyedRead } from "../keyed-read.svelte";
import { markColour, markHue } from "../mark";
import { fullSendCopy, permissionModesFor } from "../permission-modes";
import {
  checkoutOf,
  checkoutOn,
  folderOf,
  type ProjectRow,
  placedOn,
} from "../projects";
import { folderCommands } from "../slash-commands";
import { rememberedMachine, spawnPrefs } from "../spawnPrefs.svelte";
import { accountsStore, placementFor } from "../stores/accounts.svelte";
import { boardStore } from "../stores/board.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { ComposerDraft } from "../transcript/composer-draft.svelte";
import { Continuation } from "./ContinueSection.svelte";
import {
  folderRefusal,
  hostOf,
  machineOf,
  readFolder,
  tilde,
} from "./folder-read";
import { Move } from "./MoveStep.svelte";
import type { ModelEntry } from "./model-entries";
import { pickedModel } from "./modelUse.svelte";
import { LOCATION_SETTLE_MS, type SpawnPrefill } from "./new-session.svelte";
import type { MachineItem, ProjectItem } from "./ns-types";
import { effortNotExposed } from "./ToolChips.svelte";

const TRAILING = /\/+$/u;

export type Chip = "machines" | "project" | "location" | "lifetime" | "context";
/** Why Start is held, said on the reading line, beside Start, or where shown. */
export interface Hold {
  at: "line" | "notice" | "foot" | "shown";
  words: string;
}

export class NewSessionDraft {
  readonly prompt = new ComposerDraft();
  readonly prefill: SpawnPrefill | undefined;
  readonly continueFrom: ContinueSource | undefined;
  /** A fork its source had no mode for: it runs where its conversation is. */
  readonly fork: SpawnPrefill["fork"];
  readonly move: Move;
  readonly continuation: Continuation | undefined;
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
  harnessPick = $state<HarnessKind>(spawnPrefs.harness);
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
      harness: this.harnessPick,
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

  // Where it runs until a pick: as kept, as opened, the opener's project's
  // checkout, or the last start's machine; strings, so a publish keeps a pick.
  readonly #checkout = $derived.by(() => {
    const id = this.prefill?.projectId;
    const row = id && projectsStore.projects.find((one) => one.id === id);
    return row ? checkoutOf(row) : undefined;
  });
  readonly #homeId = $derived.by(
    () =>
      this.#opened.machineId ||
      (this.prefill?.projectId ? this.#checkout : machineOf(this.#last))
        ?.machineId ||
      ""
  );
  readonly #homeCwd = $derived.by(
    () =>
      this.#opened.cwd ||
      (this.#opened.machineId ? "" : this.#checkout?.path) ||
      ""
  );
  machineIds = $derived.by(
    () => this.#kept?.machineIds ?? (this.#homeId ? [this.#homeId] : [])
  );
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

  /** Why the folder is no folder a machine can start in (core `machinePath`). */
  readonly pathHold = $derived.by((): string => {
    if (!this.cwd.trim()) {
      return spawnWords.form.enterDirectory;
    }
    try {
      for (const id of this.machineIds) {
        machinePath(machineOf(id)?.home, this.cwd, hostOf(id));
      }
      return "";
    } catch (refused) {
      return refused instanceof Error ? refused.message : String(refused);
    }
  });
  /** What each online machine says of the folder; Start waits for the same read. */
  readonly #folders = new KeyedRead(
    () => {
      const path = this.cwd.trim();
      const ids = this.machineIds.filter(
        (id) => machineOf(id)?.status === "online"
      );
      return ids.length && path && !this.move.to && !this.pathHold
        ? { ids, path }
        : null;
    },
    ({ ids, path }) =>
      Promise.all(
        ids.map(async (id) => ({ id, read: await readFolder(id, path) }))
      ),
    LOCATION_SETTLE_MS
  );
  get folderReading(): boolean {
    return this.#folders.pending;
  }
  /** The folder's word on the reading line: why it holds Start, or that Start makes it. */
  readonly folderLine = $derived.by(() => {
    const reads = this.#folders.value ?? [];
    const path = this.cwd.trim();
    const refused =
      reads
        .map(({ id, read }) => folderRefusal(id, path, read))
        .find(Boolean) || this.#folders.error;
    const missing = reads.filter(({ read }) => read.kind === "missing");
    if (refused || !missing.length) {
      return { words: refused ?? "", held: Boolean(refused) };
    }
    const hosts = missing.map(({ id }) => hostOf(id)).join(", ");
    return { words: spawnWords.form.folderMissing(hosts), held: false };
  });
  /** The `/` menu: what a session here opens with, once the folder is there. */
  readonly #commands = new KeyedRead(() => {
    const [machineId] = this.machineIds;
    const read = this.#folders.value?.find(({ id }) => id === machineId)?.read;
    const { harness, model } = this;
    const account = traitsOf(harness).accountDir ? this.#placed : null;
    return machineId && read?.kind === "listed"
      ? { machineId, harness, cwd: this.cwd.trim(), account, model }
      : null;
  }, folderCommands);
  get commands() {
    return this.#commands.value ?? [];
  }

  /** What the harness switch offers on the first machine. */
  readonly offer = $derived(harnessOffer(this.machine));
  /** The pick, or the first harness the machine offers where it lacks it. */
  readonly harness = $derived.by(() => {
    const { offered } = this.offer;
    const fits =
      this.fork || !offered.length || offered.includes(this.harnessPick);
    return fits ? this.harnessPick : offered[0];
  });
  /** What both ModelSections say of where it runs. */
  readonly runsOn = $derived.by(() => {
    const { machine, fork } = this;
    let installed = machine ? installedOn(machine) : [...HARNESSES];
    if (fork) {
      installed = [fork.harness];
    }
    const refusal = machine && {
      blockOf: (kind: HarnessKind) => harnessBlockOf(machine, kind),
      machineId: machine.machineId,
      online: machine.status === "online",
    };
    const { machineIds, machineName } = this;
    return {
      installed,
      unsigned: this.offer.unsigned,
      machineIds,
      machineName,
      refusal,
    };
  });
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
  /** A harness that reports no permission modes (pi): none picked, none sent. */
  readonly #modeless = $derived(this.#report?.permissionModes.length === 0);
  /** The mode carried in, else the last: the hub's for the harness there, else this browser's. */
  readonly #carried = $derived(
    this.modePick ??
      this.machine?.chosenModes?.[this.harness] ??
      spawnPrefs.permissionMode
  );
  /** The mode it starts in: Bypass for an Auto the harness lacks (core `modeOn`). */
  readonly mode = $derived(
    this.#modeless || !this.#carried
      ? null
      : modeOn(
          this.#carried,
          this.#report?.permissionModes ??
            traitsOf(this.harness).permissionModes
        )
  );
  readonly autoElsewhere = $derived(
    !this.#modeless && this.#carried === "auto" && this.mode !== "auto"
  );
  readonly #refused = (mode: string) =>
    this.machine &&
    modeRefusal(
      this.machineName,
      this.harness,
      mode,
      this.#report?.permissionModes
    );
  readonly modes = $derived(
    this.#modeless
      ? []
      : permissionModesFor(this.harness).map(({ value }) => {
          const reason = this.#refused(value);
          return { value, disabled: reason !== undefined, reason };
        })
  );
  readonly fullSend = $derived(
    this.modes.some((one) => one.value === "fullSend" && !one.disabled) &&
      this.mode === "fullSend"
      ? fullSendCopy(this.harness)?.warning
      : undefined
  );
  pickMode(mode: PermissionMode): void {
    this.modePick = mode;
    this.pickedHere = true;
  }
  /** The model's row, and the efforts it reaches. */
  readonly selected = $derived(pickedModel(this.harness, this.model));
  readonly efforts = $derived(
    EFFORT_OPTIONS.map(({ value }) => value).filter(
      (level) => this.#report?.effort && this.selected?.effort.includes(level)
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
  /** Where Auto would start it, asked again as the hub's accounts move. */
  readonly placement = new KeyedRead(
    () => {
      const view = accountsStore.accounts;
      const [machineId] = this.machineIds;
      return machineId && view
        ? {
            view: identity(view),
            harness: this.harness,
            machineId,
            account: this.#prefilled,
            model: this.model || undefined,
            cwd: this.workdir || undefined,
            projectId: this.projectId,
          }
        : null;
    },
    ({ view: _view, ...query }) => placementFor(query),
    ASK_SETTLE_MS
  );
  /** Auto's account and why; the last kept until the next lands. */
  get preview() {
    const read = this.placement;
    return this.machineIds[0] && !read.error
      ? (read.value ?? read.last)
      : undefined;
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
  /** The account a start names: one picked that the chip offers, or the offer's. */
  get account(): string | undefined {
    const picked = this.accountPick;
    const offered = picked && this.accounts.some((one) => one.id === picked);
    return offered ? picked : this.#prefilled;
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

  /** Everything that holds Start before anything is sent, in the order said. */
  readonly holds = $derived.by((): Hold[] => {
    const offline = this.machineIds
      .map(machineOf)
      .find((row) => row && !takesStarts(presence(row), Date.now()));
    const { move, repo, prompt, folderLine } = this;
    const all: [Hold["at"], unknown][] = [
      [
        "line",
        connectionStore.hub !== "connected" && spawnWords.form.hubUnreachable,
      ],
      ["foot", prompt.uploading && spawnWords.held.uploading],
      ["foot", prompt.unready && spawnWords.form.notUploaded],
      ["foot", !this.machineIds.length && spawnWords.held.machine],
      ["line", offline && spawnWords.form.machineOffline(offline.hostname)],
      ["foot", repo !== undefined && !isGitUrl(repo) && spawnWords.held.repo],
      ["foot", !move.to && this.pathHold],
      ["line", folderLine.held && folderLine.words],
      move.hold,
      ["foot", !(this.#modeless || this.mode) && spawnWords.held.mode],
      ["notice", this.placement.error],
      ["notice", this.mode && this.#refused(this.mode)],
      ["foot", this.picks.clean && cleanStartRefusal(this.harness)],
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
      scratch: this.spinOff ? { worktree: false, baseCwd: workdir } : undefined,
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

/** A machine's link as a start meets it (core `takesStarts`). */
const presence = (row: {
  status: string;
  reconnectingUntil?: number | null;
}) => ({
  linked: row.status === "online",
  awayUntil: row.reconnectingUntil ?? null,
});
