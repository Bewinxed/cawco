/**
 * How a tab leaves for the build the dashboard's server runs.
 *
 * Every reload for a new build ends in {@link leaveForBuild}: the composers'
 * words written down, the change marked as reloaded for, then the page goes.
 * It acknowledges nothing: the landing's notes stand in Caw's panel on the
 * reloaded page until its ✕ (updates/update-notice.svelte.ts). Its callers
 * are the update toast (updates/update-toast.svelte.ts: Update now, or the
 * idle reload) and {@link updateNow}, for a page built for
 * an older wire than the hub's (`WIRE_PROTOCOL`, cawco/hub/socket.svelte.ts
 * `olderThanHub`): it hears and sends nothing more, and says so with Update
 * now beside it, in a conversation's connection row or the connection band, and
 * beside whatever it could not read or do for it (ui/try-again). It used to reload
 * by itself 30 s after the last key, under whoever was reading it, and the
 * toast it stood aside for never reached him (tsk-66).
 *
 * A reload at any moment is safe, since everything a person has in progress
 * comes back after it, save words no draft keeps ({@link unsavedWords}).
 */
import { detach } from "@cawco/core/detach";
import { PERSONS_INPUT, personsInput } from "@cawco/core/preview/routes";
import { on } from "svelte/events";
import { version } from "$app/env";
import { isLeaving, leaveThePage } from "./leaving";
import { newerBuild } from "./served-build.svelte";
import { store, stored } from "./storage";

/** Writes each composer's unsent words down; each resolves once they are stored. */
const flushes = new Set<() => Promise<void>>();

/**
 * Registers what writes a composer's unsent words down before a reload, and
 * marks its field with `data-keeps-draft`. Returns the release.
 */
export function keepsDrafts(flush: () => Promise<void>): () => void {
  flushes.add(flush);
  return () => {
    flushes.delete(flush);
  };
}

const TEXT_INPUTS = new Set([
  "email",
  "number",
  "password",
  "search",
  "tel",
  "text",
  "url",
]);

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

const typed = (element: Element | null): element is Field =>
  element instanceof HTMLElement &&
  (element.isContentEditable ||
    element.tagName === "TEXTAREA" ||
    (element instanceof HTMLInputElement && TEXT_INPUTS.has(element.type)));

const textOf = (field: Field): string =>
  "value" in field && typeof field.value === "string"
    ? field.value
    : (field.textContent ?? "");

/** Each field typed in, with what it held when it was first focused. */
const started = new Map<Field, string>();

/**
 * The person's last input in this tab, a preview frame's included, or the
 * page shown again ({@link startReload}), epoch ms; null until the first
 * since the page loaded, as a load is no input (a tab reloads itself for a
 * new build). The tab's presence beat says it (presence.ts `idleMs`).
 */
let inputAt: number | null = null;
const inputHeard = new Set<(at: number, before: number | null) => void>();

/** The person's last input in this tab ({@link inputAt}); null before any. */
export const lastInputAt = (): number | null => inputAt;

/** Hears each input in this tab: when, and the one before it (null for the first). */
export function onInput(
  listener: (at: number, before: number | null) => void
): () => void {
  inputHeard.add(listener);
  return () => {
    inputHeard.delete(listener);
  };
}

/**
 * The person's hand on this tab, now: heard on this page, or told by a preview
 * frame's overlay (`PAGE_TOUCHED_MESSAGE`, each frame's own message handler),
 * since input in a frame of another origin never reaches the page around it,
 * and someone working in a preview would otherwise look idle.
 */
export function heardInput(): void {
  const before = inputAt;
  inputAt = Date.now();
  for (const listener of inputHeard) {
    listener(inputAt, before);
  }
}

/**
 * The person's hand on this page, heard from now on, and each field's words
 * as the person first focused it (what a reload would lose is what they
 * typed since). The app starts it once (start.ts `startApp`); importing this
 * module starts nothing, and until the start the page hears no input but
 * what a preview frame tells it, and a reload finds no field changed.
 * Returns its stop.
 */
export function startReload(): () => void {
  const touched = (event: Event) => {
    if (personsInput(event)) {
      heardInput();
    }
  };
  const offs = PERSONS_INPUT.map((kind) =>
    on(window, kind, touched, { capture: true, passive: true })
  );
  // The page shown again is the person's own act: an app opened from the
  // Home Screen, a tab picked, a screen unlocked. Heard as input, the hub
  // learns they are back before they touch anything (presence.ts
  // `touched`), and nothing here takes its away, said while they were
  // gone, for idle under them (update-toast.svelte.ts `away`).
  offs.push(
    on(document, "visibilitychange", () => {
      if (document.visibilityState === "visible") {
        heardInput();
      }
    }),
    on(window, "pageshow", (event) => {
      if (event.persisted) {
        heardInput();
      }
    })
  );
  offs.push(
    on(
      window,
      "focusin",
      (event) => {
        const field = event.target instanceof Element ? event.target : null;
        if (typed(field) && !started.has(field)) {
          started.set(field, textOf(field));
        }
      },
      { capture: true }
    )
  );
  return () => {
    for (const off of offs) {
      off();
    }
  };
}

/**
 * A surface that stands until it is closed, whose fields nothing keeps: a
 * dialog or a sheet, a popover (bits-ui's content has no role of its own).
 * A menu or a list to pick from holds no words, and the reload only
 * closes it.
 */
const STANDING = [
  "dialog[open]",
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-popover-content][data-state="open"]',
].join(", ");

/**
 * Words a reload would lose: a field outside every composer and comment
 * (each writes its words down as they are typed and before this tab reloads,
 * `keepsDrafts`), still on the page, holding other text than it did when it
 * was first focused, that has the keyboard (a field that commits as it is
 * left, a task's or a session's name, has not yet) or stands in an open
 * dialog, sheet, popover or drawer. A field left with its words outside
 * those has committed them as it was left, or is a search's.
 */
export function unsavedWords(): boolean {
  const active = document.activeElement;
  for (const [field, start] of started) {
    if (!field.isConnected) {
      started.delete(field);
      continue;
    }
    if (field.closest("[data-keeps-draft]") || textOf(field) === start) {
      continue;
    }
    if (field === active) {
      return true;
    }
    const surface = field.closest(STANDING);
    if (surface && surface.getClientRects().length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * The version change this tab last reloaded for (`<this build>→<served
 * build>`), kept in the tab's session storage so it outlives the reload. A
 * tab that comes back still on this build, with the server still naming that
 * same other build, has already been reloaded once for it: the reload handed
 * back the old build (a cache, a server still restarting, a preview whose
 * version check another server answered), and reloading again would only
 * loop. One reload per actual version change. Where the browser keeps no
 * session storage the mark does not read back, and the tab never reloads
 * itself: the toast's Update now still goes.
 */
const RELOADED_FOR = "cawco:reloaded-for";

const changeTo = (running: string): string => `${version}→${running}`;

/** This tab was reloaded once already for `running`, and came back on this build: another reload would only loop. */
export const reloadedFor = (running: string): boolean =>
  stored("session", RELOADED_FOR) === changeTo(running);

/** Update now, pressed: this tab leaves for the newer build. */
export const updateNow = (): void => {
  const build = newerBuild();
  if (build !== null) {
    detach(leaveForBuild(build, true), "update now");
  }
};

/**
 * The one way a tab leaves for `running`, the build the dashboard's server
 * runs: every composer's words written down, the change marked as
 * reloaded for ({@link RELOADED_FOR}), then the page reloads, at the address
 * it stands on. `chosen`: the person asked for it, so it goes even where the
 * mark is not kept; by itself it does not, and answers false, as it could
 * otherwise go round. A page already going goes where it was going: hidden as
 * it leaves, it reads as idle, and a reload then took the person back to the
 * page they had just left by a link.
 */
export async function leaveForBuild(
  running: string,
  chosen: boolean
): Promise<boolean> {
  await Promise.allSettled([...flushes].map((flush) => flush()));
  if (isLeaving()) {
    return false;
  }
  store("session", RELOADED_FOR, changeTo(running));
  if (!(chosen || reloadedFor(running))) {
    return false;
  }
  leaveThePage(() => location.reload());
  return true;
}
