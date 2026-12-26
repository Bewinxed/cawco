/**
 * The update toast: what an open page does once the dashboard's server runs
 * a newer build than the page (served-build.svelte.ts `newerBuild`). Owner:
 * "update toast, update now, update when idle? default to idle". It used to
 * reload every open tab by itself 30 s after the last input, under whatever
 * the person was doing.
 *
 * It names the release that build shipped in and carries its notes
 * (`releaseOf`), so what is new is read before the reload; with no release
 * known (a checkout run from source, a hub not heard yet) it says when the
 * page updates by itself instead.
 *
 * One house toast (../toasts), by one id, so a second build landing while it
 * stands changes it in place and never stacks a second. It stands until it
 * is acted on or the page goes, with two acts:
 *
 * - **Update now** reloads at once (reload.svelte.ts `leaveForBuild`);
 * - **Update when idle** puts the toast away and leaves the page to the idle
 *   reload, which runs whatever was chosen, so no choice (or the toast swiped
 *   away) is the same as this one.
 *
 * Idle is the page in the background (`document.visibilityState` hidden) or
 * the person away by the presence model's own clock: the hub's rollup of
 * every device's input against the person's away clock (hub notifications.ts
 * `rollup`, its 10 s sweep), told to every page as its `person` frame
 * (person.svelte.ts `person.view`). Owner: "hook it into the idle timer that
 * is already there"; this page keeps no timer of its own. Appear away is the
 * person's word, not their absence (they may be at the page), so it is not
 * idle. Words a reload would lose (reload.svelte.ts `unsavedWords`) hold the
 * idle reload until the next time the page goes idle: DESIGN.md, "Don't let
 * a reload … cancel or lose work a surface started".
 *
 * The idle reload goes whenever the page is idle while a build is due, the
 * moment the toast goes up included: a build that lands while he is away
 * reloads the page under no one, and the landing's notes wait in Caw's
 * panel on the reloaded page (update-notice.svelte.ts). It used to count
 * only an idle that began after an input of his on this page while the
 * toast stood: a page he only looked at, or used from another app on the
 * same desk, never reloaded, the toast standing over an idle screen for as
 * long as he was gone (his report, nightly 6314).
 *
 * A page whose wire is older than the hub's (hub/socket.svelte.ts
 * `olderThanHub`) is offered it by what says it is out of date, its
 * conversation's connection row or the connection band, and gets no toast
 * beside it. It hears and sends nothing more, so there is nothing on it to
 * stay for: it reloads by itself as soon as the person's hand rests
 * ({@link handRests}). Owner, 2026-12-26: "if this page is out of date why
 * don't you just auto reload". A page reloaded once for this build that
 * came back on its own build is not offered it again ({@link reloadedFor}):
 * the reload would only load this build again.
 */

import { detach } from "@cawco/core/detach";
import { AWAY_AFTER_DEFAULT_MS } from "@cawco/core/notifications";
import { updatesWords } from "@cawco/core/words/updates";
import { type Component, untrack } from "svelte";
import { on } from "svelte/events";
import { createSubscriber } from "svelte/reactivity";
import { claimPrimary, primaryLook } from "#lib/components/ui/button/index.js";
import { IconDownload } from "#lib/icons.js";
import {
  lastInputAt,
  leaveForBuild,
  onInput,
  reloadedFor,
  unsavedWords,
} from "#lib/platform/reload.svelte.js";
import {
  checkServedBuild,
  newerBuild,
} from "#lib/platform/served-build.svelte.js";
import { toast } from "#lib/platform/toasts.js";
import { connectionStore } from "../hub/socket.svelte";
import { person } from "../person.svelte";
import { boardStore } from "../stores/board.svelte";
import { ahead } from "../stores/clock.svelte";
import { type BuildRelease, releaseOf } from "./model";
import UpdateToastNotes from "./UpdateToastNotes.svelte";

/** The toast's one id: a second build changes it in place. */
export const UPDATE_TOAST = "cawco-update-ready";

/** The page's visibility, read reactively. */
const visibility = createSubscriber((changed) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
});

const inBackground = (): boolean => {
  visibility();
  return document.visibilityState === "hidden";
};

/**
 * The person is away by the presence model's clock (not by Appear away), and
 * by this page's own input too: the hub's away is no input on any device
 * for the away clock (hub notifications.ts `rollup`), and input this page
 * heard within it is input on a device that the hub's word may not hold
 * yet. A page shown again is the person's input (reload.svelte.ts
 * `startReload`); its socket reaches the hub again behind it, and the board
 * the hub sends first still says away, its answer to the page's return
 * coming a round trip later. Read against the page's time of arrival
 * instead, that away reloaded the page the person had just opened, a
 * moment after it reconnected (owner's report, 2026-12-12). The page's
 * clock turns ({@link ahead}), so an away that stands past this page's
 * own clock is idle from then on.
 *
 * A page older than the hub ({@link connectionStore} `olderWire`) hears none of its
 * words, so what it holds of the person is what stood when it stopped: its
 * own input alone says it there, from its load when it had none.
 */
const away = (): boolean => {
  const { view } = person;
  const input = lastInputAt();
  if (connectionStore.olderWire) {
    const since = input ?? performance.timeOrigin;
    return !ahead(since + (view?.awayAfterMs ?? AWAY_AFTER_DEFAULT_MS));
  }
  if (view?.state !== "away" || view.manual) {
    return false;
  }
  return input === null || !ahead(input + view.awayAfterMs);
};

/** How long after the last key, press or scroll a page older than the hub waits before it reloads. */
const HAND_RESTS_MS = 2000;

/** The person's hand has rested since its last input, at `input`. */
const handRests = (input: number): boolean => !ahead(input + HAND_RESTS_MS);

/** A reload for the new build is on its way. */
let going = false;
/**
 * The toast was put away (Update when idle, or swiped): it is not put up
 * again on this page, until a part of the page wanted for the first time
 * doesn't load ({@link watchUpdateToast}): its build's files are gone, and
 * the update alone brings it.
 */
let waived = $state(false);

async function go(build: string, chosen: boolean): Promise<void> {
  if (going) {
    return;
  }
  going = true;
  going = await leaveForBuild(build, chosen);
}

/** sonner draws a description component with props of its own, so the notes are bound here. */
const notesOf =
  (source: string): Component =>
  (internals) =>
    UpdateToastNotes(internals, { source });

/**
 * Puts the toast up, or changes it in place: the release and its notes, or
 * the away clock in `minutes` when no notes are known. `toasterId` names the
 * toaster it goes to, the app's one when absent.
 */
export function offer(
  minutes: number,
  release: BuildRelease | null,
  toasterId?: string
): void {
  toast(
    release ? updatesWords.ready(release.version) : updatesWords.pageReady,
    {
      id: UPDATE_TOAST,
      toasterId,
      icon: IconDownload,
      description: release?.notes
        ? notesOf(release.notes.full)
        : updatesWords.pageUpdatesItself(minutes),
      duration: Number.POSITIVE_INFINITY,
      // The acts are the kit's
      // `sm` buttons (the update toast's surface brief, Update toast): Update
      // now its primary, merged over the toaster's neutral (platform/toasts.ts
      // `dressToastButtonsWith`), Update when idle the toaster's neutral.
      classes: {
        actionButton: primaryLook(claimPrimary(), { size: "sm" }),
      },
      cancel: {
        label: updatesWords.updateWhenIdle,
        onClick: () => {
          waived = true;
        },
      },
      action: {
        label: updatesWords.updateNow,
        onClick: (event) => {
          // The toast stands until the page goes.
          event.preventDefault();
          const build = newerBuild();
          if (build !== null) {
            detach(go(build, true), "go");
          }
        },
      },
      onDismiss: () => {
        waived = true;
      },
    }
  );
}

/** Runs the toast and the idle reload; called inside the root layout's update watch (`$effect.root`). */
export function watchUpdateToast(): void {
  // Vite's word for an `import()` that failed, whoever asked for it and
  // whether or not it says so (vite.dev/guide/build, "Load Error Handling").
  $effect(() =>
    on(window, "vite:preloadError", () => {
      waived = false;
      detach(checkServedBuild(), "checkServedBuild");
    })
  );

  /** The build the page is offered, or null. */
  const due = $derived.by(() => {
    const build = newerBuild();
    return build === null || reloadedFor(build) ? null : build;
  });

  /** The release that build shipped in, by its words: the board's every frame makes the machines anew, and the toast changes only when they do. */
  const release = $derived(
    due === null ? null : JSON.stringify(releaseOf(due, boardStore.machines))
  );

  $effect(() => {
    const build = due;
    const said = release;
    const older = connectionStore.olderWire;
    const putAway = waived;
    const minutes = Math.round(
      (person.view?.awayAfterMs ?? AWAY_AFTER_DEFAULT_MS) / 60_000
    );
    untrack(() => {
      if (build === null) {
        toast.dismiss(UPDATE_TOAST);
      } else if (older) {
        // What says the page is out of date offers it, in one place.
        toast.dismiss(UPDATE_TOAST);
      } else if (!putAway) {
        offer(minutes, said === null ? null : JSON.parse(said));
      }
    });
  });

  /** The last input heard while words a reload would lose held it on a page older than the hub. */
  let heldAt = $state(0);

  // The idle reload: each time the page goes idle while a build is due; on a
  // page older than the hub, once the person's hand rests.
  $effect(() => {
    const build = due;
    const older = connectionStore.olderWire;
    if (
      build === null ||
      !(
        inBackground() ||
        away() ||
        (older && handRests(Math.max(heldAt, lastInputAt() ?? 0)))
      )
    ) {
      return;
    }
    return untrack(() => {
      if (!unsavedWords()) {
        detach(go(build, false), "go");
        return;
      }
      return older
        ? onInput((at) => {
            heldAt = at;
          })
        : undefined;
    });
  });
}
