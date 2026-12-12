/**
 * The update toast: what an open page does once the dashboard's server runs
 * a newer build than the page (served-build.svelte.ts `newerBuild`). Owner:
 * "update toast, update now, update when idle? default to idle". It used to
 * reload every open tab by itself 30 s after the last input, under whatever
 * the person was doing.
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
 * A page whose wire is older than the hub's is offered it the same way: it
 * has stopped reading the hub (hub/socket.svelte.ts `olderThanHub`), and the
 * connection band says so over it. A page reloaded once for this build that
 * came back on its own build is not offered it again ({@link reloadedFor}):
 * the reload would only load this build again.
 */

import { detach } from "@cawco/core/detach";
import { AWAY_AFTER_DEFAULT_MS } from "@cawco/core/notifications";
import { updatesWords } from "@cawco/core/words/updates";
import { untrack } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import { claimPrimary, primaryLook } from "#lib/components/ui/button/index.js";
import { IconDownload } from "#lib/icons.js";
import { toast } from "#lib/platform/toasts.js";
import { person } from "../person.svelte";
import {
  lastInputAt,
  leaveForBuild,
  reloadedFor,
  unsavedWords,
} from "../reload.svelte";
import { newerBuild } from "../served-build.svelte";
import { ahead } from "../stores/clock.svelte";

/** The toast's one id: a second build changes it in place. */
const UPDATE_TOAST = "cawco-update-ready";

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
 */
const away = (): boolean => {
  const { view } = person;
  if (view?.state !== "away" || view.manual) {
    return false;
  }
  const input = lastInputAt();
  return input === null || !ahead(input + view.awayAfterMs);
};

/** A reload for the new build is on its way. */
let going = false;
/** The toast was put away (Update when idle, or swiped): it is not put up again on this page. */
let waived = false;

async function go(build: string, chosen: boolean): Promise<void> {
  if (going) {
    return;
  }
  going = true;
  going = await leaveForBuild(build, chosen);
}

/** Puts the toast up, or changes it in place, saying the away clock in `minutes`. */
function offer(minutes: number): void {
  toast(updatesWords.pageReady, {
    id: UPDATE_TOAST,
    icon: IconDownload,
    description: updatesWords.pageUpdatesItself(minutes),
    duration: Number.POSITIVE_INFINITY,
    // The words take the toast's first line whole, the two acts the second
    // at its trailing edge, together: sonner gives each button an auto
    // leading margin, so the second's is taken back. The acts are the kit's
    // `sm` buttons (the update toast's surface brief, Update toast): Update
    // now its primary, merged over the toaster's neutral (platform/toasts.ts
    // `dressToastButtonsWith`), Update when idle the toaster's neutral.
    classes: {
      toast: "flex-wrap",
      content: "basis-full",
      actionButton: primaryLook(claimPrimary(), {
        size: "sm",
        class: "toast-act-flush",
      }),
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
  });
}

/** Runs the toast and the idle reload; called inside the root layout's update watch (`$effect.root`). */
export function watchUpdateToast(): void {
  /** The build the page is offered, or null. */
  const due = $derived.by(() => {
    const build = newerBuild();
    return build === null || reloadedFor(build) ? null : build;
  });

  $effect(() => {
    const build = due;
    const minutes = Math.round(
      (person.view?.awayAfterMs ?? AWAY_AFTER_DEFAULT_MS) / 60_000
    );
    untrack(() => {
      if (build === null) {
        toast.dismiss(UPDATE_TOAST);
      } else if (!waived) {
        offer(minutes);
      }
    });
  });

  // The idle reload: each time the page goes idle while a build is due.
  $effect(() => {
    const build = due;
    if (build === null || !(inBackground() || away())) {
      return;
    }
    untrack(() => {
      if (!unsavedWords()) {
        detach(go(build, false), "go");
      }
    });
  });
}
