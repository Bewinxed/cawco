/**
 * The New Session form's state: what it was opened with, the person's
 * picks over the defaults it opens on, what the hub and the machines say of
 * them, and what holds Start. One per opening (the frame keys the form by
 * `spawning.opening`), read by the form's parts through context.
 *
 * A default is what the form opens on until the person picks: the machine
 * and folder the opener named, else the project's checkout once the board
 * lists it, else the machine the last start went to. A pick stands over its
 * default; a value a pick no longer fits (a harness the machine doesn't run,
 * an effort the model can't reach) falls back where it is read, never
 * written over.
 *
 * Start is held by one list, `holds`, each said where the person can act on
 * it. The rules the hub refuses a start by are core's (a mode a machine
 * doesn't take, an offline machine, a gone checkout, a path that is no
 * folder, a clean start a harness can't make, a git URL, a continuation that
 * won't fit), read here by the same functions; a refusal only the hub can
 * judge comes back on the start's own line in the hub's words.
 */

import {
  type AccountProvider,
  accountNameAmong,
  CLAUDE_PROVIDER,
  type PlacementPreview,
  providerOf,
} from "@cawco/core/accounts";
import {
  contextFitRefusal,
  SUMMARISER_OUTPUT_RESERVE_TOKENS,
  TARGET_HEADROOM_TOKENS,
} from "@cawco/core/continuation";
import { cleanStartRefusal } from "@cawco/core/harness";
import {
  descriptorOf,
  type EffortLevel,
  HARNESSES,
  type HarnessKind,
} from "@cawco/core/harness/kinds";
import { modeRefusal } from "@cawco/core/harness/mode-refusal";
import { modeOn, type PermissionMode } from "@cawco/core/harness/modes";
import { traitsOf } from "@cawco/core/harness/traits";
import { machinePath } from "@cawco/core/machine-path";
import { takesStarts } from "@cawco/core/machine-starts";
import { type MoveEstimate, moveSize } from "@cawco/core/move";
import { isGitUrl, repoLeaf } from "@cawco/core/protocol";
import { commonWords } from "@cawco/core/words/common";
import { spawnWords } from "@cawco/core/words/spawn";
import { getContext, setContext } from "svelte";
import {
  machineHue,
  machineIcon,
} from "#lib/components/ui/machine-row/index.js";
import { hub } from "#lib/platform/hub.js";
import { awayOf, hubData, hubRefusal } from "#lib/platform/hub-read.js";
import { track } from "#lib/platform/track.js";
import type { ContinueSource, SessionDraft } from "../continue.svelte";
import { EFFORT_OPTIONS } from "../effort-levels";
import { harnessBlockOf } from "../harness-block.svelte";
import { harnessOffer, installedOn } from "../harness-offer.svelte";
import { connectionStore } from "../hub/socket.svelte";
import { KeyedRead } from "../keyed-read.svelte";
import { accountMark, markColour, markHue } from "../mark";
import { loadModelWindows } from "../models.svelte";
import { moveEstimate } from "../move.svelte";
import { fullSendCopy, permissionModesFor } from "../permission-modes";
import {
  checkoutOf,
  checkoutOn,
  folderOf,
  type ProjectPlace,
} from "../projects";
import { folderCommands } from "../slash-commands";
import { rememberedMachine, spawnPrefs } from "../spawnPrefs.svelte";
import {
  accountsStore,
  PlacementRefused,
  placementFor,
} from "../stores/accounts.svelte";
import { boardStore } from "../stores/board.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { ComposerDraft } from "../transcript/composer-draft.svelte";
import { usage } from "../usage/forecast.svelte";
import { fmt, type Part } from "../usage/rings";
import type { AccountTool } from "./AccountChip.svelte";
import { folderRefusal, readFolder } from "./folder-read";
import type { ModelEntry } from "./model-entries";
import { listedModels } from "./modelUse.svelte";
import { LOCATION_SETTLE_MS, type SpawnPrefill } from "./new-session.svelte";
import type { MachineItem, ProjectItem } from "./ns-types";
import { effortNotExposed } from "./ToolChips.svelte";

/** How long a pick rests before the hub is asked about it (a folder being typed), ms. */
const ASK_SETTLE_MS = 250;
const TRAILING = /\/+$/u;
/** A home folder at the start of a path (Linux, macOS). */
const HOME = /^\/(home|Users)\/[^/]+(?=\/|$)/u;
/** A machine's home as `~`, as the chips say a folder. */
export const tilde = (path: string): string => path.replace(HOME, "~");

/** The chips whose popovers share the form's one surface. */
export type Chip = "machines" | "project" | "location" | "lifetime" | "context";

/**
 * Why Start is held, and where it is said: on the reading line under the
 * prompt, in a notice beside Start, beside Start itself, or on the model
 * rows a continuation sizes.
 */
export interface Hold {
  at: "line" | "notice" | "foot" | "shown";
  words: string;
}

/** What the form opened with. */
export interface Opening {
  continueFrom?: ContinueSource;
  prefill?: SpawnPrefill;
}

/** Each accounts view the hub sent, numbered: placement is asked again as it moves. */
const views = new WeakMap<object, number>();
let viewCount = 0;
const viewNo = (view: object): number => {
  let no = views.get(view);
  if (no === undefined) {
    viewCount += 1;
    no = viewCount;
    views.set(view, no);
  }
  return no;
};

/** A machine's name as a sentence says it. */
const hostOf = (id: string): string =>
  boardStore.machines.find((row) => row.machineId === id)?.hostname ?? id;

/** The hub's sizing of what a continuation carries. */
interface ContinueEstimate {
  asks: number;
  liveContextTokens: number;
  openingTokens: number;
  summariseInputTokens: number;
}

export class NewSessionDraft {
  readonly prefill: SpawnPrefill | undefined;
  readonly continueFrom: ContinueSource | undefined;
  /** A fork its source had no mode for: Start forks it, where its conversation is. */
  readonly fork: SpawnPrefill["fork"];
  /** The first prompt, its words and what rides it, held as a session's composer holds one. */
  readonly prompt = new ComposerDraft();

  #machines = $state<string[] | null>(null);
  #cwd = $state<string | null>(null);
  readonly #remembered = rememberedMachine();
  projectId = $state<string>();
  /** A repository to clone, while the location is one; undefined: a folder. */
  repo = $state<string>();
  /** The location chip was unlocked to change where it was opened on. */
  unlocked = $state(false);
  /**
   * The folder the form names for a move to take: the one it was opened on
   * (a session's, a folder's), or the project checkout picked.
   */
  namedFolder = $state<{ machineId: string; path: string } | null>(null);
  #run = $state<{
    account: string | null;
    effort: EffortLevel | null;
    harness: HarnessKind;
    model: string;
  }>({ harness: spawnPrefs.harness, model: "", effort: null, account: null });
  /** The mode picked or carried in (a restored pick); null: the person's last ({@link lastMode}). */
  modePick = $state<PermissionMode | null>(null);
  /** The mode was picked in the picker here, not carried into the form. */
  pickedHere = $state(false);
  spinOff = $state(false);
  /** Start it clean: no instruction context (core `SpawnPayload.clean`). */
  clean = $state(false);
  /** A continuation opens on a summary, or on the messages the session was asked alone. */
  carry = $state<"summary" | "asks">("summary");
  summarizer = $state<{ harness: HarnessKind; model: string }>({
    harness: spawnPrefs.harness,
    model: "",
  });
  /** The checkout Move from picked, by place id. */
  moveFromPick = $state<string>();
  /** A folder on the machine a move goes to, typed over the hub's; reset as the machine changes. */
  moveAt = $derived.by((): string | undefined => {
    track(this.moveTo);
    return undefined;
  });
  /** The move's destination chip was unlocked to type that folder. */
  moveUnlocked = $derived.by((): boolean => {
    track(this.moveTo);
    return false;
  });
  /** Move & start was pressed: step 2 stands while the move still can run. */
  stepAsked = $state(false);
  /** Start was pressed: a chip left unfilled reads failed. */
  pressed = $state(false);
  /** The chip whose popover is open. */
  popover = $state<Chip | null>(null);
  /** What the hub refused the form itself (a cancel). */
  error = $state("");

  constructor(
    opening: Opening,
    kept: { picks: SessionDraft; step: boolean } | null
  ) {
    const { prefill, continueFrom } = opening;
    this.prefill = prefill;
    this.continueFrom = continueFrom;
    this.fork = continueFrom ? undefined : prefill?.fork;
    this.projectId = prefill?.projectId;
    this.spinOff = Boolean(prefill?.spinOff);
    this.namedFolder =
      prefill?.machineId && prefill.cwd
        ? { machineId: prefill.machineId, path: prefill.cwd }
        : null;
    const target = continueFrom?.target;
    this.#run.harness =
      target?.harness ?? prefill?.fork?.harness ?? spawnPrefs.harness;
    this.#run.model = target?.model ?? "";
    if (kept) {
      this.#restore(kept.picks);
      this.stepAsked = kept.step;
    } else if (prefill?.prompt) {
      this.prompt.restore(prefill.prompt.text, prefill.prompt.extras);
    }
  }

  /** The form as it was left, or as a start was submitted with. */
  #restore(kept: SessionDraft): void {
    const opened = this.#opened();
    this.#machines = [...kept.machineIds];
    this.#cwd = kept.baseCwd;
    this.projectId = kept.projectId;
    this.repo = kept.repo;
    this.#run = {
      harness: kept.harness,
      model: kept.usedModel,
      effort: kept.effort,
      account: kept.account ?? null,
    };
    this.modePick = kept.permissionMode;
    this.spinOff = kept.scratch !== undefined;
    this.clean = kept.clean === true;
    this.summarizer = { ...kept.summarizer };
    this.carry = kept.asks ? "asks" : "summary";
    this.moveFromPick = kept.moveFrom;
    this.unlocked =
      kept.baseCwd !== opened.cwd ||
      kept.machineIds[0] !== opened.machineIds[0];
  }

  /** Where the opener put it: its machine and folder, as named. */
  #opened(): { machineIds: string[]; cwd: string } {
    const first = this.continueFrom?.machineId || this.prefill?.machineId || "";
    return {
      machineIds: first ? [first] : [],
      cwd: this.continueFrom?.cwd || this.prefill?.cwd || "",
    };
  }

  /**
   * Where it opens with no pick: as the opener named it; with none, the
   * project's checkout once the board lists the project; with no project,
   * the machine the last start went to once the fleet lists it.
   */
  readonly #defaults = $derived.by(
    (): { machineIds: string[]; cwd: string } => {
      const opened = this.#opened();
      if (opened.machineIds.length) {
        return opened;
      }
      const opener = this.prefill?.projectId;
      if (opener) {
        // The opener's project, whatever is picked since: a default stands.
        const row = projectsStore.projects.find((one) => one.id === opener);
        const place = row && checkoutOf(row);
        return place
          ? { machineIds: [place.machineId], cwd: opened.cwd || place.path }
          : opened;
      }
      const last = this.#remembered;
      return last && boardStore.machines.some((row) => row.machineId === last)
        ? { machineIds: [last], cwd: opened.cwd }
        : opened;
    }
  );

  get machineIds(): string[] {
    return this.#machines ?? this.#defaults.machineIds;
  }
  set machineIds(ids: string[]) {
    this.#machines = ids;
  }
  get cwd(): string {
    return this.#cwd ?? this.#defaults.cwd;
  }
  set cwd(path: string) {
    this.#cwd = path;
  }

  /** The first machine's board row: what the harness, its modes and its models are read from. */
  readonly machine = $derived(
    boardStore.machines.find((row) => row.machineId === this.machineIds[0])
  );
  readonly machineName = $derived(
    this.machine?.hostname ?? this.machineIds[0] ?? ""
  );
  readonly #projectRow = $derived(
    projectsStore.projects.find((row) => row.id === this.projectId)
  );
  get project() {
    return this.#projectRow;
  }
  /** The project of the session being continued: the hub starts the new one in it, so it is named, not picked. */
  readonly sourceProject = $derived.by(() => {
    const id = this.continueFrom
      ? boardStore.instanceIndex.byId.get(this.continueFrom.instanceId)
          ?.projectId
      : undefined;
    return id ? projectsStore.project(id) : null;
  });
  /** The folder the session works in: the one named, or the clone made in it. */
  readonly workdir = $derived(
    this.repo === undefined
      ? this.cwd.trim()
      : `${this.cwd.trim().replace(TRAILING, "")}/${repoLeaf(this.repo)}`
  );
  /** The location stands as it was opened on until it is unlocked. */
  readonly locked = $derived.by(
    () =>
      Boolean(
        (this.prefill?.machineId ||
          this.prefill?.cwd ||
          this.prefill?.projectId ||
          this.projectId ||
          this.continueFrom) &&
        !this.unlocked
      ) && this.repo === undefined
  );

  // ── The harness and its run ─────────────────────────────────────────

  /** The harness rail's: a fork's alone, else what the first machine has installed (any, with none chosen). */
  readonly installed = $derived.by((): HarnessKind[] => {
    if (this.fork) {
      return [this.fork.harness];
    }
    return this.machine ? installedOn(this.machine) : [...HARNESSES];
  });
  /** Where a harness not installed on the first machine is put on: its refusal there, and its Install. */
  readonly harnessRefusal = $derived.by(() => {
    const { machine } = this;
    return (
      machine && {
        blockOf: (kind: HarnessKind) => harnessBlockOf(machine, kind),
        machineId: machine.machineId,
        online: machine.status === "online",
      }
    );
  });
  /** What the harness switch offers on the first machine (harness-offer.svelte.ts). */
  readonly offer = $derived(harnessOffer(this.machine));
  /**
   * The harness it runs: the pick, or the first the machine offers where it
   * doesn't offer the pick. A fork's is its source's.
   */
  readonly harness = $derived.by((): HarnessKind => {
    const { offered } = this.offer;
    const picked = this.#run.harness;
    return this.fork || offered.length === 0 || offered.includes(picked)
      ? picked
      : offered[0];
  });
  /** The pick holds for the harness it was made on; another runs on its defaults. */
  readonly #ownRun = $derived(this.harness === this.#run.harness);
  get model(): string {
    return this.#ownRun ? this.#run.model : "";
  }
  /** The account picked for this session; null: Auto, where placement puts it. */
  get accountPick(): string | null {
    return this.#ownRun ? this.#run.account : null;
  }
  readonly report = $derived(
    this.machine?.harnesses?.find((row) => row.harness === this.harness)
  );
  /** A harness that reports no permission modes (pi): none to pick, none sent. */
  readonly modeless = $derived(
    this.report?.capabilities.permissionModes.length === 0
  );
  /**
   * The mode the person last started in, which the form opens on: the
   * hub's for this harness on the first machine (written by every start
   * from any device), else this browser's last; none when neither.
   */
  readonly lastMode = $derived(
    this.machine?.chosenModes?.[this.harness] ?? spawnPrefs.permissionMode
  );
  readonly #carriedMode = $derived(this.modePick ?? this.lastMode);
  /**
   * The mode a start goes out on: the carried one, Bypass in place of Auto
   * where the harness has none (core `modeOn`); none on a harness without
   * modes.
   */
  readonly mode = $derived.by((): PermissionMode | null => {
    const carried = this.#carriedMode;
    if (this.modeless || carried === null) {
      return null;
    }
    return modeOn(
      carried,
      this.report?.capabilities.permissionModes ??
        traitsOf(this.harness).permissionModes
    );
  });
  /** The carried Auto stands as Bypass here: said beside Start. */
  readonly autoElsewhere = $derived(
    !this.modeless && this.#carriedMode === "auto" && this.mode !== "auto"
  );
  /** Why the first machine's harness can't take `mode` (core `modeRefusal`). */
  #modeRefusal(mode: string): string | undefined {
    return this.machineIds.length
      ? modeRefusal(
          this.machineName,
          this.harness,
          mode,
          this.report?.capabilities.permissionModes
        )
      : undefined;
  }
  /** The permission picker's rows, the machine's refused ones disabled with why. */
  readonly modes = $derived(
    this.modeless
      ? []
      : permissionModesFor(this.harness).map((one) => {
          const reason = this.#modeRefusal(one.value);
          return { value: one.value, disabled: reason !== undefined, reason };
        })
  );
  /** Full Send's warning while it is the mode, and offered here. */
  readonly fullSendWarning = $derived(
    this.mode === "fullSend" &&
      this.modes.some((one) => one.value === "fullSend" && !one.disabled)
      ? fullSendCopy(this.harness)?.warning
      : undefined
  );
  /** Full Send came with the form rather than from a pick in it. */
  readonly fullSendCarried = $derived(
    this.mode === "fullSend" && !this.pickedHere
  );

  /** The harness's models as its picker lists them, the chosen one, and the efforts it reaches. */
  readonly #entries = $derived(listedModels(this.harness).entries);
  readonly selected = $derived(
    this.#entries.find((row) => row.id === this.model) ??
      (this.model ? undefined : this.#entries.find((row) => row.isDefault))
  );
  readonly efforts = $derived(
    this.report?.capabilities.effort === true
      ? EFFORT_OPTIONS.map((stop) => stop.value).filter((level) =>
          this.selected?.effort.includes(level)
        )
      : []
  );
  /** The effort sent: the pick while the model reaches it; none otherwise. */
  get effort(): EffortLevel | null {
    const picked = this.#ownRun ? this.#run.effort : null;
    return picked && this.efforts.includes(picked) ? picked : null;
  }
  /** What the effort chip shows: the pick, else the model's measured default. */
  readonly effortShown = $derived(
    this.effort ?? this.selected?.defaultEffort ?? null
  );
  readonly effortOff = $derived(
    this.report?.capabilities.effort === false
      ? effortNotExposed(this.harness)
      : null
  );

  chooseHarness(harness: HarnessKind): void {
    this.#run = { harness, model: "", effort: null, account: null };
  }
  chooseModel(model: string): void {
    this.#run = { ...this.#run, harness: this.harness, model, effort: null };
  }
  chooseEffort(effort: EffortLevel): void {
    this.#run = { ...this.#run, harness: this.harness, effort };
  }
  chooseAccount(account: string | null): void {
    this.#run = { ...this.#run, harness: this.harness, account };
  }
  chooseMode(mode: PermissionMode): void {
    this.modePick = mode;
    this.pickedHere = true;
  }

  // ── Placement and the account ───────────────────────────────────────

  /**
   * The account a continuation's offer prefilled (a ChatGPT session
   * continued on the person's API key), while its harness and model are
   * still the ones it prefilled.
   */
  readonly #prefilledAccount = $derived.by(() => {
    const target = this.continueFrom?.target;
    return target &&
      this.harness === target.harness &&
      this.model === target.model
      ? target.account
      : undefined;
  });
  /**
   * Where a session here would start, as the hub's placement preview says:
   * the account and why, or the hub's refusal and the Configure page that
   * puts it right.
   */
  readonly #placement = new KeyedRead(
    () => {
      const [machineId] = this.machineIds;
      if (!(machineId && accountsStore.accounts)) {
        return null;
      }
      // Asked again whenever the hub's accounts move (replaced only when
      // they differ): Auto never names an account since run out.
      return {
        harness: this.harness,
        machineId,
        view: viewNo(accountsStore.accounts),
        ...(this.#prefilledAccount ? { account: this.#prefilledAccount } : {}),
        ...(this.model ? { model: this.model } : {}),
        ...(this.workdir ? { cwd: this.workdir } : {}),
        ...(this.projectId ? { projectId: this.projectId } : {}),
      };
    },
    async ({ view: _view, ...query }) => {
      const preview = await placementFor(query);
      if (!preview) {
        return null;
      }
      return {
        preview,
        // The account placement picked names its provider: an OpenCode
        // model can bill to more than one.
        provider: (accountsStore.accounts?.accounts.find(
          (one) => one.id === preview.accountId
        )?.provider ?? providerOf(query.harness, preview.model)) as
          AccountProvider | undefined,
      };
    },
    ASK_SETTLE_MS
  );
  get placement(): {
    preview: PlacementPreview;
    provider: AccountProvider | undefined;
  } | null {
    if (
      !(this.machineIds[0] && accountsStore.accounts) ||
      this.#placement.error
    ) {
      return null;
    }
    // A new answer replaces the last only when it lands.
    return this.#placement.value ?? this.#placement.last ?? null;
  }
  /** The hub's refusal of a start here; null when it places one. */
  get placementRefusal(): string | null {
    return this.#placement.error ?? null;
  }
  /** The Configure page that puts the refusal right: the harness's CLI, or Accounts. */
  readonly placementFix = $derived.by(() => {
    const { cause } = this.#placement;
    const fix = cause instanceof PlacementRefused ? cause.fix : null;
    return (
      fix && {
        slug: fix,
        href:
          fix === "cli-tools"
            ? `/config/cli-tools#tool-${descriptorOf(this.harness).tool}`
            : `/config/${fix}`,
      }
    );
  });
  /** The account a start goes on: the one picked here when the chip offers it, else the offer's. */
  readonly #placedAccount = $derived(
    this.accountPick ?? this.placement?.preview.accountId ?? null
  );
  /**
   * The provider's accounts signed in on the first machine, when two or
   * more are: the account chip offers them. Not on a continuation or a fork,
   * which go where their source or placement puts them.
   */
  readonly accountChoices = $derived.by(() => {
    const provider = this.placement?.provider;
    const view = accountsStore.accounts;
    if (!(provider && view) || this.continueFrom || this.fork) {
      return [];
    }
    const signedIn = new Set(
      view.signins
        .filter(
          (one) =>
            one.machineId === this.machineIds[0] && one.state === "signed-in"
        )
        .map((one) => one.accountId)
    );
    const own = view.accounts
      .filter((one) => one.provider === provider && signedIn.has(one.id))
      .sort((a, b) => a.order - b.order);
    return own.length < 2 ? [] : own;
  });
  /** The account a start names: a pick the chip offers, or the offer's. */
  get account(): string | undefined {
    const picked = this.accountPick;
    if (picked && this.accountChoices.some((one) => one.id === picked)) {
      return picked;
    }
    return this.#prefilledAccount;
  }
  /** The account chip, each account with its rings and a key line; null while it offers no choice. */
  get accountTool(): AccountTool | null {
    const choices = this.accountChoices;
    if (choices.length === 0) {
      return null;
    }
    const { now } = usage;
    const all = accountsStore.accounts?.accounts ?? [];
    return {
      value: this.accountPick,
      auto: {
        id: this.placement?.preview.accountId ?? null,
        why: this.placement?.preview.why ?? "",
      },
      onpick: (id) => this.chooseAccount(id),
      options: choices.map((one) => {
        const ring =
          usage.claude?.accounts.find((r) => r.id === one.id) ?? null;
        let line: Part[] =
          one.provider === CLAUDE_PROVIDER
            ? [spawnWords.account.noReading]
            : [];
        if (ring?.state === "limit") {
          line = [
            spawnWords.account.atLimit,
            { strong: ring.backAt === null ? "" : fmt(ring.backAt - now) },
          ];
        } else if (one.neverBackup) {
          line = [spawnWords.account.neverBackup];
        } else if (ring?.binds) {
          const { binds } = ring;
          line = [
            { strong: spawnWords.account.left(binds.left) },
            binds.resetsAt === null
              ? spawnWords.account.ofWindow(binds.noun)
              : spawnWords.account.ofWindowResets(
                  binds.noun,
                  fmt(binds.resetsAt - now)
                ),
          ];
        }
        return {
          id: one.id,
          name: accountNameAmong(one, all),
          nick: one.label,
          email: one.email,
          color: markColour(accountMark(one.hue)),
          ring,
          line,
          disabled: ring?.state === "limit",
        };
      }),
    };
  }
  /**
   * Why a model can't go on the account a start goes on, for a harness
   * whose models are each account's: that account's catalog doesn't list it.
   */
  offAccount(entry: ModelEntry): string | undefined {
    const placed = this.#placedAccount;
    if (!placed || traitsOf(this.harness).modelCatalog !== "account") {
      return undefined;
    }
    const kept = accountsStore.accounts?.catalogs.find(
      (one) => one.accountId === placed
    );
    if (
      !kept ||
      kept.models.some(
        (row) => row.value === entry.id || row.resolvedModel === entry.id
      )
    ) {
      return undefined;
    }
    const all = accountsStore.accounts?.accounts ?? [];
    const named = all.find((one) => one.id === placed);
    return spawnWords.model.notOnAccount(
      named ? accountNameAmong(named, all) : placed
    );
  }

  // ── Where it runs ───────────────────────────────────────────────────

  toggleMachine(id: string): void {
    const ids = this.machineIds.includes(id)
      ? this.machineIds.filter((row) => row !== id)
      : [...this.machineIds, id];
    this.machineIds = ids;
    this.unlocked = true;
    // One machine without the project keeps it: it moves there. Several,
    // and none has it, start no project.
    const { project } = this;
    if (
      project &&
      ids.length !== 1 &&
      !ids.some((chosen) =>
        project.places.some((place) => place.machineId === chosen)
      )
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
    this.projectId = row.id;
    if (!this.machineIds.includes(row.machineId)) {
      this.machineIds = [row.machineId, ...this.machineIds];
    }
    this.cwd = row.path;
    this.namedFolder = { machineId: row.machineId, path: row.path };
    this.moveFromPick = undefined;
    this.repo = undefined;
    this.unlocked = false;
    this.popover = null;
  }
  clearProject(): void {
    this.projectId = undefined;
    this.cwd = "";
    this.namedFolder = null;
    this.moveFromPick = undefined;
    this.unlocked = true;
    this.popover = null;
  }
  /** A folder typed or browsed to: where a move puts the project, while it moves. */
  setFolder(path: string): void {
    if (this.moveTo) {
      this.moveAt = path.trim() || undefined;
      return;
    }
    this.cwd = path;
    this.unlocked = true;
    this.projectId = undefined;
  }
  setSource(source: "dir" | "repo"): void {
    this.repo = source === "repo" ? (this.repo ?? "") : undefined;
    if (source === "repo") {
      this.projectId = undefined;
      this.unlocked = true;
      this.cwd ||= "~";
    }
  }
  unlock(): void {
    if (this.moveTo) {
      this.moveUnlocked = true;
    } else {
      this.unlocked = true;
    }
  }

  /** Every machine as the machines chip and the `@` menu draw it: with a project, where it is there or that a start clones it. */
  readonly machineItems = $derived<MachineItem[]>(
    boardStore.machines.map((row, i) => {
      const online = row.status === "online";
      const running = boardStore.liveOn(row.machineId).length;
      const { project } = this;
      const place = project ? checkoutOn(project, row.machineId) : undefined;
      let load: string = spawnWords.machines.offline;
      if (online) {
        load =
          running === 0
            ? spawnWords.machines.idle
            : spawnWords.machines.running(running);
      }
      let where = place ? tilde(place.path) : undefined;
      if (project && !place) {
        where =
          this.moveBytes === undefined
            ? spawnWords.machines.willClone
            : spawnWords.machines.willCloneSized(moveSize(this.moveBytes));
      }
      return {
        id: row.machineId,
        name: row.hostname,
        os: row.os,
        icon: machineIcon(row.os),
        online,
        load,
        hue: machineHue(i, online),
        place: where,
      };
    })
  );
  /**
   * Every project where it has a checkout on a chosen machine, as the folder
   * it is there; with no machine chosen, one row per machine it has one on.
   * The chosen project stays listed on a machine it moves to, where it goes.
   * Each in its own hue, the rail's (`markHue` of its folder).
   */
  readonly projectItems = $derived.by((): ProjectItem[] => {
    const ids = this.machineIds;
    const rows = projectsStore.projects.flatMap((row): ProjectItem[] => {
      const hue = markColour(markHue(folderOf(row)));
      const item = (at: ProjectPlace, host?: string): ProjectItem => ({
        id: row.id,
        machineId: at.machineId,
        ...(host ? { machine: host } : {}),
        name: row.name,
        path: at.path,
        hue,
      });
      if (ids.length === 0) {
        return boardStore.machines.flatMap((one) => {
          const place = checkoutOn(row, one.machineId);
          return place ? [item(place, one.hostname)] : [];
        });
      }
      const place = ids
        .map((id) => checkoutOn(row, id))
        .find((found) => found !== undefined);
      return place ? [item(place)] : [];
    });
    const { project, moveTo } = this;
    return project && moveTo && !checkoutOn(project, moveTo)
      ? [
          ...rows,
          {
            id: project.id,
            machineId: moveTo,
            name: project.name,
            path: this.moveDestination,
            hue: markColour(markHue(folderOf(project))),
          },
        ]
      : rows;
  });

  /** The machines a start goes to, each as a start meets it (core `takesStarts`). */
  readonly #offline = $derived(
    this.machineIds
      .map((id) => boardStore.machines.find((row) => row.machineId === id))
      .find(
        (row) =>
          row &&
          !takesStarts(
            {
              linked: row.status === "online",
              awayUntil: row.reconnectingUntil ?? null,
            },
            Date.now()
          )
      )
  );
  /** Why the folder named is no folder a machine can start in (core `machinePath`); "" when it is one. */
  readonly pathHold = $derived.by((): string => {
    if (!this.cwd.trim()) {
      return spawnWords.form.enterDirectory;
    }
    for (const id of this.machineIds) {
      const row = boardStore.machines.find((one) => one.machineId === id);
      try {
        machinePath(row?.home, this.cwd, hostOf(id));
      } catch (refused) {
        return refused instanceof Error ? refused.message : String(refused);
      }
    }
    return "";
  });
  /**
   * What each online machine says of the folder: one read, shared with the
   * location popover and awaited by Start (folder-read.ts). A project
   * moving there goes where the move's estimate says, which reads it.
   */
  readonly #folders = new KeyedRead(
    () => {
      const ids = this.machineIds.filter(
        (id) =>
          boardStore.machines.find((row) => row.machineId === id)?.status ===
          "online"
      );
      return ids.length && this.cwd.trim() && !this.moveTo && !this.pathHold
        ? { ids, path: this.cwd.trim() }
        : null;
    },
    async ({ ids, path }) =>
      await Promise.all(
        ids.map(async (id) => ({ id, read: await readFolder(id, path) }))
      ),
    LOCATION_SETTLE_MS
  );
  /** The folder's word on the reading line: why Start can't go there, or that Start makes it. */
  readonly #folderLine = $derived.by((): { words: string; held: boolean } => {
    const reads = this.#folders.value ?? [];
    const path = this.cwd.trim();
    const refused = reads
      .map(({ id, read }) => folderRefusal(id, path, read))
      .find(Boolean);
    if (refused) {
      return { words: refused, held: true };
    }
    if (this.#folders.error) {
      return { words: this.#folders.error, held: true };
    }
    const missing = reads.filter(({ read }) => read.kind === "missing");
    return missing.length
      ? {
          words: spawnWords.form.folderMissing(
            missing.map(({ id }) => hostOf(id)).join(", ")
          ),
          held: false,
        }
      : { words: "", held: false };
  });
  /** The folder reads still out, which Start waits for. */
  get folderReading(): boolean {
    return this.#folders.pending;
  }

  /**
   * The `/` menu: what a session of the harness opens with in the folder on
   * the first machine, once the machine says the folder is there.
   */
  readonly #commands = new KeyedRead(
    () => {
      const [machineId] = this.machineIds;
      const listed = this.#folders.value?.find((one) => one.id === machineId);
      return machineId && listed?.read.kind === "listed"
        ? {
            machineId,
            harness: this.harness,
            cwd: this.cwd.trim(),
            account: traitsOf(this.harness).accountDir
              ? this.#placedAccount
              : null,
            model: this.model,
          }
        : null;
    },
    (ask) => folderCommands(ask)
  );
  get commands() {
    return this.#commands.value ?? [];
  }

  // ── A move ──────────────────────────────────────────────────────────

  /** The project's checkouts: each a folder a move can take. */
  readonly checkouts = $derived(
    this.project?.places.filter((place) => place.kind === "checkout") ?? []
  );
  /** The checkout the folder the form names is, or holds. */
  readonly #namedPlace = $derived.by(() => {
    const named = this.namedFolder;
    return named
      ? this.checkouts.find(
          (place) =>
            place.machineId === named.machineId &&
            (named.path === place.path ||
              named.path.startsWith(`${place.path}/`))
        )
      : undefined;
  });
  /**
   * The machine a project's folder moves to first: a project, one machine,
   * and the folder named on another (or none named, and the machine has no
   * checkout of it). A continuation and a clone never move.
   */
  readonly moveTo = $derived.by((): string | null => {
    const [target] = this.machineIds;
    const { project } = this;
    if (
      !(project && target) ||
      this.machineIds.length !== 1 ||
      this.continueFrom ||
      this.repo !== undefined
    ) {
      return null;
    }
    const away = this.#namedPlace
      ? this.#namedPlace.machineId !== target
      : !checkoutOn(project, target);
    return away ? target : null;
  });
  /** Move from's folders: offered when the form names none and the project has several. */
  readonly moveFromChoice = $derived(
    this.moveTo && !this.#namedPlace && this.checkouts.length > 1
      ? this.checkouts
      : []
  );
  /** The checkout a move takes: the folder named, else Move from's pick, else the primary. */
  readonly moveFrom = $derived<ProjectPlace | undefined>(
    this.#namedPlace ??
      this.checkouts.find((place) => place.id === this.moveFromPick) ??
      (this.project ? checkoutOf(this.project) : undefined)
  );
  /** The hub's estimate of the move. */
  readonly #estimate = new KeyedRead(
    () => {
      const { project, moveTo, moveFrom } = this;
      if (
        !(project && moveTo && moveFrom) ||
        connectionStore.hub !== "connected"
      ) {
        return null;
      }
      const online = (id: string) =>
        boardStore.machines.find((row) => row.machineId === id)?.status ===
        "online";
      return {
        project: project.id,
        from: moveFrom.id,
        to: moveTo,
        at: this.moveAt ?? null,
        online: [online(moveTo), online(moveFrom.machineId)],
      };
    },
    async ({ project, from, to, at }, signal) => ({
      project,
      estimate: await moveEstimate(
        project,
        to,
        { from, path: at ?? undefined },
        signal
      ),
    }),
    ASK_SETTLE_MS
  );
  get estimate(): MoveEstimate | undefined {
    return this.#estimate.value?.estimate;
  }
  /** What a yes covers changed since it was read: read it again. */
  readEstimateAgain(): void {
    this.#estimate.again();
  }
  /** A move is needed and can run: Start says "Move & start". */
  readonly moving = $derived(
    Boolean(
      this.moveTo &&
      this.estimate?.needed &&
      !this.estimate.refused &&
      this.estimate.ask
    )
  );
  /** The folder there is already a clone of the project: the session starts in it. */
  readonly movedAlready = $derived(
    Boolean(this.moveTo && this.estimate && !this.estimate.needed)
  );
  /** Step 2: what moving does and its yes, in the form's place. */
  readonly step = $derived(this.stepAsked && this.moving);
  /** Where the project goes on the machine: the folder typed, the hub's, or its default until read. */
  readonly moveDestination = $derived(
    this.moveAt ??
      (this.estimate?.display ||
        `~/${this.cwd.trim().split("/").filter(Boolean).pop() ?? ""}`)
  );
  /** Bytes a clone of the project fetches, once any estimate of it is read. */
  readonly moveBytes = $derived.by(() => {
    const { last } = this.#estimate;
    const sized =
      last && last.project === this.projectId ? last.estimate : undefined;
    return sized?.needed ? sized.bytes + sized.lfsBytes : undefined;
  });
  /** A move's reading: what Move & start does first and how much it fetches, or why it can't. */
  readonly moveReading = $derived.by((): string => {
    const { project, moveTo, estimate } = this;
    if (!(project && moveTo)) {
      return "";
    }
    if (this.#estimate.error) {
      return this.#estimate.error;
    }
    if (!estimate) {
      return spawnWords.form.reading;
    }
    if (estimate.refused) {
      return estimate.refused;
    }
    if (!estimate.needed) {
      return "";
    }
    const { bytes, lfsBytes, uncommittedFiles } = estimate;
    const size = bytes + lfsBytes > 0 ? ` (${moveSize(bytes + lfsBytes)})` : "";
    const work =
      uncommittedFiles > 0
        ? spawnWords.form.moveWork(hostOf(this.moveFrom?.machineId ?? ""))
        : "";
    // A project of several folders names the one it moves.
    const what =
      this.checkouts.length > 1 && this.moveFrom
        ? tilde(this.moveFrom.path)
        : project.name;
    return spawnWords.form.moveReading(what, hostOf(moveTo), work, size);
  });

  // ── A continuation ──────────────────────────────────────────────────

  /** The hub's sizing of what the continuation carries, and the windows models are sized by. */
  readonly #sizing = new KeyedRead(
    () =>
      this.continueFrom
        ? { id: this.continueFrom.instanceId, asks: this.carry === "asks" }
        : null,
    async ({ id, asks }) => {
      const [sized] = await Promise.all([
        hubData(
          hub.api.instances({ id }).continue.get({
            query: asks ? { asks: true } : {},
          }),
          (refused) => awayOf(refused) ?? hubRefusal(refused)
        ) as Promise<ContinueEstimate>,
        loadModelWindows(),
      ]);
      return sized;
    }
  );
  get continueEstimate(): ContinueEstimate | undefined {
    return this.#sizing.value;
  }
  get continueAway() {
    return this.#sizing.away;
  }
  /** Why a model cannot summarise this session: it would not fit what it reads. */
  summarizerRefusal = (entry: ModelEntry): string | undefined => {
    const sized = this.continueEstimate;
    return sized?.summariseInputTokens
      ? contextFitRefusal(
          entry.contextWindow,
          sized.summariseInputTokens + SUMMARISER_OUTPUT_RESERVE_TOKENS
        )
      : undefined;
  };
  /** Why a model cannot continue this session: its opening would leave no room. */
  targetRefusal = (entry: ModelEntry): string | undefined => {
    const sized = this.continueEstimate;
    return sized
      ? contextFitRefusal(
          entry.contextWindow,
          sized.openingTokens + TARGET_HEADROOM_TOKENS
        )
      : undefined;
  };
  readonly #summarizerSelected = $derived.by(() => {
    const { entries } = listedModels(this.summarizer.harness);
    return (
      entries.find((row) => row.id === this.summarizer.model) ??
      (this.summarizer.model ? undefined : entries.find((row) => row.isDefault))
    );
  });
  /** Why the continuation can't go as picked: unsized, or a model that won't fit; "" when it can. */
  readonly #continueHeld = $derived.by((): string => {
    if (!this.continueFrom) {
      return "";
    }
    const sized = this.continueEstimate;
    if (!sized) {
      return this.#sizing.error ?? spawnWords.form.readingContext;
    }
    const target = this.selected && this.targetRefusal(this.selected);
    if (!this.selected || target) {
      return target || spawnWords.form.readingContext;
    }
    if (this.carry === "summary" && sized.summariseInputTokens > 0) {
      const summarizer = this.#summarizerSelected;
      return summarizer ? (this.summarizerRefusal(summarizer) ?? "") : "";
    }
    return "";
  });

  // ── Start ───────────────────────────────────────────────────────────

  /** A clean start its harness can't make (core `cleanStartRefusal`). */
  readonly #cleanRefused = $derived.by(() =>
    this.clean && !(this.fork || this.continueFrom)
      ? (cleanStartRefusal(this.harness) ?? "")
      : ""
  );

  /** Everything that holds Start before anything is sent, in the order it is said. */
  readonly holds = $derived.by((): Hold[] => {
    const moveHeld =
      this.moveTo !== null && !(this.moving || this.movedAlready);
    const all: [Hold["at"], string | null | undefined | false][] = [
      [
        "line",
        connectionStore.hub !== "connected" && spawnWords.form.hubUnreachable,
      ],
      ["foot", this.prompt.uploading && spawnWords.held.uploading],
      ["foot", this.prompt.unready && spawnWords.form.notUploaded],
      ...this.#whereHolds(),
      // A refusal is the line's to say; an estimate still read stands on it.
      [
        this.#estimate.error || this.estimate?.refused ? "line" : "shown",
        moveHeld && this.moveReading,
      ],
      ["foot", this.mode === null && !this.modeless && spawnWords.held.mode],
      ["notice", this.placementRefusal],
      ["notice", this.mode && this.#modeRefusal(this.mode)],
      ["foot", this.#cleanRefused],
      ["shown", this.#continueHeld],
    ];
    return all.flatMap(([at, words]) => (words ? [{ at, words }] : []));
  });
  /** Where it runs, as it holds Start: a fork runs where its source does. */
  #whereHolds(): [Hold["at"], string | false | undefined][] {
    if (this.fork) {
      return [];
    }
    const named = this.machineIds.length > 0;
    return [
      ["foot", !named && spawnWords.held.machine],
      [
        "line",
        this.#offline && spawnWords.form.machineOffline(this.#offline.hostname),
      ],
      [
        "foot",
        this.repo !== undefined && !isGitUrl(this.repo) && spawnWords.held.repo,
      ],
      ["foot", named && !this.moveTo && this.pathHold],
      ["line", this.#folderLine.held && this.#folderLine.words],
    ];
  }
  /** The reading line's words that are no hold: that Start makes the folder, or what a move does. */
  readonly note = $derived(
    this.moveTo ? this.moveReading : this.#folderLine.words
  );

  readonly startLabel = $derived.by(() => {
    if (this.continueFrom) {
      return spawnWords.form.continue;
    }
    if (this.fork) {
      return spawnWords.form.fork;
    }
    if (this.moving) {
      return this.step ? spawnWords.moveIt : spawnWords.moveAndStart;
    }
    return this.machineIds.length > 1
      ? spawnWords.form.startMany(this.machineIds.length)
      : spawnWords.startSession;
  });
  /** The form's name, or step 2's question. */
  readonly title = $derived.by(() => {
    if (this.step && this.estimate?.ask) {
      return this.estimate.ask.title;
    }
    if (this.continueFrom) {
      return spawnWords.continueSession;
    }
    return this.fork ? spawnWords.forkSession : commonWords.newSession;
  });

  /**
   * The form's picks, without the prompt: what a start goes with, and what
   * is kept as they change. Reads no clock.
   */
  readonly picks = $derived.by((): SessionDraft => {
    const { account } = this;
    return {
      machineIds: [...this.machineIds],
      baseCwd: this.cwd.trim(),
      cwd: this.workdir,
      prompt: "",
      harness: this.harness,
      permissionMode: this.mode,
      model: this.model,
      effort: this.effort,
      scratch: this.spinOff
        ? { worktree: false, baseCwd: this.workdir }
        : undefined,
      // A fork or a continuation carries a conversation: never clean.
      ...(this.clean && !(this.fork || this.continueFrom)
        ? { clean: true as const }
        : {}),
      repo: this.repo?.trim(),
      projectId: this.projectId,
      summarizer: { ...this.summarizer },
      asks: this.carry === "asks",
      usedModel: this.model,
      ...(account ? { account } : {}),
      ...(this.moveFromPick ? { moveFrom: this.moveFromPick } : {}),
      extras: {},
    };
  });
}

const KEY = Symbol("new-session-draft");

/** The form's draft, for its parts. */
export const setDraft = (draft: NewSessionDraft): NewSessionDraft =>
  setContext(KEY, draft);
export const getDraft = (): NewSessionDraft => getContext(KEY);
