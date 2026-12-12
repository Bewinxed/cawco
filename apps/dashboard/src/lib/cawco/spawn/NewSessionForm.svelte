<script lang="ts">
  import {
    type AccountProvider,
    accountNameAmong,
    CLAUDE_PROVIDER,
    type PlacementPreview,
    providerOf,
  } from "@cawco/core/accounts";
  import type { Bounded } from "@cawco/core/bounded";
  import {
    contextFitRefusal,
    SUMMARISER_OUTPUT_RESERVE_TOKENS,
    TARGET_HEADROOM_TOKENS,
  } from "@cawco/core/continuation";
  import { detach } from "@cawco/core/detach";
  import type { AvailableCommand } from "@cawco/core/fleet";
  import { cleanStartRefusal } from "@cawco/core/harness";
  import {
    descriptorOf,
    type EffortLevel,
    HARNESSES,
    type HarnessKind,
  } from "@cawco/core/harness/kinds";
  import { modeOn, type PermissionMode } from "@cawco/core/harness/modes";
  import { traitsOf } from "@cawco/core/harness/traits";
  import { LET_GO } from "@cawco/core/let-go";
  import { machinePath } from "@cawco/core/machine-path";
  import { modelRun } from "@cawco/core/model-names";
  import { type MoveEstimate, moveSize as sizeWords } from "@cawco/core/move";
  import { isGitUrl, repoLeaf } from "@cawco/core/protocol";
  import { unhandled } from "@cawco/core/unhandled";
  import { commonWords } from "@cawco/core/words/common";
  import { configurePage } from "@cawco/core/words/configure";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { tick, untrack } from "svelte";
  import { z } from "zod";
  import {
    harnessOffer,
    installedOn,
  } from "#lib/cawco/harness-offer.svelte.js";
  import { SessionDraftSchema } from "#lib/cawco/stored-shapes.js";
  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { sheetHeadVariants } from "#lib/components/ui/drawer/sheet-head.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import {
    machineHue,
    machineIcon,
  } from "#lib/components/ui/machine-row/index.js";
  /**
   * The New Session form, the one every start with no form of its own opens.
   * This file owns the logic — open-reset boundary, submission generation
   * guard, draft snapshot, dual location verification, the exact
   * `spawnSession` payload — and composes the designed sections. Its frame is
   * a popover hanging from the trigger pressed (NewSessionPopover), the
   * bottom sheet under 640px (NewSessionDialog). The frame calls `close` when
   * it is dismissed and `escapeStep` on Esc.
   *
   * A start belongs to its work, not to this form (DESIGN.md, The Work
   * Outlives Its Surface Rule): Start parks it in the tab's parked starts
   * (spawn/parked), which it runs into, and the form shows it from there
   * (`spawning.shown`) while it is open. Dismissed, the form closes and the
   * start goes on; only the form's Cancel drops what it holds. Its picks are kept in the tab's storage and its prompt in the
   * draft store, so a reload opens it again as it was.
   */
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import {
    IconToolFiles as Files,
    IconChevronLeft,
    IconKey,
    IconShield,
    IconStars as Stars,
    IconTerminal as Terminal,
    IconClose as X,
  } from "#lib/icons.js";
  import { hub } from "#lib/platform/hub.js";
  import {
    awayOf,
    failureWords,
    hubData,
    hubRefusal,
  } from "#lib/platform/hub-read.js";
  import { newId } from "#lib/platform/id.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { handOver } from "#lib/platform/motion/share.svelte.js";
  import {
    readJson,
    store,
    stored,
    unstore,
    writeJson,
  } from "#lib/platform/storage.js";
  import { track } from "#lib/platform/track.js";
  import { goto } from "$app/navigation";
  import Choice from "../config/Choice.svelte";
  import {
    type ContinueSource,
    cancelContinuation,
    continuationStageWords,
    type SessionDraft,
    startContinuation,
  } from "../continue.svelte";
  import { EFFORT_OPTIONS } from "../effort-levels";
  import { inspectMachine } from "../fleet";
  import { harnessBlockOf } from "../harness-block.svelte";
  import { answeredOr, didntAnswer } from "../hub/control";
  import { connectionStore } from "../hub/socket.svelte";
  import { conversationHref } from "../links";
  import MachineAway from "../MachineAway.svelte";
  import { awayWords, MachineWait } from "../machine-wait.svelte";
  import { accountMark, markColour } from "../mark";
  import { loadModelWindows, models } from "../models.svelte";
  import MoveAskBody from "../move/MoveAsk.svelte";
  import { moveEstimate, startMove } from "../move.svelte";
  import {
    fullSendCopy,
    modeRefusal,
    permissionModesFor,
  } from "../permission-modes";
  import {
    checkoutOf,
    checkoutOn,
    foundCheckoutAt,
    placedOn,
  } from "../projects";
  import { folderCommands } from "../slash-commands";
  import {
    rememberedMachine,
    rememberMachine,
    rememberSpawn,
    spawnPrefs,
  } from "../spawnPrefs.svelte";
  import {
    accountsStore,
    PlacementRefused,
    placementFor,
  } from "../stores/accounts.svelte";
  import { boardStore } from "../stores/board.svelte";
  import { machineFs } from "../stores/machines";
  import { projectAtFolder, projectsStore } from "../stores/projects.svelte";
  import {
    type ForkSource,
    forkSession,
    spawnSession,
  } from "../stores/session-start.svelte";
  import AttachButton from "../transcript/AttachButton.svelte";
  import AttachmentChips from "../transcript/AttachmentChips.svelte";
  import { ComposerDraft } from "../transcript/composer-draft.svelte";
  import { keepDraft } from "../transcript/keep-draft.svelte";
  import { speakerName } from "../transcript/speaker";
  import { TRY_AGAIN } from "../unanswered";
  import { startForecast, usage } from "../usage/forecast.svelte";
  import { fmt, type Part } from "../usage/rings";
  import type { AccountTool } from "./AccountChip.svelte";
  import ContextChip from "./ContextChip.svelte";
  import LifetimeChip from "./LifetimeChip.svelte";
  import LocationChip from "./LocationChip.svelte";
  import MachinesChip from "./MachinesChip.svelte";
  import ModelSection from "./ModelSection.svelte";
  import { deriveModelEntries, type ModelEntry } from "./model-entries";
  import { lastSpawnAt, lastUsedAt, recordModelUse } from "./modelUse.svelte";
  import NsPopoverGroup from "./NsPopoverGroup.svelte";
  import {
    LOCATION_SETTLE_MS,
    placeOf,
    type SpawnPrefill,
    spawning,
  } from "./new-session.svelte";
  import type {
    LeadChip,
    MachineItem,
    MenuItem,
    ProjectItem,
  } from "./ns-types";
  import ProjectChip from "./ProjectChip.svelte";
  import PromptEditor from "./PromptEditor.svelte";
  import {
    askedFor,
    beginStart,
    dropStart,
    failStart,
    followJob,
    keepDraftOf,
    type ParkedStart,
    parkedStart,
    parkKey,
    planAsks,
    sentTo,
    stageStart,
    startedStart,
  } from "./parked.svelte";
  import { readRepos } from "./RepoPicker.svelte";
  import SessionFooter from "./SessionFooter.svelte";
  import { effortNotExposed } from "./ToolChips.svelte";

  let {
    open,
    prefill,
    continueFrom,
    onclose,
    onexitcontinue,
    sheet = false,
  }: {
    open: boolean;
    /**
     * In the kit's bottom sheet (NewSessionDialog under 640px): the sheet's
     * header is the kit's, titled `title()`, with its Close, so the form
     * draws no head of its own; step 2's way back is the form's first row.
     */
    sheet?: boolean;
    prefill?: SpawnPrefill;
    /**
     * Continue in new session: the form starts a session seeded with a summary
     * of this one. Mutually exclusive with `prefill` — the source says where.
     */
    continueFrom?: ContinueSource;
    onclose: () => void;
    /** The operator deleted the source chip: the dialog stays open as a plain New Session. */
    onexitcontinue?: () => void;
  } = $props();
  /** The card's head and its Close, as every kit sheet draws them. */
  const sheetHead = sheetHeadVariants();
  /** A home folder at the start of a path (Linux, macOS). */
  const HOME = /^\/(home|Users)\/[^/]+(?=\/|$)/u;
  /**
   * The first prompt, its words and its attachments, as a session's composer
   * holds a message: attached, uploaded and sent the same way.
   */
  const firstMessage = new ComposerDraft();
  /** Where this tab names its key for the first prompt in the draft store. */
  const KEPT_KEY = "cawco:new-session-draft";
  /**
   * This tab's key for the first prompt in the draft store: minted once and
   * kept in the tab's own storage, so a reload finds the same draft and
   * another tab keeps its own.
   */
  let mintedKey: string | null = null;
  function keptKey(): string {
    let id = stored("session", KEPT_KEY);
    if (!id) {
      mintedKey ??= newId();
      id = mintedKey;
      store("session", KEPT_KEY, id);
    }
    return `new-session:${id}`;
  }
  // The first prompt outlives a reload of this tab (`reload.svelte.ts`), and
  // a dismissal, as a session's draft does: kept as it is written while the
  // form is open, read back as it opens, gone on Cancel or once it has
  // started a session. A form showing a parked start keeps that start's
  // prompt under the start's own key instead (spawn/parked `parkKey`).
  const keptDraft = keepDraft(firstMessage, () => {
    if (!open) {
      return null;
    }
    const { shown } = spawning;
    return shown !== null && parkedStart(shown) ? parkKey(shown) : keptKey();
  });
  /** A kit layer's box (kit anchored.svelte.ts): what happens in it is the layer's. */
  const LAYER_BOX = "[data-kit-layer]";
  /** A scroll this soon (ms) after the person's wheel or finger is theirs, as the kit highlight reads its list's. */
  const BY_HAND_MS = 200;
  /** Where the tab keeps the form's picks while it is open on no start. */
  const FORM_KEY = "cawco:new-session-form";
  /** The form's picks as kept: what it was opened with, the picks, and whether step 2 stood. */
  const KeptPicksSchema = z.object({
    opening: z.string(),
    picks: SessionDraftSchema,
    step: z.boolean(),
  });
  type KeptPicks = z.infer<typeof KeptPicksSchema>;
  const STILL_UPLOADING = spawnWords.held.uploading;
  /** The reading line's words while the machine is still read: beside the live dot. */
  const READING = spawnWords.form.reading;
  /** Start's word while the machine reads the folder it starts in. */
  const CHECKING = spawnWords.form.checkingFolder;
  const NOT_UPLOADED = spawnWords.form.notUploaded;
  let editor = $state<HTMLDivElement>();
  /**
   * A location set with Enter or "Use this folder": its popover closes and
   * the prompt takes the keys again, caret after what is already written.
   * Focus moves as the popover closes (`promptAfterClose`): while it is open
   * the focus stands in it. A popover closed any other way (Escape)
   * returns focus to its chip.
   */
  let promptNext = false;
  function backToPrompt() {
    promptNext = true;
    popover = null;
  }
  function promptAfterClose(): boolean {
    if (!(promptNext && editor)) {
      return false;
    }
    promptNext = false;
    focusPrompt();
    return true;
  }
  /**
   * The prompt, the form's first field, takes the keys, caret after what is
   * already written: a frame opened from a trigger starts the form here.
   * `typed`: what was typed before it could take them (platform/keys-ahead),
   * written in at the caret.
   */
  export function focusPrompt({ typed = "" }: { typed?: string } = {}): void {
    if (!editor) {
      return;
    }
    editor.focus({ preventScroll: true });
    const caret = document.createRange();
    caret.selectNodeContents(editor);
    caret.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(caret);
    if (typed) {
      caret.insertNode(document.createTextNode(typed));
      caret.collapse(false);
      selection?.removeAllRanges();
      selection?.addRange(caret);
      editor.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: typed,
        })
      );
    }
  }
  let submission = 0;
  let machineIds = $state<string[]>([]);
  /** Set once the operator picks machines themselves; stops the late-arrival adoption below. */
  let machinesTouched = $state(false);
  /** The machine the form last started a session on, read as it opens (spawnPrefs `rememberedMachine`). */
  let remembered = $state<string | null>(null);
  let cwd = $state("");
  /**
   * The folder the form was opened on (a session's or a folder's), or the
   * one picked in the project chip: the folder a move takes. Null when it
   * names none (opened from the project), and a move's Move from choice
   * picks it.
   */
  let namedFolder = $state<{ machineId: string; path: string } | null>(null);
  /** The checkout Move from picked, by place id. */
  let moveFromPick = $state<string>();
  let repo = $state<string>();
  let harness = $state<HarnessKind>(spawnPrefs.harness);
  let model = $state("");
  let effort = $state<EffortLevel | null>(null);
  /**
   * The mode picked in this form, or the one it was left on or started
   * with (kept picks, a parked start); null while neither, and the form
   * runs on the mode the person last started in ({@link lastMode}).
   */
  let modePick = $state<PermissionMode | null>(null);
  /** The mode was picked in the picker here, not carried into the form. */
  let pickedHere = $state(false);
  let projectId = $state<string>();
  let editing = $state(false);
  let spinOff = $state(false);
  /** Start it clean: no instruction context (core `SpawnPayload.clean`). Off by default. */
  let clean = $state(false);
  /** What the hub refused the form (an estimate, a cancel); "" otherwise. */
  let error = $state("");
  /**
   * Start was pressed: from then on the form says, live, what still holds
   * Start (`pressHold`). A hold is read from the form as it stands now, so
   * it goes the moment the person fixes it.
   */
  let pressed = $state(false);
  let unreadable = $state(false);
  /**
   * The estimate and the folder checks whose machine went away: said in
   * place, and asked again once it is back.
   */
  const waits = new MachineWait();
  /** A machine that did not answer the folder check in time, in its sentence; "" when none. */
  let unanswered = $state("");
  let missingMachines = $state<string[]>([]);
  let verifiedLocation = $state("");
  /**
   * A Start pressed while the machine was still reading the folder: the
   * location it was pressed for. The session starts the moment that check
   * lands (or the press is answered with its refusal), never a press lost.
   */
  let pressedFor = $state<string | null>(null);
  let popover = $state<
    "machines" | "project" | "location" | "lifetime" | "context" | null
  >(null);
  /**
   * The `/` menu: what a session of the picked harness opens with in the
   * picked folder on the first machine, asked of that machine
   * ({@link folderCommands}) and drawn as that session's composer draws its
   * own list. Empty until it answers.
   */
  let commands = $state<AvailableCommand[]>([]);
  /** Continue mode: who writes the summary. Reset on every open; never remembered. */
  let summarizerHarness = $state<HarnessKind>(spawnPrefs.harness);
  let summarizerModel = $state("");
  /**
   * Continue mode: what the new session opens on. `summary`: a summary, the
   * artifact index and the last turns. `asks`: the messages the session was
   * asked alone (the person's; a delegate's brief and its parent's
   * hand-offs), verbatim and in order; nothing is summarised. Reset on every
   * open.
   */
  let carry = $state<"summary" | "asks">("summary");
  /** Continue mode: the hub's sizing of what the continuation carries. */
  let estimate = $state<{
    /** How many of the person's messages a restart from them carries. */
    asks: number;
    liveContextTokens: number;
    summariseInputTokens: number;
    openingTokens: number;
  } | null>(null);
  /**
   * The parked start the form shows (spawn/parked): its stage while it
   * runs, its failure, the session it started. None for a form not started.
   */
  const showing = $derived(open ? parkedStart(spawning.shown) : undefined);
  /** A start runs: the form takes no input, and Start says its stage. */
  const busy = $derived(showing?.state === "running");
  /** What holds a pressed Start now, as the form stands; "" before a press. */
  const pressHold = $derived(pressed ? holdWords() : "");
  /** What the form says went wrong: its own hold, or the start's failure. */
  const failure = $derived(
    error || pressHold || (showing?.state === "failed" ? showing.error : "")
  );
  const machineId = $derived(machineIds[0] ?? "");
  const locationKey = $derived(JSON.stringify([machineIds, cwd.trim()]));
  const locationUnverified = $derived(
    Boolean(machineIds.length && cwd.trim()) && verifiedLocation !== locationKey
  );
  const machine = $derived(
    boardStore.machines.find((row) => row.machineId === machineId)
  );
  /**
   * The machine's repositories are asked for as the form opens: its gh
   * takes 1.7s to answer, and the location chip's popover, built at its
   * first press, finds them there (RepoPicker `readRepos`).
   */
  $effect(() => {
    if (open && machineId) {
      detach(readRepos(machineId), "repositories");
    }
  });
  /**
   * Whether the first machine is connected, as a value: every board publish
   * hands over a new `machine` row, and the location check below must run
   * again when the machine comes or goes, never because the board moved.
   */
  const machineOnline = $derived(machine?.status === "online");
  /** A harness not installed on the first machine, as it refuses it: the model rail's pane puts it on. */
  const harnessRefusal = $derived(
    machine && {
      blockOf: (kind: HarnessKind) => harnessBlockOf(machine, kind),
      machineId: machine.machineId,
      online: machineOnline,
    }
  );
  const offlineMachine = $derived(
    boardStore.machines.find(
      (row) => machineIds.includes(row.machineId) && row.status !== "online"
    )
  );
  const report = $derived(
    machine?.harnesses?.find((row) => row.harness === harness)
  );
  /**
   * The mode the person last started a session in, which the form opens
   * on: CawCo has no default mode of its own to set, so it is their last
   * choice, the hub's for this harness on the first machine (its
   * `chosen_modes`, written by every start from any device), else the last
   * start from this browser. None when neither: Start waits for a pick.
   */
  const lastMode = $derived(
    machine?.chosenModes?.[harness] ?? spawnPrefs.permissionMode
  );
  /** The mode the form carries: the person's pick here, else their last. */
  const carriedMode = $derived(modePick ?? lastMode);
  /**
   * The mode a start goes out on: the carried one, but Bypass in place of
   * Auto on a harness without it, as the machine reports it (core
   * `modeOn`), which the form says ({@link autoElsewhere}).
   */
  const permissionMode = $derived(
    carriedMode &&
      modeOn(
        carriedMode,
        report?.capabilities.permissionModes ??
          traitsOf(harness).permissionModes
      )
  );
  /**
   * Full Send came with the form (the last start's mode, or a failed
   * continuation's) rather than from a pick in it: the warning says where
   * it came from. A pick in the picker, confirmed there, clears it.
   */
  const fullSendCarried = $derived(
    permissionMode === "fullSend" && !pickedHere
  );
  /**
   * The harnesses the model rail lets through: with no machine chosen yet,
   * none is known to be missing, so none stands off saying "Not installed
   * on" a machine that isn't named.
   */
  const installedHarnesses = $derived(
    machine ? installedOn(machine) : [...HARNESSES]
  );
  /** What the harness switch offers on the first machine: a start can run on it there (harness-offer.svelte.ts). */
  const offer = $derived(harnessOffer(machine));
  /**
   * Where a session here would start, as the hub's placement preview says
   * (`/api/accounts/placement`): the account it would run on (a Claude
   * session's catalog is what the picker offers), and the model it was read
   * for as the session would start on it, in its own directory: pi's
   * `default` is what pi picks in that folder (its `.pi/settings.json`
   * included). The account chip names its provider by that model and nothing
   * else, so it never offers another provider's accounts than placement
   * places on. Null while unread and for no machine. A new answer replaces
   * the last only when it lands: until then the chip keeps what it showed.
   * Placement weighs every account's readings and bench, so it is asked again
   * whenever the hub's accounts view moves (`accountsStore.accounts` is replaced only
   * when it differs): Auto never names an account that has since run out.
   */
  /** How long a folder being typed rests before placement is asked about it, ms. */
  const PLACEMENT_SETTLE_MS = 250;
  let placement = $state<{
    preview: PlacementPreview;
    provider: AccountProvider | undefined;
  } | null>(null);
  /**
   * Why no session can start here, in the hub's words: no account of its
   * provider is signed in on the machine, or none of them is allowed. Start
   * waits on it.
   */
  let placementRefusal = $state<string | null>(null);
  /**
   * The Configure page that puts the refusal right, and where on it: the
   * harness's own CLI's ledger on Command-line tools; null when no page does.
   */
  let placementFix = $state<{
    href: string;
    slug: "accounts" | "cli-tools";
  } | null>(null);
  $effect(() => {
    const view = accountsStore.accounts;
    const named = prefilledAccount();
    const query = {
      harness,
      machineId,
      ...(named ? { account: named } : {}),
      ...(model ? { model } : {}),
      ...(workdir ? { cwd: workdir } : {}),
      ...(projectId ? { projectId } : {}),
    };
    if (!(machineId && view)) {
      placement = null;
      placementRefusal = null;
      placementFix = null;
      return;
    }
    let stale = false;
    // A folder being typed is asked about once it rests.
    const timer = setTimeout(() => {
      placementFor(query)
        .then((preview) => {
          if (!stale && preview) {
            placement = {
              preview,
              // The account placement picked names its provider: an
              // OpenCode model can bill to more than one (core
              // accountProvidersOf), and the first may have none here.
              provider:
                (accountsStore.accounts?.accounts ?? []).find(
                  (one) => one.id === preview.accountId
                )?.provider ?? providerOf(query.harness, preview.model),
            };
            placementRefusal = null;
            placementFix = null;
          }
        })
        .catch((cause: unknown) => {
          if (!stale) {
            placement = null;
            placementRefusal = failureWords(cause);
            const fix = cause instanceof PlacementRefused ? cause.fix : null;
            placementFix = fix && {
              slug: fix,
              href:
                fix === "cli-tools"
                  ? `/config/cli-tools#tool-${descriptorOf(query.harness).tool}`
                  : `/config/${fix}`,
            };
          }
        });
    }, PLACEMENT_SETTLE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });
  /** The account picked for this session alone; null: Auto, where placement puts it. */
  let account = $state<string | null>(null);
  $effect(() => {
    startForecast();
  });
  const placedAccount = $derived(
    account ?? placement?.preview.accountId ?? null
  );
  const offered = $derived(
    models.forHarness(
      harness,
      machineIds,
      traitsOf(harness).modelCatalog === "account" ? placedAccount : undefined
    )
  );
  /**
   * The account chip on the model section's heading, when two or more of the
   * session's provider's accounts are signed in on the chosen machine: Auto
   * with placement's reason, and each account with its rings and a key
   * line. Not on a continuation: it goes where placement puts it, or on
   * the account its offer prefilled ({@link prefilledAccount}). Not on a
   * fork either: it runs on its parent's account.
   */
  const accountTool = $derived.by((): AccountTool | null => {
    const provider = placement?.provider;
    if (!provider) {
      return null;
    }
    // The provider's accounts signed in on the chosen machine: those a
    // session there can run on.
    const signedIn = new Set(
      (accountsStore.accounts?.signins ?? [])
        .filter(
          (one) => one.machineId === machineId && one.state === "signed-in"
        )
        .map((one) => one.accountId)
    );
    const own = (accountsStore.accounts?.accounts ?? [])
      .filter((one) => one.provider === provider && signedIn.has(one.id))
      .sort((a, b) => a.order - b.order);
    if (continueFrom || forking || own.length < 2) {
      return null;
    }
    const { now } = usage;
    return {
      value: account,
      auto: {
        id: placement?.preview.accountId ?? null,
        why: placement?.preview.why ?? "",
      },
      onpick: (id) => {
        account = id;
      },
      options: own.map((one) => {
        const ring =
          usage.claude?.accounts.find((r) => r.id === one.id) ?? null;
        // Only Claude's accounts have rings here; another provider's says
        // nothing it can't read.
        let line: Part[] =
          provider === CLAUDE_PROVIDER ? [spawnWords.account.noReading] : [];
        if (ring?.state === "limit") {
          line = [
            spawnWords.account.atLimit,
            { strong: ring.backAt === null ? "" : fmt(ring.backAt - now) },
          ];
        } else if (one.neverBackup) {
          line = [spawnWords.account.neverBackup];
        } else if (ring?.binds) {
          // The window that binds it now, whichever it has: a verified
          // Ultra account's is its week.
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
          name: accountNameAmong(one, accountsStore.accounts?.accounts ?? []),
          nick: one.label,
          email: one.email,
          color: markColour(accountMark(one.hue)),
          ring,
          line,
          disabled: ring?.state === "limit",
        };
      }),
    };
  });
  const entries = $derived(
    deriveModelEntries(offered, {
      lastSpawnAt: lastSpawnAt(harness),
      lastUsedAt: Object.fromEntries(
        offered.flatMap((row) => {
          const id = modelRun(row);
          const used = lastUsedAt(harness, id);
          return used ? [[id, used]] : [];
        })
      ),
    })
  );
  const selected = $derived(
    entries.find((row) => row.id === model) ??
      (model ? undefined : entries.find((row) => row.isDefault))
  );
  const stops = $derived(
    EFFORT_OPTIONS.map((stop) => ({
      ...stop,
      reachable:
        report?.capabilities.effort === true &&
        (selected?.effort.includes(stop.value) ?? false),
    }))
  );
  const efforts = $derived(
    stops.filter((stop) => stop.reachable).map((stop) => stop.value)
  );
  /**
   * What the slider shows while `effort` is untouched (`null`, omitted from
   * the payload): the level the model ran at on its account when nobody chose
   * one, once a session has said it; until then no level, which reads
   * "Default".
   */
  const effortShown = $derived.by(
    (): EffortLevel | null => effort ?? selected?.defaultEffort ?? null
  );
  /** A harness that reports no permission modes (pi) has none to pick, so no control shows and none is sent. */
  const modeless = $derived(report?.capabilities.permissionModes.length === 0);
  /** The carried Auto stands as Bypass here: said once, beside Start. */
  const autoElsewhere = $derived(
    !modeless && carriedMode === "auto" && permissionMode !== "auto"
  );
  const modes = $derived(
    modeless
      ? []
      : permissionModesFor(harness).map((mode) => {
          const refused = machineId
            ? modeRefusal(
                machine?.hostname ?? machineId,
                harness,
                mode.value,
                report
              )
            : null;
          return {
            value: mode.value,
            disabled: refused !== null,
            reason: refused ?? undefined,
          };
        })
  );
  /**
   * Why the form's mode can't go out on the chosen machine ({@link
   * modeRefusal}). The mode is never swapped for another: Start waits until
   * the machine reports its harness, or the person picks a mode it takes.
   */
  const modeRefused = $derived(
    machineId && !modeless && permissionMode !== null
      ? modeRefusal(
          machine?.hostname ?? machineId,
          harness,
          permissionMode,
          report
        )
      : null
  );
  const workdir = $derived(
    repo === undefined
      ? cwd.trim()
      : `${cwd.trim().replace(/\/+$/u, "")}/${repoLeaf(repo)}`
  );
  const project = $derived(
    projectsStore.projects.find((row) => row.id === projectId)
  );
  /** A fork its source had no mode for (spawn/new-session `startFork`): Start forks it. Never on a continuation. */
  const forking = $derived(continueFrom ? undefined : prefill?.fork);
  /**
   * The project of the session being continued: the hub starts the new
   * session in it whatever the form says, so it is named, not picked. Null
   * when the source has none, and the picker chooses one.
   */
  const sourceProject = $derived.by(() => {
    const id = continueFrom
      ? boardStore.instanceIndex.byId.get(continueFrom.instanceId)?.projectId
      : undefined;
    return id ? projectsStore.project(id) : null;
  });
  const locked = $derived(
    Boolean(
      (prefill?.machineId ||
        prefill?.cwd ||
        prefill?.projectId ||
        projectId ||
        continueFrom) &&
      !editing
    ) && repo === undefined
  );
  /** The project's checkouts: each a folder a move can take. */
  const checkouts = $derived(
    project?.places.filter((place) => place.kind === "checkout") ?? []
  );
  /** The checkout the folder the form names is, or holds. */
  const namedPlace = $derived(
    namedFolder
      ? checkouts.find(
          (place) =>
            place.machineId === namedFolder?.machineId &&
            (namedFolder.path === place.path ||
              namedFolder.path.startsWith(`${place.path}/`))
        )
      : undefined
  );
  /**
   * A project's folder moves to the machine first (Projects §5.1; the
   * design's §1b): a project is chosen, one machine, and the folder the form
   * names is on another machine; the hub's estimate says when that machine
   * has its repository already. Naming none, the project moves only to a
   * machine with no checkout of it. A continuation and a repository's clone
   * never move.
   */
  const moveTo = $derived.by(() => {
    const [target] = machineIds;
    if (
      !(project && target) ||
      machineIds.length !== 1 ||
      continueFrom ||
      repo !== undefined
    ) {
      return null;
    }
    const away = namedPlace
      ? namedPlace.machineId !== target
      : !checkoutOn(project, target);
    return away ? target : null;
  });
  /** Move from's folders: offered when the form names none and the project has several. */
  const moveFromChoice = $derived(
    moveTo && !namedPlace && checkouts.length > 1 ? checkouts : []
  );
  /** The checkout a move takes: the folder named, else Move from's pick, else the project's primary. */
  const moveFrom = $derived(
    namedPlace ??
      checkouts.find((place) => place.id === moveFromPick) ??
      (project ? checkoutOf(project) : undefined)
  );
  /** A folder there the person typed instead of the hub's (the destination was taken). */
  let moveAt = $state<string>();
  /** The destination's chip was unlocked to type another folder. */
  let moveEditing = $state(false);
  /** The machines a move reads from and to, online or not: a change reads it again. */
  const moveMachinesOnline = $derived(
    project && moveTo
      ? [moveTo, moveFrom?.machineId ?? ""].map(
          (id) =>
            boardStore.machines.find((row) => row.machineId === id)?.status ===
            "online"
        )
      : []
  );
  /** What the estimate below is asked about: the project, the folder it takes, the machine, the folder there. */
  const moveFor = $derived(
    project && moveTo && moveFrom
      ? JSON.stringify([
          project.id,
          moveFrom.id,
          moveTo,
          moveAt ?? "",
          moveMachinesOnline,
        ])
      : ""
  );
  /** The hub's estimate of the move, or why it couldn't read one, for what `moveFor` names. */
  let moveRead = $state<{
    for: string;
    estimate?: MoveEstimate;
    error?: string;
  } | null>(null);
  const moveAnswer = $derived(moveRead?.for === moveFor ? moveRead : null);
  const moveEstimated = $derived(moveAnswer?.estimate);
  /** A move is needed and can run: Start says "Move & start". */
  const moving = $derived(
    Boolean(
      moveTo &&
      moveEstimated?.needed &&
      !moveEstimated.refused &&
      moveEstimated.ask
    )
  );
  /** The folder there is already a clone of the project: Start starts in it. */
  const movedAlready = $derived(
    Boolean(moveTo && moveEstimated && !moveEstimated.needed)
  );
  /**
   * Step 2 (the owner's revision of C): "Move & start" morphs the form to
   * what moving does and its yes; Back returns to the form as it was.
   */
  let moveStep = $state(false);
  $effect(() => {
    if (!moving) {
      moveStep = false;
    }
  });
  $effect(() => {
    track(moveTo);
    untrack(() => {
      moveAt = undefined;
      moveEditing = false;
    });
  });
  $effect(() => {
    const key = moveFor;
    const id = project?.id;
    const target = moveTo;
    const from = moveFrom?.id;
    if (
      !(open && key && id && target && from) ||
      connectionStore.hub !== "connected"
    ) {
      return;
    }
    if (untrack(() => moveRead?.for === key)) {
      return;
    }
    const at = untrack(() => moveAt);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      moveEstimate(id, target, { from, path: at }, controller.signal).then(
        (read) => {
          moveRead = { for: key, estimate: read };
        },
        (cause: unknown) => {
          if (!controller.signal.aborted) {
            moveRead = {
              for: key,
              error: failureWords(cause),
            };
          }
        }
      );
    }, PLACEMENT_SETTLE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort(LET_GO);
    };
  });
  /** A machine's home as `~`, as the chips say a folder. */
  const tilde = (path: string): string => path.replace(HOME, "~");
  /** Where the project goes on the machine: the folder typed, the hub's, or its default until read. */
  const moveDestination = $derived(
    moveAt ??
      (moveEstimated?.display ||
        `~/${cwd.trim().split("/").filter(Boolean).pop() ?? ""}`)
  );
  /** Bytes a clone of the project fetches, large files too, once any estimate of it is read. */
  const moveBytes = $derived(
    project && moveRead?.estimate?.needed && moveRead.for.includes(project.id)
      ? moveRead.estimate.bytes + moveRead.estimate.lfsBytes
      : undefined
  );
  const HUES = [
    "var(--color-label-orange)",
    "var(--color-label-yellow)",
    "var(--color-label-cyan)",
    "var(--color-label-orange)",
  ];
  const loadLabel = (online: boolean, running: number) => {
    if (!online) {
      return spawnWords.machines.offline;
    }
    return running === 0
      ? spawnWords.machines.idle
      : spawnWords.machines.running(running);
  };
  const machineItems = $derived<MachineItem[]>(
    boardStore.machines.map((row, i) => {
      const online = row.status === "online";
      const running = boardStore.liveOn(row.machineId).length;
      // With a project chosen, each row says where it is there, or that
      // Start clones it there first (design §1b).
      const place = project ? checkoutOn(project, row.machineId) : undefined;
      let moves: string | undefined;
      if (project && !place) {
        moves =
          moveBytes === undefined
            ? spawnWords.machines.willClone
            : spawnWords.machines.willCloneSized(sizeWords(moveBytes));
      }
      return {
        id: row.machineId,
        name: row.hostname,
        os: row.os,
        icon: machineIcon(row.os),
        online,
        load: loadLabel(online, running),
        hue: machineHue(i, online),
        place: place ? tilde(place.path) : moves,
      };
    })
  );
  /**
   * A project is offered on every chosen machine where it has a checkout,
   * as the folder it is there: the first chosen machine that has one, its
   * primary place first.
   */
  /**
   * With no machine chosen yet, every project is offered on every machine
   * the hub knows where it has a checkout, one row each, named for its
   * machine: picking one picks both (`pickProject`). Nothing is chosen
   * without a press.
   */
  /** A project offered where it has a checkout, and the machine named when every machine's are listed. */
  interface Offered {
    machine: string | undefined;
    place: NonNullable<ReturnType<typeof checkoutOn>>;
    row: (typeof projectsStore.projects)[number];
  }
  const projectItems = $derived<ProjectItem[]>(
    projectsStore.projects
      .flatMap((row): Offered[] => {
        if (machineIds.length === 0) {
          return boardStore.machines.flatMap((one) => {
            const place = checkoutOn(row, one.machineId);
            return place ? [{ row, place, machine: one.hostname }] : [];
          });
        }
        const place = machineIds
          .map((id) => checkoutOn(row, id))
          .find((found) => found !== undefined);
        return place ? [{ row, place, machine: undefined }] : [];
      })
      .map(({ row, place, machine: on }, i) => ({
        id: row.id,
        machineId: place.machineId,
        ...(on ? { machine: on } : {}),
        name: row.name,
        path: place.path,
        hue: HUES[(i + 3) % 5],
      }))
      // The chosen project stays chosen on a machine it moves to, where it goes.
      .concat(
        project && moveTo && !checkoutOn(project, moveTo)
          ? [
              {
                id: project.id,
                machineId: moveTo,
                name: project.name,
                path: moveDestination,
                hue: HUES[3],
              },
            ]
          : []
      )
  );
  /**
   * The machines where the folder is missing and is a project checkout's
   * that has stood there: a start there is refused, never made again (hub
   * launches.ts `placeHolding`), where any other missing folder is made.
   */
  const goneMachines = $derived(
    missingMachines.filter((id) => {
      const row = boardStore.machines.find((one) => one.machineId === id);
      try {
        const path = machinePath(row?.home, cwd, row?.hostname ?? id);
        return foundCheckoutAt(projectsStore.projects, id, path) !== undefined;
      } catch {
        return false;
      }
    })
  );
  const locationReading = $derived.by(() => {
    if (offlineMachine) {
      return spawnWords.form.machineOffline(offlineMachine.hostname);
    }
    if (unreadable) {
      return spawnWords.form.dirUnreadable(machine?.hostname ?? machineId);
    }
    if (unanswered) {
      return unanswered;
    }
    // A folder check whose machine went away waits for it, and says so here.
    const away = machineIds
      .map((id) => waits.away(`location:${id}`))
      .find((one) => one !== null);
    if (away) {
      return awayWords(away, Date.now());
    }
    const named = (ids: readonly string[]) =>
      ids
        .map(
          (id) =>
            boardStore.machines.find((row) => row.machineId === id)?.hostname ??
            id
        )
        .join(", ");
    if (!locationUnverified && goneMachines.length) {
      return spawnWords.form.placeMissing(named(goneMachines));
    }
    if (!locationUnverified && missingMachines.length) {
      return spawnWords.form.folderMissing(named(missingMachines));
    }
    return "";
  });
  /**
   * A move's reading (design §1b, §1c): what Move & start does first and how
   * much it fetches, or the hub's reason it can't move.
   */
  const moveReading = $derived.by(() => {
    if (!(project && moveTo)) {
      return "";
    }
    if (moveAnswer?.error) {
      return moveAnswer.error;
    }
    if (!moveEstimated) {
      return READING;
    }
    if (moveEstimated.refused) {
      return moveEstimated.refused;
    }
    if (!moveEstimated.needed) {
      return "";
    }
    const there =
      boardStore.machines.find((row) => row.machineId === moveTo)?.hostname ??
      moveTo;
    const from = moveFrom?.machineId;
    const source =
      boardStore.machines.find((row) => row.machineId === from)?.hostname ??
      from;
    // One size, history and large files together: step 2 splits them.
    const { bytes, lfsBytes, uncommittedFiles } = moveEstimated;
    const size =
      bytes + lfsBytes > 0 ? ` (${sizeWords(bytes + lfsBytes)})` : "";
    const work =
      uncommittedFiles > 0 ? spawnWords.form.moveWork(source ?? "") : "";
    // A project of several folders names the one it moves.
    const what =
      checkouts.length > 1 && moveFrom ? tilde(moveFrom.path) : project.name;
    return spawnWords.form.moveReading(what, there, work, size);
  });
  const reading = $derived.by(() => {
    if (connectionStore.hub !== "connected") {
      return spawnWords.form.hubUnreachable;
    }
    if (moveTo) {
      return failure || moveReading;
    }
    return failure || locationReading || (locationUnverified ? READING : "");
  });
  const locationInformational = $derived(
    moveTo
      ? !(failure || moveAnswer?.error || moveEstimated?.refused)
      : Boolean(
          !(
            failure ||
            locationUnverified ||
            unreadable ||
            unanswered ||
            offlineMachine
          ) &&
          missingMachines.length &&
          goneMachines.length === 0 &&
          connectionStore.hub === "connected"
        )
  );
  const summarizerEntries = $derived(
    deriveModelEntries(models.forHarness(summarizerHarness, machineIds), {
      lastSpawnAt: lastSpawnAt(summarizerHarness),
      lastUsedAt: {},
    })
  );
  const summarizerSelected = $derived(
    summarizerEntries.find((row) => row.id === summarizerModel) ??
      (summarizerModel
        ? undefined
        : summarizerEntries.find((row) => row.isDefault))
  );
  /** Why a model cannot summarise this session: it would not fit what it reads. */
  const summarizerRefusal = (entry: ModelEntry) =>
    estimate?.summariseInputTokens
      ? contextFitRefusal(
          entry.contextWindow,
          estimate.summariseInputTokens + SUMMARISER_OUTPUT_RESERVE_TOKENS
        )
      : undefined;
  /** Why a model cannot continue this session: its opening would leave no room. */
  const targetRefusal = (entry: ModelEntry) =>
    estimate
      ? contextFitRefusal(
          entry.contextWindow,
          estimate.openingTokens + TARGET_HEADROOM_TOKENS
        )
      : undefined;
  const tokens = (count: number) =>
    count < 1000 ? String(count) : `${Math.round(count / 1000)}k`;
  const continueBlocked = $derived(
    Boolean(continueFrom) &&
      (!(estimate && selected) ||
        Boolean(targetRefusal(selected)) ||
        (carry === "summary" &&
          estimate.summariseInputTokens > 0 &&
          (!summarizerSelected ||
            Boolean(summarizerRefusal(summarizerSelected)))))
  );
  /** The line over the pickers: what the continuation carries, sized. */
  const sizing = $derived.by(() => {
    if (!estimate) {
      return spawnWords.form.readingContext;
    }
    if (carry === "asks") {
      return `${spawnWords.currentContext} ${tokens(estimate.liveContextTokens)} → ${spawnWords.form.yourMessages(estimate.asks)}, ${tokens(estimate.openingTokens)}`;
    }
    return `${spawnWords.currentContext} ${tokens(estimate.liveContextTokens)} → ${tokens(estimate.summariseInputTokens)} ${spawnWords.form.toSummarise}`;
  });
  /** Continue mode: the other start, sized afresh by the hub. */
  function chooseCarry(value: "summary" | "asks") {
    if (value === carry || !continueFrom) {
      return;
    }
    carry = value;
    estimate = null;
    loadEstimate(continueFrom.instanceId, submission);
  }
  /** A harness with modes and none picked: Start waits for the person's pick. */
  const modeUnchosen = $derived(!modeless && permissionMode === null);
  /** The last start failed: the footer shows no check. */
  const startFailed = $derived(failure !== "");
  /** The line under the chips says why Start can't go: it stays on step 2 too. */
  const readingSaysWhy = $derived(
    connectionStore.hub !== "connected" || failure !== ""
  );
  /** A clean start its harness can't make (core `cleanStartRefusal`); null when it can, or none is asked. */
  const cleanRefused = $derived(
    clean && !(forking || continueFrom)
      ? (cleanStartRefusal(harness) ?? null)
      : null
  );
  const cantStart = $derived(
    firstMessage.uploading ||
      cleanRefused !== null ||
      continueBlocked ||
      placementRefusal !== null ||
      modeRefused !== null ||
      modeUnchosen ||
      connectionStore.hub !== "connected" ||
      machineIds.length === 0 ||
      Boolean(offlineMachine) ||
      unreadable ||
      (repo !== undefined && !isGitUrl(repo)) ||
      (moveTo !== null && !(moving || movedAlready))
  );
  /**
   * Why Start is held, said beside it, for the holds nothing else on the
   * form says: the reading line says the hub, the folder and a move; the
   * notices beside Start say placement and a refused mode; the model
   * pickers say a continuation that won't fit. "" when Start can go, or
   * when the reading line already says these same words (a press's
   * `validate`).
   */
  const startHeld = $derived.by(() => {
    let held = "";
    if (machineIds.length === 0) {
      held = spawnWords.held.machine;
    } else if (modeUnchosen) {
      held = spawnWords.held.mode;
    } else if (repo !== undefined && !isGitUrl(repo)) {
      held = spawnWords.held.repo;
    } else if (firstMessage.uploading) {
      held = spawnWords.held.uploading;
    } else if (cleanRefused) {
      held = cleanRefused;
    }
    return held === failure ? "" : held;
  });
  /** The source as the prompt's opening chip; a session title is often its first prompt, so the chip truncates it. */
  const sourceChip = $derived<LeadChip | undefined>(
    continueFrom && {
      key: "continue-source",
      harness: continueFrom.harness,
      label: continueFrom.title,
      title: continueFrom.title,
    }
  );
  /** What Start says while its press waits: on the folder check, then the start's own stage (spawn/parked). */
  const busyLabel = $derived(
    pressedFor === null
      ? showing?.stage || continuationStageWords.starting
      : CHECKING
  );
  const startLabel = $derived.by(() => {
    if (continueFrom) {
      return spawnWords.form.continue;
    }
    if (forking) {
      return spawnWords.form.fork;
    }
    if (moving) {
      return moveStep ? spawnWords.moveIt : spawnWords.moveAndStart;
    }
    return machineIds.length > 1
      ? spawnWords.form.startMany(machineIds.length)
      : spawnWords.startSession;
  });
  function chooseHarness(value: HarnessKind) {
    harness = value;
    model = "";
    effort = null;
    account = null;
  }
  let lastMachine = "";
  $effect(() => {
    const id = machineId;
    const runnable = offer.offered;
    if (id === lastMachine) {
      return;
    }
    lastMachine = id;
    untrack(() => {
      const [first] = runnable;
      if (first && !runnable.includes(harness)) {
        chooseHarness(first);
      }
    });
  });
  $effect(() => {
    if (
      effort &&
      !stops.some((stop) => stop.reachable && stop.value === effort)
    ) {
      effort = null;
    }
  });
  /**
   * The form starts in Full Send: chosen, and offered on this machine. It is
   * never started silently: a warning stands in the form while it is chosen.
   */
  const fullSendWarning = $derived(
    permissionMode === "fullSend" &&
      modes.some((mode) => mode.value === "fullSend" && !mode.disabled)
      ? fullSendCopy(harness)?.warning
      : undefined
  );
  /** The harness the form opens on: a fork's own (it goes on in its conversation's), else the last start's. */
  function openingHarness(): HarnessKind {
    return (
      continueFrom?.target?.harness ??
      prefill?.fork?.harness ??
      spawnPrefs.harness
    );
  }
  /**
   * The account a continuation prefilled with its target goes on (a ChatGPT
   * session continued on the person's API key), while the harness and model
   * are still the ones it prefilled: another pick is placed as any start is.
   */
  function prefilledAccount(): string | undefined {
    const target = continueFrom?.target;
    return target && harness === target.harness && model === target.model
      ? target.account
      : undefined;
  }
  /** What the form was opened with, as its kept picks name it: they are read back only for the same. */
  function openingKey(): string {
    return JSON.stringify({
      prefill: placeOf(prefill) ?? null,
      continueFrom: continueFrom ?? null,
    });
  }
  /** The picks the form was left on, when it is opened again with the same: a reload, a dismissal. */
  function keptPicks(): KeptPicks | null {
    const kept = readJson(
      FORM_KEY,
      KeptPicksSchema.nullable(),
      null,
      "session"
    );
    return kept?.opening === openingKey() ? kept : null;
  }
  /**
   * Step 2 stood when the form was left: it stands again once the move's
   * estimate is read again (`moving`).
   */
  let stepWanted = false;
  $effect(() => {
    if (moving && stepWanted) {
      stepWanted = false;
      moveStep = true;
    }
  });
  /** The form as it was left, or as a start was submitted with: its picks over what it opened with. */
  function applyPicks(kept: SessionDraft): void {
    ({ repo, projectId, harness, effort } = kept);
    moveFromPick = kept.moveFrom;
    modePick = kept.permissionMode;
    pickedHere = false;
    ({ harness: summarizerHarness, model: summarizerModel } = kept.summarizer);
    carry = kept.asks ? "asks" : "summary";
    const [openedOn] = machineIds;
    const openedIn = cwd;
    machineIds = [...kept.machineIds];
    machinesTouched = true;
    cwd = kept.baseCwd;
    model = kept.usedModel;
    account = kept.account ?? null;
    spinOff = kept.scratch !== undefined;
    clean = kept.clean === true;
    editing = kept.baseCwd !== openedIn || kept.machineIds[0] !== openedOn;
    lastMachine = kept.machineIds[0] ?? "";
  }
  $effect(() => {
    track(spawning.opening);
    if (!open) {
      return;
    }
    untrack(() => {
      // A project's own checkout is adopted once the board lists the
      // project (the machine it opens on, below): a page just loaded opens
      // the form before the socket has brought the projects.
      projectId = prefill?.projectId;
      const first = continueFrom?.machineId || prefill?.machineId || "";
      machineIds = first ? [first] : [];
      machinesTouched = false;
      remembered = rememberedMachine();
      cwd = continueFrom?.cwd || prefill?.cwd || "";
      namedFolder =
        prefill?.machineId && prefill.cwd
          ? { machineId: prefill.machineId, path: prefill.cwd }
          : null;
      moveFromPick = undefined;
      harness = openingHarness();
      modePick = null;
      pickedHere = false;
      summarizerHarness = spawnPrefs.harness;
      summarizerModel = "";
      carry = "summary";
      estimate = null;
      model = continueFrom?.target?.model ?? "";
      effort = null;
      account = null;
      repo = undefined;
      editing = false;
      spinOff = Boolean(prefill?.spinOff);
      clean = false;
      error = "";
      pressed = false;
      popover = null;
      verifiedLocation = "";
      moveRead = null;
      moveStep = false;
      stepWanted = false;
      moveAt = undefined;
      moveEditing = false;
      // A parked start opens on what it was started with (its prompt read
      // back from the draft store, `keptDraft`); a form left as it was, on
      // what it was left on.
      const shown = parkedStart(spawning.shown);
      const kept = shown ? null : keptPicks();
      if (shown) {
        applyPicks(shown.draft);
      } else if (kept) {
        applyPicks(kept.picks);
        stepWanted = kept.step;
      } else if (prefill?.prompt) {
        // A refused send picked up here: its words and what rode them are
        // the first prompt (the kept draft, read back after, yields to it).
        firstMessage.restore(prefill.prompt.text, prefill.prompt.extras);
      }
      if (continueFrom) {
        loadEstimate(continueFrom.instanceId, submission);
      }
    });
    return () => {
      submission += 1;
    };
  });
  /**
   * The form's picks, kept as they change: under the tab's own key while
   * it is on no start (a reload and a dismissal open it on them again), on
   * a failed start it shows while it is (its Reopen opens on them).
   */
  $effect(() => {
    if (!open) {
      return;
    }
    const now = picks();
    const step = moveStep;
    const { shown } = spawning;
    untrack(() => {
      if (shown) {
        keepDraftOf(shown, { ...now, prompt: firstMessage.text });
        return;
      }
      writeJson(
        FORM_KEY,
        { opening: openingKey(), picks: now, step } satisfies KeptPicks,
        "session"
      );
    });
  });
  // The start the form shows has started: the form leaves for its session.
  $effect(() => {
    const shown = showing;
    if (shown?.state === "started" && shown.target) {
      untrack(() => exitTo(shown));
    }
  });
  // With no machine named, the form opens on its project's checkout, once the
  // board lists the project, its folder with it; with no project, on the
  // machine it last started a session on, once the fleet lists it. Both
  // arrive over the websocket, so the form can open before they do. With
  // neither, or one the fleet no longer has, no machine is chosen until the
  // operator picks one.
  $effect(() => {
    if (!open || machinesTouched || machineIds.length) {
      return;
    }
    if (projectId) {
      const place = project ? checkoutOf(project) : undefined;
      if (place) {
        untrack(() => {
          machineIds = [place.machineId];
          cwd ||= place.path;
        });
      }
      return;
    }
    const id = remembered;
    if (
      id !== null &&
      boardStore.machines.some((row) => row.machineId === id)
    ) {
      untrack(() => {
        machineIds = [id];
      });
    }
  });
  /**
   * What continuing `instanceId` would carry, sized by the hub, and the claude
   * windows the pickers size models by. The source is only read.
   */
  async function loadEstimate(instanceId: string, request: number) {
    const asked = carry;
    const current = () => request === submission && asked === carry;
    try {
      const [sized] = await Promise.all([
        waits.run(
          "estimate",
          async () =>
            await hubData(
              hub.api.instances({ id: instanceId }).continue.get({
                query: asked === "asks" ? { asks: true } : {},
              }),
              (refused) => awayOf(refused) ?? hubRefusal(refused)
            )
        ),
        loadModelWindows(),
      ]);
      if (current()) {
        estimate = sized;
      }
    } catch (cause) {
      if (current()) {
        error = failureWords(cause);
      }
    }
  }
  $effect(() => {
    const ask = {
      machineId,
      harness,
      cwd: cwd.trim(),
      account: traitsOf(harness).accountDir ? placedAccount : null,
      model,
    };
    commands = [];
    if (
      !(open && machineOnline && ask.cwd) ||
      verifiedLocation !== locationKey ||
      missingMachines.includes(ask.machineId)
    ) {
      return;
    }
    let stale = false;
    folderCommands(ask).then(
      (listed) => {
        if (!stale) {
          commands = listed;
        }
      },
      (cause: unknown) => {
        // The menu offers nothing, as a session's composer does when its
        // session did not list its commands.
        console.warn(`[cawco] the commands of ${ask.cwd}:`, cause);
      }
    );
    return () => {
      stale = true;
    };
  });
  $effect(() => {
    const ids = machineIds;
    const path = cwd.trim();
    const key = locationKey;
    if (verifiedLocation === key) {
      return;
    }
    verifiedLocation = "";
    unreadable = false;
    unanswered = "";
    missingMachines = [];
    // A project moving there goes where the hub's estimate says, which
    // reads that folder itself: this one is the project's on its source.
    if (moveTo) {
      verifiedLocation = key;
      return;
    }
    if (!(open && ids.length && path && machineOnline)) {
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      Promise.all(
        ids.map(async (id) => ({ id, read: await inspectLocation(id, path) }))
      )
        .then((reads) => {
          if (stale) {
            return;
          }
          const quiet = reads
            .map(({ id, read }) => quietOn(id, read))
            .find(Boolean);
          if (quiet) {
            // Not verified: a press waits on nothing, and says this.
            unanswered = quiet;
            return;
          }
          missingMachines = reads
            .filter(({ read }) => read.kind === "answered" && read.value)
            .map(({ id }) => id);
          verifiedLocation = key;
        })
        .catch(() => {
          if (!stale) {
            unreadable = true;
          }
        });
    }, LOCATION_SETTLE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });
  /**
   * Why a fork can't go as the form stands: it branches its conversation
   * where that conversation is, so on its machine alone, in its folder and
   * on its harness. "" when it can.
   */
  function forkHeld(): string {
    if (
      !forking ||
      (machineIds.length === 1 &&
        machineIds[0] === forking.machineId &&
        cwd.trim() === forking.cwd &&
        harness === forking.harness &&
        repo === undefined)
    ) {
      return "";
    }
    const where =
      boardStore.machines.find((row) => row.machineId === forking.machineId)
        ?.hostname ?? forking.machineId;
    return spawnWords.form.forkWhere(
      forking.harness,
      where,
      tilde(forking.cwd)
    );
  }
  function validate() {
    const held = forkHeld();
    if (held) {
      return held;
    }
    if (!machineIds.length) {
      return spawnWords.held.machine;
    }
    if (repo !== undefined && !isGitUrl(repo)) {
      return spawnWords.held.repo;
    }
    if (!cwd.trim()) {
      return spawnWords.form.enterDirectory;
    }
    if (unreadable || offlineMachine || goneMachines.length) {
      return locationReading;
    }
    return "";
  }
  /**
   * What holds Start before anything is sent, saying why: a file still on
   * its way or one the hub never got (as a session's Send is held, in the
   * same words), or a form that doesn't hold (`validate`).
   */
  function holdWords() {
    if (firstMessage.uploading) {
      return STILL_UPLOADING;
    }
    if (firstMessage.unready) {
      return NOT_UPLOADED;
    }
    return validate();
  }
  // The press held for the folder check, played once the check has landed:
  // `start` then goes, or says the check's refusal. A press for a location
  // edited since is the old form's, and goes with it.
  $effect(() => {
    const held = pressedFor;
    if (held === null) {
      return;
    }
    if (held !== locationKey) {
      pressedFor = null;
      return;
    }
    if (locationUnverified && !unreadable && !unanswered && !offlineMachine) {
      return;
    }
    pressedFor = null;
    untrack(start);
  });
  /**
   * ×, Esc, a press outside: the form closes and drops nothing. Its prompt
   * and picks are kept for the next opening; a start it shows goes on as
   * its own row (spawn/parked), and a press the folder check was holding
   * goes now, as that start. Returns the start it parked, for its frame to
   * travel into its row; null when it parked none.
   */
  export function close(): string | null {
    submission += 1;
    if (pressedFor !== null && !busy) {
      pressedFor = null;
      detach(start(true), "start");
    }
    pressedFor = null;
    const left = spawning.shown;
    onclose();
    return left;
  }
  /**
   * Cancel: the form is done with, and what it holds goes with it: its
   * prompt, its picks, and a failed start it shows. A start still running
   * is the hub's to stop (`cancelContinue`).
   */
  function cancel(): void {
    submission += 1;
    pressedFor = null;
    const { shown } = spawning;
    firstMessage.text = "";
    firstMessage.dropAttachments();
    keptDraft.discard();
    unstore("session", FORM_KEY);
    if (shown) {
      dropStart(shown);
    }
    onclose();
  }
  /** Cancel while a continuation runs: the hub stops it, and the form closes. */
  async function cancelContinue() {
    const job = showing?.job;
    if (!job) {
      return;
    }
    try {
      await cancelContinuation(job);
      cancel();
    } catch (cause) {
      error = failureWords(cause);
    }
  }
  function toggleMachine(id: string) {
    machinesTouched = true;
    machineIds = machineIds.includes(id)
      ? machineIds.filter((row) => row !== id)
      : [...machineIds, id];
    // One machine without the project keeps it: it moves there (design §1b).
    // Several, and none has it, start no project.
    if (
      project &&
      machineIds.length !== 1 &&
      !machineIds.some((chosen) => placedOn(project, chosen))
    ) {
      projectId = undefined;
    }
    editing = true;
  }
  function pickProject(row: ProjectItem) {
    projectId = row.id;
    if (!machineIds.includes(row.machineId)) {
      machineIds = [row.machineId, ...machineIds];
    }
    cwd = row.path;
    namedFolder = { machineId: row.machineId, path: row.path };
    moveFromPick = undefined;
    repo = undefined;
    editing = false;
    popover = null;
  }
  function clearProject() {
    projectId = undefined;
    cwd = "";
    namedFolder = null;
    moveFromPick = undefined;
    editing = true;
    popover = null;
  }
  async function createFromChip(draft: { name: string; path: string }) {
    const created = await projectAtFolder({
      machineId,
      cwd: draft.path,
      name: draft.name,
    });
    // The folder asked about, which may have joined a project whose primary
    // place is on another machine.
    pickProject({
      id: created.id,
      machineId: created.place.machineId,
      name: created.name,
      path: created.place.path,
      hue: HUES[0],
    });
  }
  function menuItems(type: "@" | "/", query: string): MenuItem[] {
    const q = query.toLowerCase();
    const hit = (text: string) => !q || text.toLowerCase().includes(q);
    if (type === "@") {
      return [
        ...machineItems
          .filter((row) => row.online && hit(row.name))
          .map((row) => ({
            key: `machine:${row.id}`,
            label: row.name,
            kind: spawnWords.form.kinds.machine,
            icon: row.icon,
            hue: row.hue,
            serial: `@${row.name}`,
            apply: () => {
              if (!machineIds.includes(row.id)) {
                machineIds = [...machineIds, row.id];
              }
            },
          })),
        ...projectItems
          .filter((row) => hit(row.name))
          .map((row) => ({
            key: `project:${row.id}:${row.machineId}`,
            label: row.name,
            kind: spawnWords.form.kinds.project,
            icon: Files,
            hue: row.hue,
            serial: `@${row.name}`,
            apply: () => pickProject(row),
          })),
      ];
    }
    return [
      ...commands
        .filter((command) => hit(command.name))
        .map((command, i) => ({
          key: `command:${command.name}`,
          label: `/${command.name}`,
          // Its family as the composer files it: a skill, else the plugin or
          // MCP server it came from, else a command.
          kind:
            command.type === "skill"
              ? spawnWords.form.kinds.skill
              : (command.source ?? spawnWords.form.kinds.command),
          icon: command.type === "skill" ? Stars : Terminal,
          hue: HUES[i % 5],
          serial: `/${command.name}`,
          apply: () => {
            // A command chip only changes the prompt text.
          },
        })),
    ];
  }
  /** Whether the folder is missing on `id`; `unanswered` when its machine did not say in time. */
  async function inspectLocation(
    id: string,
    path: string
  ): Promise<Bounded<boolean>> {
    const [, missing] = await Promise.all([
      waits.run(`location:${id}`, () => inspectMachine(id, path)),
      machineFs(id, "list", path).then(
        (read): Bounded<boolean> => {
          switch (read.kind) {
            case "answered":
              return { kind: "answered", value: false };
            case "unanswered":
              return read;
            default:
              unhandled("read", read);
          }
        },
        (cause: unknown): Bounded<boolean> => {
          if (cause instanceof Error && cause.message.startsWith("ENOENT:")) {
            return { kind: "answered", value: true };
          }
          throw cause;
        }
      ),
    ]);
    return missing;
  }
  /** The sentence for a folder check `id` did not answer, or "" when it answered. */
  function quietOn(id: string, read: Bounded<boolean>): string {
    switch (read.kind) {
      case "answered":
        return "";
      case "unanswered":
        return didntAnswer(id, read, {
          outcome: spawnWords.form.folderUnknown,
          again: TRY_AGAIN,
        });
      default:
        unhandled("read", read);
    }
  }
  /**
   * Whether `path` holds on `target` before anything is asked of it: ""
   * when it does, else why not, in the words the form's line says it in.
   */
  async function verifyBeforeSpawn(
    target: string,
    path: string
  ): Promise<string> {
    try {
      const quiet = quietOn(target, await inspectLocation(target, path));
      if (quiet) {
        unanswered = quiet;
      }
      return quiet;
    } catch {
      unreadable = true;
      const host =
        boardStore.machines.find((row) => row.machineId === target)?.hostname ??
        target;
      if (open) {
        await tick();
        document.getElementById("session-dir")?.focus();
      }
      return spawnWords.form.dirUnreadable(host);
    }
  }
  /**
   * The model a start names: the person's pick, or "" when they left the
   * harness's default, which is sent as no model at all.
   */
  function shownModel(draft: SessionDraft): string {
    return draft.usedModel === "default" ? "" : draft.usedModel;
  }
  /**
   * The run a start or a fork asks for, each pick only when there is one:
   * its permission mode (none on a harness without modes), model and effort.
   */
  function runPicks(draft: SessionDraft) {
    return {
      ...(modeless || draft.permissionMode === null
        ? {}
        : { permissionMode: draft.permissionMode }),
      ...(shownModel(draft) ? { model: shownModel(draft) } : {}),
      ...(draft.effort ? { effort: draft.effort } : {}),
    };
  }
  /** The prompt's images and attachments, each only when there are some. */
  function extrasOf(draft: SessionDraft) {
    return {
      ...(draft.extras.images ? { images: draft.extras.images } : {}),
      ...(draft.extras.attachments
        ? { attachments: draft.extras.attachments }
        : {}),
    };
  }
  /** A project a start on `target` belongs to: one with a place on that machine. */
  function attachable(
    id: string | undefined,
    target: string
  ): string | undefined {
    const attached = id ? projectsStore.project(id) : null;
    return attached && placedOn(attached, target) ? attached.id : undefined;
  }
  /**
   * Starts one session on `target` under `instanceId`, minted before it is
   * asked for (spawn/parked `planAsks`), for start `id`; a hub that did not
   * answer throws saying so, for the start's row and the form to say.
   */
  async function spawnOne(
    id: string,
    target: string,
    instanceId: string | undefined,
    draft: SessionDraft
  ): Promise<string> {
    if (forking) {
      askedFor(id);
      return await forkOne(target, draft, forking);
    }
    const toAttach = attachable(draft.projectId, target);
    if (instanceId) {
      askedFor(id, instanceId);
    }
    const started = await spawnSession({
      ...(instanceId ? { instanceId } : {}),
      machineId: target,
      cwd: draft.cwd,
      prompt: draft.prompt,
      extras: draft.extras,
      harness: draft.harness,
      ...runPicks(draft),
      scratch: draft.scratch,
      ...(draft.clean ? { clean: true } : {}),
      bootstrap:
        draft.repo === undefined
          ? undefined
          : { repo: draft.repo, baseDir: draft.baseCwd },
      projectId: toAttach,
      ...(draft.account ? { account: draft.account } : {}),
    });
    const spawned = answeredOr(target, started, spawnWords.form.startUnknown);
    // Taken, its first prompt went with it (`spawnSession`).
    sentTo(id, spawned);
    return spawned;
  }
  /** Forks `source` on the form's picks; a hub that did not answer throws saying so. */
  async function forkOne(
    target: string,
    draft: SessionDraft,
    source: ForkSource
  ): Promise<string> {
    const forked = await forkSession({
      ...source,
      ...runPicks(draft),
      prompt: draft.prompt,
      extras: draft.extras,
    });
    if (forked.kind === "unchosen") {
      throw new Error(spawnWords.form.forkNeedsMode);
    }
    return answeredOr(target, forked, spawnWords.form.forkUnknown);
  }
  /**
   * Whether Start is held before anything is sent; the reading line says
   * why (`pressHold`). Move & start goes no further either: it morphs the
   * form to step 2, and Move it starts the move.
   */
  function heldBack(force: boolean): boolean {
    pressed = true;
    if (firstMessage.uploading || firstMessage.unready) {
      return true;
    }
    if (validate()) {
      document.getElementById("session-dir")?.focus();
      return true;
    }
    // What disables Start holds every other way in (Ctrl/⌘+Enter, a held
    // press played back): one rule, `cantStart` (no mode chosen or one the
    // machine doesn't take among it).
    if (cantStart) {
      return true;
    }
    // The folder not read yet: the press waits for it (`pressedFor`),
    // unless the form is closing on it, when the start's own check reads it.
    if (locationUnverified && !force) {
      pressedFor = locationKey;
      return true;
    }
    if (moving && !moveStep) {
      moveStep = true;
      popover = null;
      return true;
    }
    return false;
  }
  /** The form's picks, without the prompt: what a start goes with, and what is kept as it changes. */
  function picks(): SessionDraft {
    return {
      machineIds: [...machineIds],
      baseCwd: cwd.trim(),
      cwd: workdir,
      prompt: "",
      harness,
      permissionMode,
      model,
      effort,
      scratch: spinOff ? { worktree: false, baseCwd: workdir } : undefined,
      // A fork or a continuation carries a conversation: never clean.
      ...(clean && !(forking || continueFrom) ? { clean: true } : {}),
      repo: repo?.trim(),
      projectId,
      summarizer: {
        harness: summarizerHarness,
        model: summarizerModel,
      },
      asks: carry === "asks",
      // The person's own pick; "" when they left the harness's default.
      usedModel: model,
      ...(accountTool && account ? { account } : {}),
      ...(prefilledAccount() ? { account: prefilledAccount() } : {}),
      ...(moveFromPick ? { moveFrom: moveFromPick } : {}),
      extras: {},
    };
  }
  /** What a start leaves its form with, remembered for the next. */
  function remember(draft: SessionDraft): void {
    recordModelUse(draft.harness, draft.usedModel);
    rememberSpawn({
      harness: draft.harness,
      model: shownModel(draft),
      permissionMode: draft.permissionMode,
      effort: draft.effort,
    });
    rememberMachine(draft.machineIds);
  }
  /**
   * Start: the start is parked as it begins (spawn/parked `beginStart`) and
   * runs there, whatever becomes of the form; the form shows it while open.
   * `force`: the form is closing on a press the folder check held.
   */
  async function start(force = false) {
    if (busy || connectionStore.hub !== "connected" || heldBack(force)) {
      return;
    }
    submission += 1;
    const draft: SessionDraft = {
      ...picks(),
      prompt: firstMessage.text,
      extras: firstMessage.extras(),
    };
    const id = newId();
    beginStart({
      id,
      draft,
      content: $state.snapshot(firstMessage.keep),
      ...(continueFrom ? { continueFrom } : {}),
      ...(prefill ? { prefill: placeOf(prefill) } : {}),
      replacing: spawning.shown,
      stage:
        continueFrom && !draft.asks
          ? continuationStageWords.summarising
          : CHECKING,
    });
    // The prompt and picks went with the start: the next form is a new one.
    keptDraft.discard();
    unstore("session", FORM_KEY);
    spawning.shown = id;
    popover = null;
    try {
      if (continueFrom) {
        await startContinue(id, continueFrom, draft);
        return;
      }
      if (moving) {
        await startMoving(id, draft);
        return;
      }
      // The folder there is already the project's: the session starts in it.
      if (movedAlready && moveEstimated) {
        draft.baseCwd = moveEstimated.path;
        draft.cwd = moveEstimated.path;
      }
      // Each session's id, minted before it is asked for: a reload while
      // the hub answers finds it on the board (spawn/parked). A fork's is
      // the hub's to name.
      const asks = forking
        ? []
        : draft.machineIds.map((on) => ({
            instanceId: newId(),
            machineId: on,
            asked: false,
            sent: false,
          }));
      planAsks(id, asks);
      let first = "";
      for (const [at, target] of draft.machineIds.entries()) {
        stageStart(id, CHECKING);
        const refused = await verifyBeforeSpawn(target, draft.baseCwd);
        if (refused) {
          failStart(id, refused);
          return;
        }
        stageStart(id, continuationStageWords.starting);
        // Every machine gets spawned; `first` only remembers which one to
        // open. `first ||= spawnOne(…)` short-circuited after machine one, so
        // "Start 3 sessions" started exactly one. Each waits for the hub's
        // answer: one it refuses throws its reason, and nothing navigates.
        const spawned = await spawnOne(id, target, asks[at]?.instanceId, draft);
        first ||= spawned;
      }
      remember(draft);
      startedStart(id, first);
    } catch (cause) {
      failStart(id, failureWords(cause));
    }
  }
  /**
   * Move it: the hub moves the project to the machine and starts the session
   * there, as a job it owns; the yes said here goes with it, so it asks for
   * none. The form leaves for the session as a spawn does, and its pane
   * follows the move until the session starts (design §2, E1).
   */
  async function startMoving(id: string, draft: SessionDraft) {
    const ask = moveEstimated?.ask;
    const target = moveTo;
    const moved = projectId;
    const from = moveFrom?.id;
    if (!(ask && target && moved && from)) {
      failStart(id, spawnWords.form.moveChanged);
      return;
    }
    stageStart(id, continuationStageWords.starting);
    askedFor(id);
    let started: Awaited<ReturnType<typeof startMove>>;
    try {
      started = await startMove(moved, {
        from,
        machineId: target,
        ...(moveAt ? { path: moveAt } : {}),
        ...(ask.key ? { approved: ask.key } : {}),
        spawn: {
          harness: draft.harness,
          ...runPicks(draft),
          ...(draft.account ? { account: draft.account } : {}),
        },
        ...(draft.prompt.trim() ? { prompt: draft.prompt } : {}),
        ...extrasOf(draft),
      });
    } catch (cause) {
      // What moving does changed since it was read: read it again, so the
      // step shows what a yes now covers.
      moveRead = null;
      throw cause;
    }
    remember(draft);
    startedStart(id, started.targetInstanceId);
  }

  /** Back from step 2: the form as it was. */
  function back() {
    moveStep = false;
    error = "";
    pressed = false;
    // Back, pressed, goes with the step it led out of: the keys go to the
    // prompt, the form's first field, rather than to the page.
    tick().then(() => {
      if (document.activeElement === document.body) {
        focusPrompt();
      }
    });
  }
  /** Esc in step 2 goes back to the form; anywhere else it closes (the frame's dismissal). */
  export function escapeStep(event: KeyboardEvent): void {
    if (moveStep) {
      event.preventDefault();
      back();
    }
  }
  /** The head says what step 2 asks; the form's own name otherwise. */
  const headTitle = $derived.by(() => {
    if (moveStep && moveEstimated?.ask) {
      return moveEstimated.ask.title;
    }
    if (continueFrom) {
      return spawnWords.continueSession;
    }
    return forking ? spawnWords.forkSession : commonWords.newSession;
  });
  /** The form's name as its head says it, for a frame that draws the head (the sheet). */
  export function title(): string {
    return headTitle;
  }
  const readingMorph = morph({ on: ["data-why", "data-two"] });

  /**
   * Continue in new session: the hub summarises the source with the chosen
   * summariser and starts the new session with this form's options, as a job
   * it owns. Its parked start follows the job's stages over the socket
   * (spawn/parked), and the form, while it shows it, leaves for the new
   * session exactly as a spawn does once it has started.
   */
  async function startContinue(
    id: string,
    source: ContinueSource,
    draft: SessionDraft
  ) {
    const [target] = draft.machineIds;
    const refused = await verifyBeforeSpawn(target, draft.baseCwd);
    if (refused) {
      failStart(id, refused);
      return;
    }
    const toAttach = attachable(draft.projectId, target);
    askedFor(id);
    const job = await startContinuation(source, {
      ...(draft.asks
        ? { asksOnly: true }
        : {
            summarizer: {
              harness: draft.summarizer.harness,
              ...(draft.summarizer.model
                ? { model: draft.summarizer.model }
                : {}),
            },
          }),
      target: {
        machineId: target,
        cwd: draft.cwd,
        harness: draft.harness,
        ...(draft.usedModel ? { model: draft.usedModel } : {}),
        ...(draft.account ? { account: draft.account } : {}),
        ...(modeless || draft.permissionMode === null
          ? {}
          : { permissionMode: draft.permissionMode }),
        ...(draft.effort ? { effort: draft.effort } : {}),
        ...(draft.scratch ? { scratch: draft.scratch } : {}),
        ...(draft.repo === undefined
          ? {}
          : { bootstrap: { repo: draft.repo, baseDir: draft.baseCwd } }),
        ...(toAttach ? { projectId: toAttach } : {}),
      },
      ...(draft.prompt.trim() ? { note: draft.prompt.trim() } : {}),
      // They ride the new session's opening message; the summariser reads
      // the note's words alone.
      ...extrasOf(draft),
    });
    followJob(id, job);
    if (!draft.asks) {
      recordModelUse(draft.summarizer.harness, draft.summarizer.model);
    }
    remember(draft);
  }
  /**
   * The start the form shows has started: leave for its session as the
   * form starts to close, not after: the form is portaled, so its exit
   * plays out over the page arriving, and the new tab rises from where
   * Start was pressed (motion/share: `session:new`, handed to the session
   * it started) while the form fades around it. Waiting for the exit left a
   * moment with neither on screen. Its prompt and its start go with it.
   */
  async function exitTo(started: ParkedStart) {
    const { target } = started;
    if (!target) {
      return;
    }
    handOver("session:new", `session:${target}`);
    firstMessage.text = "";
    firstMessage.dropAttachments();
    keptDraft.discard();
    dropStart(started.id);
    submission += 1;
    onclose();
    await tick();
    await goto(conversationHref(target, boardStore.instanceIndex));
  }
  function keydown(event: KeyboardEvent) {
    if (!open || event.defaultPrevented || event.isComposing) {
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      detach(start(), "start");
    }
  }
  /** When the person last moved the body by hand (a wheel, a finger), outside the open layer. */
  let movedByHand = Number.NEGATIVE_INFINITY;
  function bodyMoved(event: Event) {
    if (!(event.target instanceof Element && event.target.closest(LAYER_BOX))) {
      movedByHand = performance.now();
    }
  }
  /**
   * Only a scroll the person makes shuts the open chip's layer: one this
   * soon after their wheel or finger on the body. A scroll the layout makes
   * leaves it open: the phone turning (the body scrolled 3ms after the
   * resize, and the Project list shut), the keyboard rising, the chip
   * brought back into sight (kit anchored.svelte.ts).
   */
  function bodyScroll() {
    if (popover && performance.now() - movedByHand < BY_HAND_MS) {
      popover = null;
    }
  }
</script>

<svelte:window onkeydown={keydown} />
<!-- The form's head, body, notices and footer, as children of its frame
     (NewSessionPopover, NewSessionDialog's sheet); in the sheet the head is
     the kit's, titled `title()`, floating over the form: the body scrolls
     beneath it, clearing it at rest by its room (`--sheet-room`); step 2's
     Back, which stands still over the body, is the form's first row, under
     that room. -->
<!-- While a start runs the form takes no input; the footer stays live so
     the pending Start keeps its focus (a focused element in an inert
     subtree drops focus to the body). -->
{#if sheet}
  {#if moveStep}
    <div
      data-slot="back"
      class="flex flex-none pt-sheet-room pb-space-2"
      inert={busy}
    >
      <Button data-vaul-no-drag onclick={back} size="sm" variant="ghost">
        <IconChevronLeft />
        <span>{spawnWords.form.back}</span>
      </Button>
    </div>
  {/if}
{:else}
  <div
    data-slot="head"
    class={sheetHead.head({
      class: "gap-space-3 px-space-1 pt-space-1 pb-space-2",
    })}
    inert={busy}
  >
    <div class="flex min-w-0 items-center gap-space-3">
      {#if moveStep}
        <!-- Step 2's way back to the form leads the head; Esc goes back too.
           A second view, so Close stands at the trailing edge. -->
        <BarGlass form="group">
          <BarItem
            data-vaul-no-drag
            icon={IconChevronLeft}
            keys="Esc"
            label={spawnWords.form.back}
            onclick={back}
          />
        </BarGlass>
      {:else}
        <!-- A single view: Close leads the head, before the title (the
             owner's title-bars-close pick, 2026-12-10, after Apple's Sheets
             page: a single-view sheet's Cancel on the leading edge). -->
        {@render closeGlass()}
      {/if}
      <!-- Step 2's title is the move's question, "Move ~/code/chip to
         build-box?": it wraps whole, so its destination is never the part an
         ellipsis takes (DESIGN.md, Don't: "send the reader away from where
         they asked"; the question names where). The form's own names stay
         on one line. -->
      <h2
        data-slot="title"
        class="type-title m-0 min-w-0 text-tx not-data-wraps:truncate data-wraps:text-balance"
        data-wraps={moveStep || undefined}
      >
        <MorphText text={headTitle} wrap={moveStep} />
      </h2>
    </div>
    {#if moveStep}
      {@render closeGlass()}
    {/if}
  </div>
{/if}
{#snippet closeGlass()}
  <BarGlass form="group">
    <BarItem
      data-vaul-no-drag
      icon={X}
      keys={moveStep ? undefined : "Esc"}
      label={spawnWords.form.close}
      onclick={() => close()}
    />
  </BarGlass>
{/snippet}
<!-- Step 2 (the owner's revision of C) is the same form with only what a
       move asks left in it: the chips that say where it runs, and what
       moving does. Everything else is kept as it was, out of sight, for
       Back. -->
<!-- A capped body fades the edge it has more to scroll to (the house edge
       fade): where the system hides its scrollbar (macOS), that edge is
       what says the form runs on past it. In the sheet (a phone held
       either way, NewSessionPopover) its scroll padding
       is the room it rests clear of the kit's head by (the kit's
       `sheetScroller`, with the form's own space-3 under it): the prompt
       revealed above a keyboard stops there, never under the title. -->
<div
  data-slot="body"
  class={[
    "fai-scroll kit-edge-fade-block group min-h-0 flex-initial overflow-auto",
    sheet
      ? "-mx-space-1 touch-pan-y overscroll-contain rounded-none bg-transparent px-space-1 pb-space-4"
      : "rounded-lg px-space-4 pt-space-4 pb-space-6",
    sheet && !moveStep
      ? "pt-ns-body-top scroll-pt-ns-body-top scroll-timeline-transcript-head"
      : sheet && "pt-space-3",
  ]}
  data-stepped={moveStep || undefined}
  data-vaul-no-drag
  inert={busy}
  onscroll={bodyScroll}
  ontouchmove={bodyMoved}
  onwheel={bodyMoved}
>
  <!-- One popover surface for every chip in the form: the composer's and
         the chosen model's effort and permission chips glide between each
         other. -->
  <NsPopoverGroup {open}>
    <!-- One track as wide as the body (`grid-cols-1`, a minmax(0, 1fr)
         track), here and in the composer: a chip's long folder never widens
         the sheet past the screen, its label ends in its ellipsis instead. -->
    <section
      data-slot="prompt-sec"
      class="relative z-1 grid grid-cols-1 gap-space-2 motion-safe:animate-ns-sec"
    >
      <div class="group-data-stepped:hidden">
        <SectionHeader
          hue="var(--color-label-cyan)"
          label={continueFrom ? spawnWords.nextStep : spawnWords.prompt}
        />
      </div>
      <InputGroup.Root data-slot="composer" look="frame-lg">
        <div class="relative grid grid-cols-1 rounded-inherit">
          <div class="contents group-data-stepped:hidden">
            <PromptEditor
              lead={sourceChip}
              {menuItems}
              onleadremove={onexitcontinue}
              onpaste={(data) => firstMessage.paste(data)}
              onsubmit={() => start()}
              bind:element={editor}
              bind:value={firstMessage.text}
            />
            <AttachmentChips draft={firstMessage} />
          </div>
          <div
            data-slot="chips"
            class="flex flex-wrap items-center gap-space-2 px-space-3 pt-space-2 pb-space-3 hit-gap-x-space-2 hit-gap-y-space-2 coarse:gap-y-space-4 coarse:hit-gap-y-space-4"
            inert={moveStep}
          >
            <MachinesChip
              machines={machineItems}
              onchange={(value) => {
                popover = value ? "machines" : null;
              }}
              ontoggle={toggleMachine}
              open={popover === "machines"}
              {pressed}
              selected={machineIds}
            />
            {#if sourceProject}
              <span
                data-variant="static"
                class={chipVariants({ variant: "setting" })}
                title={spawnWords.form.startsInWhy(sourceProject.name)}
              >
                <Files class="text-label-orange" />
                <span data-slot="chip-label"
                  >{spawnWords.form.startsIn(sourceProject.name)}</span
                >
              </span>
            {:else}
              <ProjectChip
                home={boardStore.machines.find(
                  (row) => row.machineId === machineId
                )?.home}
                onchange={(value) => {
                  popover = value ? "project" : null;
                }}
                onclear={clearProject}
                oncreate={createFromChip}
                onpick={pickProject}
                open={popover === "project"}
                {projectId}
                projects={projectItems}
              />
            {/if}
            <LocationChip
              dir={moveTo ? moveDestination : cwd}
              informational={locationInformational}
              locked={moveTo ? !moveEditing : locked}
              {machineId}
              machineName={machine?.hostname ?? ""}
              mode={repo === undefined ? "dir" : "repo"}
              onchange={(value) => {
                popover = value ? "location" : null;
              }}
              onclosefocus={promptAfterClose}
              oncommit={backToPrompt}
              ondir={(value) => {
                // Moving, the folder typed is where the project goes there.
                if (moveTo) {
                  moveAt = value.trim() || undefined;
                  return;
                }
                cwd = value;
                editing = true;
                projectId = undefined;
              }}
              onmode={(value) => {
                repo = value === "repo" ? (repo ?? "") : undefined;
                if (value === "repo") {
                  projectId = undefined;
                  editing = true;
                  cwd ||= "~";
                }
              }}
              onoverride={() => {
                if (moveTo) {
                  moveEditing = true;
                } else {
                  editing = true;
                }
              }}
              onrepo={(value) => {
                repo = value;
              }}
              open={popover === "location"}
              {reading}
              repo={repo ?? ""}
            />
            <LifetimeChip
              ephemeral={spinOff}
              onchange={(value) => {
                popover = value ? "lifetime" : null;
              }}
              onlifetime={(value) => {
                spinOff = value;
              }}
              open={popover === "lifetime"}
            />
            <!-- A fork or a continuation carries its conversation: it starts
             with that context whatever this says, so it is not offered. -->
            {#if !(forking || continueFrom)}
              <ContextChip
                {clean}
                onchange={(value) => {
                  popover = value ? "context" : null;
                }}
                onclean={(value) => {
                  clean = value;
                }}
                open={popover === "context"}
              />
            {/if}
            <!-- Attach acts on the prompt, not on where it runs: it stands
             apart from the setting chips, at the row's end. -->
            <span class="ms-auto inline-flex">
              <AttachButton draft={firstMessage} />
            </span>
          </div>
        </div>
      </InputGroup.Root>
      <!-- A move's line may take two lines; its height follows (morph). -->
      <p
        data-slot="reading"
        data-why={readingSaysWhy || undefined}
        aria-live="polite"
        class="type-meta m-0 truncate text-danger group-data-stepped:not-data-why:hidden data-informational:text-tx-2 data-two:line-clamp-2 data-two:text-pretty data-two:whitespace-normal"
        data-informational={locationInformational || undefined}
        data-two={moveTo !== null || undefined}
        title={reading}
        {@attach readingMorph}
      >
        {#if reading === READING}
          <span class="mark-line inline-flex items-center gap-space-2"
            ><LiveDot /><span>{reading}</span></span
          >
        {:else}
          {reading || "\u00a0"}
        {/if}
      </p>
      {#if moveStep && moveEstimated?.ask}
        <div data-slot="tray" class="pt-space-2" in:unfold out:unfold>
          <MoveAskBody ask={moveEstimated.ask} />
        </div>
      {/if}
    </section>
    <!-- The prompt and the settings are two regions, parted by the hairline
       (DESIGN.md, Borders are graded). -->
    <hr
      class="mt-space-4 mb-0 mx-0 h-px border-0 bg-ui group-data-stepped:hidden"
    />
    <div
      data-slot="stack"
      class="mt-space-4 grid gap-space-4 group-data-stepped:hidden"
    >
      {#if moveFromChoice.length > 0 && moveFrom}
        <div in:unfold|global out:unfold>
          <Choice
            label={spawnWords.form.moveFrom}
            onchange={(next) => {
              moveFromPick = next;
            }}
            options={moveFromChoice.map((place) => ({
              value: place.id,
              label: spawnWords.form.moveFromFolder(
                tilde(place.path),
                boardStore.machines.find(
                  (row) => row.machineId === place.machineId
                )?.hostname ?? place.machineId
              ),
            }))}
            value={moveFrom.id}
          />
        </div>
      {/if}
      {#if continueFrom}
        <div
          class="flex flex-wrap items-center gap-x-space-4 gap-y-space-2"
          in:unfold|global
          out:unfold
        >
          <Choice
            label={spawnWords.form.opensOn}
            onchange={(next) => {
              if (next === "summary" || next === "asks") {
                chooseCarry(next);
              }
            }}
            options={[
              { value: "summary", label: spawnWords.form.fromSummary },
              { value: "asks", label: spawnWords.form.fromAsks },
            ]}
            value={carry}
          />
          <p aria-live="polite" class="type-meta m-0 text-tx-2 num">
            {sizing}
          </p>
          <MachineAway away={waits.away("estimate")} />
        </div>
      {/if}
      <div
        class="data-pair:grid data-pair:grid-cols-2 data-pair:gap-space-4 max-phone:data-pair:grid-cols-1"
        data-pair={(Boolean(continueFrom) && carry === "summary") || undefined}
      >
        {#if continueFrom && carry === "summary"}
          <div
            class="grid gap-space-2 motion-safe:animate-ns-sec"
            style:--delay={staggered(1)}
          >
            <ModelSection
              harness={summarizerHarness}
              installed={installedHarnesses}
              onleave={() => close()}
              refusal={harnessRefusal}
              label={spawnWords.form.summariseWith}
              unsigned={offer.unsigned}
              {machineIds}
              machineName={machine?.hostname ?? machineId}
              model={summarizerModel}
              onharness={(value) => {
                summarizerHarness = value;
                summarizerModel = "";
              }}
              onmodel={(id) => {
                summarizerModel = id;
              }}
              unavailable={summarizerRefusal}
            />
          </div>
        {/if}
        <div
          class="grid gap-space-2 motion-safe:animate-ns-sec"
          style:--delay={staggered(continueFrom && carry === "summary" ? 2 : 1)}
        >
          <ModelSection
            account={accountTool}
            {harness}
            installed={installedHarnesses}
            onleave={() => close()}
            refusal={harnessRefusal}
            unsigned={offer.unsigned}
            label={continueFrom
              ? spawnWords.form.continueOn
              : spawnWords.form.model}
            {machineIds}
            machineName={machine?.hostname ?? machineId}
            {model}
            onharness={chooseHarness}
            onmodel={(id) => {
              model = id;
              effort = null;
            }}
            tools={{
              efforts,
              effort: effortShown,
              effortOff:
                report?.capabilities.effort === false
                  ? effortNotExposed(harness)
                  : null,
              oneffort: (level) => {
                effort = level;
              },
              harness,
              modes,
              permission: permissionMode,
              onpermission: (value) => {
                modePick = value;
                pickedHere = true;
              },
            }}
            unavailable={continueFrom ? targetRefusal : undefined}
          />
        </div>
      </div>
    </div>
  </NsPopoverGroup>
</div>
<!-- Placement refuses the start here: why, beside Start, and the page
       that puts it right (an account to sign in, the harness's CLI to
       install or update), when one does. Followed, the form closes as ×
       closes it, dropping nothing, so that page is what shows. -->
{#if placementRefusal}
  <div
    class="flex-none pt-space-2"
    data-slot="start-notice"
    data-vaul-no-drag
    in:unfold|global
    out:unfold
  >
    <!-- What puts it right, as its Configure page is marked: the CLI's
         glyph for a harness's command-line tool, the key for a sign-in. -->
    <Alert
      icon={placementFix?.slug === "cli-tools" ? Terminal : IconKey}
      role="status"
      variant="warning"
    >
      <AlertTitle>{placementRefusal}</AlertTitle>
      {#if placementFix}
        <AlertDescription>
          <a
            class="rounded-xs text-accent no-underline hover:text-accent"
            href={placementFix.href}
            onclick={() => close()}>Open {configurePage(placementFix.slug)}</a
          >
        </AlertDescription>
      {/if}
    </Alert>
  </div>
{/if}
<!-- A notice beside Start about the permission mode the session starts
     in: one recipe, each of the three below. -->
{#snippet startNotice(title: string, line?: string)}
  <div
    class="flex-none pt-space-2"
    data-slot="start-notice"
    data-vaul-no-drag
    in:unfold|global
    out:unfold
  >
    <Alert role="status" variant="warning" icon={IconShield}>
      <AlertTitle>{title}</AlertTitle>
      {#if line}
        <AlertDescription>{line}</AlertDescription>
      {/if}
    </Alert>
  </div>
{/snippet}
<!-- The chosen permission mode can't go out on this machine: why, beside
       Start, which waits for a mode the machine takes. -->
{#if modeRefused && !placementRefusal}
  {@render startNotice(modeRefused)}
{/if}
<!-- Auto carried to a harness without it starts in Bypass: said once,
       beside Start, while the picker shows Bypass chosen. -->
{#if autoElsewhere && !modeRefused && !placementRefusal}
  {@render startNotice(spawnWords.autoElsewhere(speakerName(harness)))}
{/if}
<!-- Full Send in the form, however it got there, stands outside the body's
       scroll, beside Start: it is in view whenever the form can start. -->
{#if fullSendWarning}
  {@render startNotice(
    fullSendCarried ? spawnWords.fullSendCarried : spawnWords.fullSendOn,
    fullSendWarning
  )}
{/if}
<div class="contents" data-vaul-no-drag>
  <SessionFooter
    busy={busy || pressedFor !== null}
    {busyLabel}
    cancellable={(busy && Boolean(showing?.job)) || pressedFor !== null}
    disabled={cantStart}
    failed={startFailed}
    held={busy ? "" : startHeld}
    oncancel={busy && showing?.job ? cancelContinue : cancel}
    onstart={() => start()}
    {startLabel}
  />
</div>
