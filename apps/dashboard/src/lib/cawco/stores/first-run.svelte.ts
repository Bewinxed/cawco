/**
 * A hub's onboarding, as the hub keeps it (`/api/first-run`): whether it is
 * still owed (first-run/Onboarding), as the server read it for the first
 * paint until this page ends it, and whether the fleet's first machine was
 * welcomed, so Caw's arrival plays once, whichever browser sees it.
 */
import { detach } from "@cawco/core/detach";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { page } from "$app/state";

export interface FirstRunView {
  machineWelcomed: boolean;
  owed: boolean;
}

const state = $state<{ leaving: boolean; over: boolean; welcomed: boolean }>({
  leaving: false,
  over: false,
  welcomed: false,
});

const served = (): FirstRunView | null => page.data.firstRun ?? null;

export const firstRun = {
  /** The dashboard's front door is the onboarding: nothing was ever started here, and nobody skipped it. */
  get owed(): boolean {
    return !state.over && served()?.owed === true;
  },
  /** Its first session opens under it: both stand until its words have landed there. */
  get leaving(): boolean {
    return state.leaving;
  },
  /** The first machine still waits for its welcome. */
  get welcomeOwed(): boolean {
    return !state.welcomed && served()?.machineWelcomed === false;
  },
};

/** The first machine is welcomed now: kept on the hub. */
export function machineWelcomed(): void {
  state.welcomed = true;
  detach(
    hubData(hub.api["first-run"]["machine-welcomed"].post()),
    "keep the first machine's welcome"
  );
}

/** The first session is there: the app comes in under the onboarding. */
export function firstRunLeaves(): void {
  state.leaving = true;
}

/** This page is past the onboarding: its first session is open, or it was skipped. */
export function firstRunOver(): void {
  state.over = true;
  state.leaving = false;
  detach(
    hubData(hub.api["first-run"].ended.post()),
    "keep that the onboarding is over"
  );
}
