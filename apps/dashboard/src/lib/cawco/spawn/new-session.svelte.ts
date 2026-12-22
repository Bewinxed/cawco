/**
 * The New Session form: whether it is open, where it starts, and the trigger
 * it was opened from. The Shell mounts the one form; every opener (the rail's
 * rows, the phone's Start session, a `?spawn=` link, the session strip's "+",
 * a project's Spin off) only asks for it, so it is there whichever rail is
 * mounted (the wide screen's, the drawer's) and when neither is, and what is
 * typed in it outlives the place it was opened from. A fork with no mode to
 * run in opens it too, on the fork ({@link startFork}). It opens as a popover
 * hanging from the trigger pressed (NewSessionPopover); asked without one, from
 * the rail's Start session. Under 640px it is the bottom sheet
 * (NewSessionDialog).
 *
 * Whether it is open, what it was opened with and the parked start it shows
 * are kept in the tab's own storage: a reload opens it again, on the same
 * start (DESIGN.md, The Work Outlives Its Surface Rule). The trigger is not
 * kept; reopened by a reload it hangs from the rail's Start session.
 */
import type { Bounded } from "@cawco/core/bounded";
import { KeptFormSchema } from "#lib/cawco/stored-shapes.js";
import { readJson, unstore, writeJson } from "#lib/platform/storage.js";
import { page } from "$app/state";
import { type ForkSource, forkSession } from "../stores/session-start.svelte";
import { isCopy } from "../tabs";
import { projectOfTab, tabOfPath } from "../workspace/tabs";
import type { SpawnPrefill } from "./ns-types";
import { leftStart } from "./parked-list.svelte";

/**
 * How long a location typed into the form is left to settle before the
 * machine is asked about it (the form's folder check, the location
 * popover's outcome line): a word's keystrokes are one read.
 */
export const LOCATION_SETTLE_MS = 600;

/**
 * The form's own states its frame's size follows (NewSessionForm): a move's
 * step standing in for the form (`data-stepped`), the summary and the
 * carried prompt side by side (`data-pair`). Its frame's morph hears them
 * (motion/morph `on`), the centred card's and the popover's alike.
 */
export const FORM_SIZES = ["data-stepped", "data-pair"] as const;

/** Where the tab keeps whether the form is open, and on what. */
const KEY = "cawco:new-session";
/** Where the tab keeps the form's picks (NewSessionForm). */
export const FORM_KEY = "cawco:new-session-form";
/** The draft store's box for the prompt of a form not started: a parked start's words are in its own (parked `parkKey`). */
export const PROMPT_BOX = "new-session";

export interface KeptForm {
  open: boolean;
  prefill?: SpawnPrefill;
  shown: string | null;
}

const keptForm = readJson(
  KEY,
  KeptFormSchema,
  { open: false, shown: null },
  "session"
);

export const spawning = $state<{
  open: boolean;
  prefill: SpawnPrefill | undefined;
  /** The trigger it was opened from, which it hangs from; null hangs it from the rail's Start session. */
  anchor: HTMLElement | null;
  /**
   * The parked start the form shows (spawn/parked), from the moment its
   * Start is pressed or New Session or its toast opens on it; null for a form
   * not started.
   */
  shown: string | null;
  /** Counts each opening: the form reads what it opens with again on each. */
  opening: number;
}>({
  open: keptForm.open,
  prefill: keptForm.prefill,
  anchor: null,
  shown: keptForm.shown,
  opening: 0,
});

/** What of a prefill is kept: a refused send's words ride in the form's kept draft instead. */
export function placeOf(
  prefill: SpawnPrefill | undefined
): SpawnPrefill | undefined {
  if (!prefill) {
    return;
  }
  const { prompt: _prompt, ...where } = prefill;
  return where;
}

/**
 * The form's place, written to the tab's storage as it changes from now on.
 * A tab duplicated from an open one starts its own: the form, its picks and
 * the start it shows are that tab's. The app starts it once (start.ts `startApp`); importing this module only
 * reads what the tab kept. Returns its stop.
 */
export const startNewSession = (): (() => void) => {
  isCopy().then((copy) => {
    if (copy) {
      spawning.open = false;
      spawning.prefill = undefined;
      spawning.shown = null;
      unstore("session", FORM_KEY);
    }
  });
  return $effect.root(() => {
    $effect(() => {
      writeJson(
        KEY,
        {
          open: spawning.open,
          prefill: $state.snapshot(placeOf(spawning.prefill)),
          shown: spawning.shown,
        } satisfies KeptForm,
        "session"
      );
    });
  });
};

/** The project whose page is open, when one is. */
function projectHere(): string | undefined {
  // The project's tab in front, by the address shown: the workspace moves
  // between its tabs shallowly, so the route is whichever was entered.
  return (
    projectOfTab(tabOfPath((page.shallow?.url ?? page.url).pathname)) ??
    undefined
  );
}

/**
 * Opens the New Session form, on `prefill`'s machine, folder or project when
 * given; a prefill that names no place (the rail's Start session, ⇧⌘N)
 * opens on the project whose page it was opened from. It hangs from
 * `anchor`, the trigger pressed, when there is one; from the rail's Start
 * session otherwise.
 */
export function newSession(
  prefill?: SpawnPrefill,
  anchor: HTMLElement | null = null
): void {
  const here =
    prefill?.projectId || prefill?.machineId || prefill?.cwd || prefill?.fork
      ? undefined
      : projectHere();
  spawning.prefill = here ? { ...prefill, projectId: here } : prefill;
  spawning.anchor = anchor;
  spawning.shown = null;
  spawning.opening += 1;
  spawning.open = true;
}

/**
 * New Session as the person opens it, naming nothing of their own (Start
 * session, ⇧⌘N, the strip's "+"): on the start they left running or failed,
 * where one stands, `prefill` waiting for the form's Start another session.
 * An opener that asks for something (a project's, a fork, a refused send's
 * words) gets just that ({@link newSession}).
 */
export function openNewSession(
  prefill?: SpawnPrefill,
  anchor: HTMLElement | null = null
): void {
  newSession(prefill, anchor);
  spawning.shown = leftStart()?.id ?? null;
}

/** The form opened on the parked start `id`, as the person left it. */
export function showStart(id: string): void {
  spawning.anchor = null;
  spawning.shown = id;
  spawning.opening += 1;
  spawning.open = true;
}

/**
 * Forks `source` ({@link forkSession}): the fork's answer, or null when it
 * has no mode to run in and the New Session form has opened on it instead,
 * at `anchor` when the press has one to hang from, its machine and folder
 * set, as a spin-off, Start waiting for a mode. A start never refuses for a
 * form nobody was shown.
 */
export async function startFork(
  source: ForkSource,
  anchor: HTMLElement | null = null
): Promise<Bounded<string> | null> {
  const forked = await forkSession(source);
  if (forked.kind !== "unchosen") {
    return forked;
  }
  newSession(
    {
      machineId: source.machineId,
      cwd: source.cwd,
      spinOff: true,
      fork: source,
    },
    anchor
  );
  return null;
}
