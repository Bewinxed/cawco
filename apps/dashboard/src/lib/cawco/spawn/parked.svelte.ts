/**
 * The starts the New Session form has handed the hub, kept by this tab until
 * the reader has seen how each ended (DESIGN.md, The Work Outlives Its Surface
 * Rule). A start belongs to its work, not to the form: ×, Esc or a press
 * outside close the form and the start goes on here. Only the form's own
 * Cancel ends one (a continuation's, before its session has started).
 *
 * Each start is kept in the tab's own storage, its prompt and what rode it
 * in the draft store (`new-session:park:<id>`), so a reload keeps it. A start
 * the hub runs as a job (a continuation) is followed again by its id. One this
 * page asks for itself (a spawn) mints its sessions' ids before it asks, so a
 * reload that lands while the hub answers finds them on the board and sends
 * the first prompt that never went; one the board never lists, or one whose
 * answer the reload lost, is said as failed in the error formula (DESIGN.md, Voice),
 * with Reopen: a toast wherever the person is, unless the form shows it, and
 * New Session opens on it (parked-list `leftStart`). A conversation Caw's
 * panel or Ask Caw starts parks here too (project/conversation.ts), marked
 * `caw`: his panel says how it ended.
 */

import { QUIET_MS } from "@cawco/core/bounded";
import { detach } from "@cawco/core/detach";
import type { ContinuationJob } from "@cawco/core/protocol";
import { spawnWords } from "@cawco/core/words/spawn";
import { quote } from "@cawco/providers/quote";
import { untrack } from "svelte";
import { writeJson } from "#lib/platform/storage.js";
import { toast } from "#lib/platform/toasts.js";
import { track } from "#lib/platform/track.js";
import {
  continuationRunning,
  continuationStageWords,
} from "../continue.svelte";
import { endDraft, loadDraft, saveDraft } from "../draft-store";
import { boardStore } from "../stores/board.svelte";
import {
  continuationsStore,
  followContinuations,
} from "../stores/continuations.svelte";
import { sendFirstPrompt } from "../stores/session-start.svelte";
import { isCopy } from "../tabs";
import {
  ComposerDraft,
  type DraftContent,
} from "../transcript/composer-draft.svelte";
import { showStart, spawning } from "./new-session.svelte";
import type {
  ContinueSource,
  ParkedAsk,
  ParkedStart,
  SessionDraft,
  SpawnPrefill,
} from "./ns-types";
import { PARKED_KEY, parked, parkedStart } from "./parked-list.svelte";

/** The draft store's key for a parked start's prompt. */
export const parkKey = (id: string): string => `new-session:park:${id}`;

/** What a kept start holds in the tab's storage: its prompt's extras live in the draft store. */
const kept = (start: ParkedStart): ParkedStart => {
  const { prefill, ...rest } = $state.snapshot(start);
  const plain: ParkedStart = {
    ...rest,
    draft: { ...rest.draft, extras: {} },
  };
  if (prefill) {
    // A refused send picked up rides in the draft, not here.
    const { prompt: _prompt, ...where } = prefill;
    plain.prefill = where;
  }
  return plain;
};

/** The starts this page runs itself: the rest, read back after a reload, are recovered. */
const running = new Set<string>();

/**
 * Parks a start as it begins, in place of `replacing` (the failed start the
 * form was showing, started again): it runs in this page from here
 * (`running`), and its prompt is kept in the draft store.
 */
export function beginStart(options: {
  caw?: string;
  content: DraftContent;
  continueFrom?: ContinueSource;
  draft: SessionDraft;
  id: string;
  prefill?: SpawnPrefill;
  replacing: string | null;
  stage: string;
}): void {
  const { caw, content, continueFrom, draft, id, prefill, replacing, stage } =
    options;
  if (replacing) {
    dropStart(replacing);
  }
  running.add(id);
  detach(
    saveDraft(parkKey(id), content).catch(() => undefined),
    "saveDraft"
  );
  parked.list.push({
    id,
    ...(caw ? { caw } : {}),
    ...(continueFrom ? { continueFrom } : {}),
    ...(prefill ? { prefill } : {}),
    draft,
    state: "running",
    stage,
    error: "",
    asks: [],
    askedAt: 0,
  });
}

/** What `id` is doing now, while it runs. */
export function stageStart(id: string, stage: string): void {
  const start = parkedStart(id);
  if (start?.state === "running") {
    start.stage = stage;
  }
}

/** The sessions a spawn will ask for, minted before it asks. */
export function planAsks(id: string, asks: ParkedAsk[]): void {
  const start = parkedStart(id);
  if (start) {
    start.asks = asks;
  }
}

/**
 * `id`'s ask is on its way to the hub: a session's spawn when `instanceId`
 * names it, else a fork, a move or a continuation, whose answer names it.
 */
export function askedFor(id: string, instanceId?: string): void {
  const start = parkedStart(id);
  if (!start) {
    return;
  }
  start.askedAt ||= Date.now();
  const ask = start.asks.find((one) => one.instanceId === instanceId);
  if (ask) {
    ask.asked = true;
  }
}

/** The hub took a session's spawn, and its first prompt went with it. */
export function sentTo(id: string, instanceId: string): void {
  const ask = parkedStart(id)?.asks.find(
    (one) => one.instanceId === instanceId
  );
  if (ask) {
    ask.sent = true;
  }
}

/** A continuation's job, once the hub has named it: followed from here. */
export function followJob(id: string, job: string): void {
  const start = parkedStart(id);
  if (start) {
    start.job = job;
    start.askedAt ||= Date.now();
    settleJobs(continuationsStore.continuations);
  }
}

/** The machines a start that failed part-way still owes a session; none where it owes them all. */
export function machinesLeft(id: string): string[] | undefined {
  const asks = parkedStart(id)?.asks ?? [];
  const left = asks.filter((ask) => !ask.sent);
  return left.length > 0 && left.length < asks.length
    ? left.map((ask) => ask.machineId)
    : undefined;
}

/** `id` did not start: why, in the error formula, until the reader acts on it. */
export function failStart(id: string, error: string): void {
  running.delete(id);
  const start = parkedStart(id);
  if (start && start.state !== "started") {
    // Started again, it starts only what did not.
    start.draft.machineIds = machinesLeft(id) ?? start.draft.machineIds;
    start.state = "failed";
    start.error = error;
    start.stage = "";
  }
}

/** `id` started `target`: the form showing it opens it; with none, its work is done and it goes ({@link startParked}). */
export function startedStart(id: string, target: string): void {
  running.delete(id);
  const start = parkedStart(id);
  if (start) {
    start.state = "started";
    start.target = target;
    start.stage = "";
    start.error = "";
  }
}

/**
 * The reader is done with `id` (opened what it started, dismissed its
 * outcome, cancelled it): it goes, its prompt with it.
 */
export function dropStart(id: string): void {
  running.delete(id);
  toast.dismiss(toastOf(id));
  const at = parked.list.findIndex((one) => one.id === id);
  if (at !== -1) {
    parked.list.splice(at, 1);
  }
  detach(
    endDraft(parkKey(id)).catch(() => undefined),
    "endDraft"
  );
}

/** The toast a failed start is told by. */
const toastOf = (id: string): string => `start:${id}`;

/**
 * Tells how each start failed, once: the form showing it has said it; else a
 * toast stands, wherever the person is and over a reload, until they reopen
 * it or put it away. Caw's are his panel's to say.
 */
function tellFailed(): void {
  for (const start of parked.list) {
    const { id, caw, continueFrom, draft, error, state, told } = start;
    if (caw || state !== "failed") {
      continue;
    }
    const seen = () => {
      const now = parkedStart(id);
      if (now) {
        now.told = true;
      }
    };
    if (spawning.shown === id) {
      seen();
      untrack(() => toast.dismiss(toastOf(id)));
    } else if (!told) {
      const { couldntContinue, couldntStart, dismiss, reopen } =
        spawnWords.starting;
      untrack(() =>
        toast.error(
          continueFrom
            ? couldntContinue(quote(continueFrom.title))
            : couldntStart(quote(draft.prompt)),
          {
            id: toastOf(id),
            description: error,
            duration: Number.POSITIVE_INFINITY,
            // Which start, and the gist of why: the form Reopen opens says it whole.
            classes: { title: "toast-title-line", description: "toast-gist" },
            action: { label: reopen, onClick: () => showStart(id) },
            cancel: { label: dismiss, onClick: seen },
            onDismiss: seen,
          }
        )
      );
    }
  }
}

/** The picks and prompt the reader left the form on, on a failed start: kept for its Reopen. */
export function keepDraftOf(id: string, draft: SessionDraft): void {
  const start = parkedStart(id);
  if (start && start.state === "failed") {
    start.draft = draft;
  }
}

/** What a continuation's failure says, in the hub's words. */
const continueFailure = (error: string | undefined): string =>
  error || spawnWords.starting.noReason;

/** The continuation table has been read since this page loaded. */
let tableRead = false;

/** Every parked continuation, as the hub's table has it now. */
function settleJobs(table: ContinuationJob[]): void {
  for (const start of parked.list) {
    if (!start.job || start.state !== "running") {
      continue;
    }
    const job = table.find((row) => row.id === start.job);
    if (!job) {
      // Gone from a table read since the reload: how it ended is not known.
      if (tableRead && !running.has(start.id)) {
        failStart(start.id, spawnWords.starting.continuationGone);
      }
      continue;
    }
    if (continuationRunning(job.stage)) {
      start.stage = continuationStageWords[job.stage];
    } else if (job.stage === "started") {
      startedStart(start.id, job.targetInstanceId);
    } else if (job.stage === "failed") {
      failStart(start.id, continueFailure(job.error));
    } else if (job.stage === "cancelled") {
      dropStart(start.id);
    }
  }
}

/** Nothing was asked of the hub before the reload: nothing started. */
const NOTHING_ASKED = spawnWords.starting.reloadedBeforeAsk;
/** The ask went, and its answer was the reload's to lose. */
const NOT_KNOWN = spawnWords.starting.reloadedUnknown;
/** The ask went, and the board never listed the session. */
const NOT_LISTED = spawnWords.starting.reloadedNotListed;

/** A first prompt that never went, sent from the prompt the draft store kept. */
async function sendKept(start: ParkedStart, ask: ParkedAsk): Promise<void> {
  const content = await loadDraft(parkKey(start.id)).catch(() => null);
  const draft = new ComposerDraft();
  if (content) {
    draft.fill(content);
  }
  sendFirstPrompt(
    ask.instanceId,
    ask.machineId,
    draft.text || start.draft.prompt,
    draft.extras()
  );
}

/** What the tab's storage held at the start is known to be this tab's own ({@link startParked}). */
let known = $state(false);

/** Ticks while a recovered spawn waits on the board, so its deadline is read again. */
let tick = $state(0);

/**
 * A start this page no longer runs (read back after a reload) and the hub
 * did not run as a job: it is found on the board by the ids it minted, or
 * said as failed once the hub's own answer could have come.
 */
function recover(start: ParkedStart): void {
  if (start.job) {
    return;
  }
  const asked = start.asks.filter((ask) => ask.asked);
  if (asked.length === 0) {
    failStart(start.id, start.askedAt ? NOT_KNOWN : NOTHING_ASKED);
    return;
  }
  if (!boardStore.fleetRead) {
    return;
  }
  const listed = asked.filter((ask) =>
    boardStore.instanceIndex.byId.has(ask.instanceId)
  );
  for (const ask of listed) {
    if (!ask.sent) {
      ask.sent = true;
      detach(sendKept(start, ask), "sendKept");
    }
  }
  if (listed.length === asked.length) {
    const [first] = listed;
    if (asked.length === start.asks.length && first) {
      startedStart(start.id, first.instanceId);
    } else if (first) {
      start.target = first.instanceId;
      failStart(
        start.id,
        spawnWords.starting.reloadedPartly(listed.length, start.asks.length)
      );
    }
    return;
  }
  // The board lists a start within a beat of its machine taking it; one it
  // has not listed a quiet spell after it was asked was not taken.
  const deadline = start.askedAt + QUIET_MS;
  if (Date.now() >= deadline) {
    failStart(start.id, NOT_LISTED);
    return;
  }
  setTimeout(
    () => {
      tick += 1;
    },
    deadline - Date.now() + 50
  );
}

/**
 * The parked starts, started: the form opens on none when the start it
 * showed is no longer kept, the list is written to the tab's storage as it
 * changes, each continuation this tab started is settled as the hub's table
 * moves, a start the reload left running is recovered (again when its
 * wait runs out), one that failed is told ({@link tellFailed}), and one that
 * started with no form showing it goes. A tab duplicated from an open one
 * holds a copy of that tab's starts, which are that tab's to settle and to
 * tell: it lets them go, their prompts left where they are. The app starts it once (start.ts `startApp`); importing
 * this module only reads what the tab kept, and until the start a parked
 * start stands as the tab kept it. Returns its stop.
 */
export function startParked(): () => void {
  // The form was showing a start the tab no longer keeps: it opens on none.
  if (spawning.shown && !parked.list.some((one) => one.id === spawning.shown)) {
    spawning.shown = null;
  }
  isCopy().then((copy) => {
    if (copy) {
      parked.list = parked.list.filter((one) => running.has(one.id));
    }
    known = true;
  });
  const unfollow = followContinuations((table) => {
    tableRead = true;
    settleJobs(table);
  });
  const stopEffects = $effect.root(() => {
    $effect(() => {
      writeJson(PARKED_KEY, parked.list.map(kept), "session");
    });
    $effect(() => {
      track(tick);
      if (!known) {
        return;
      }
      for (const start of parked.list) {
        if (start.state === "running" && !running.has(start.id)) {
          recover(start);
        }
      }
    });
    $effect(() => {
      if (known) {
        tellFailed();
      }
    });
    $effect(() => {
      const done = parked.list.filter(
        (one) =>
          one.state === "started" && !one.caw && spawning.shown !== one.id
      );
      untrack(() => {
        for (const { id } of done) {
          dropStart(id);
        }
      });
    });
  });
  return () => {
    stopEffects();
    unfollow();
  };
}
