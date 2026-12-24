/**
 * One account signing in on one machine with its provider's device code:
 * the machine starts the provider's own sign-in and answers a code, the
 * person enters it on any device, and the hub waits (a minute at a time)
 * for the machine to say who it signed in as. A code is only ever minted by
 * a press: nothing starts on open. The setup's machine rows and the account
 * page's popover both draw this (DevicePanel).
 *
 * The wait belongs to the flow, not to whatever draws it: a popover put
 * away leaves it waiting (flows.svelte.ts keeps it), and a reload takes up
 * the code the hub kept (`resume`) and waits on it again.
 */
import type {
  AccountJoined,
  PendingAccountSignin,
  ProviderSigninChallenge,
  ProviderSigninResult,
} from "@cawco/core/accounts";
import { detach } from "@cawco/core/detach";
import { accountsWords } from "@cawco/core/words/accounts";
import { failureWords } from "#lib/platform/hub-read.js";
import {
  awaitCodexSignin,
  awaitDeviceSignin,
  beginCodexSignin,
  beginDeviceSignin,
} from "../stores/accounts.svelte";
import { comesBack, onThisComputer } from "./comes-back";

/** The hub's asks a device-code sign-in makes: mint a code, wait on it. */
export interface DeviceAsks {
  begin: (id: string, machineId: string) => Promise<ProviderSigninChallenge>;
  /** The same sign-in by a link whose approval comes back to the machine, for a browser there; absent for one with none. */
  beginHere?: (
    id: string,
    machineId: string
  ) => Promise<ProviderSigninChallenge>;
  wait: (id: string, machineId: string) => Promise<ProviderSigninResult>;
}

/** The provider's own sign-in into the account's store (pi-ai's, for pi and OpenCode). */
const providerAsks: DeviceAsks = {
  begin: beginDeviceSignin,
  wait: awaitDeviceSignin,
};

/** Codex's own sign-in into the account's Codex home on the machine. */
export const codexAsks: DeviceAsks = {
  begin: (id, machineId) => beginCodexSignin(id, machineId),
  beginHere: (id, machineId) => beginCodexSignin(id, machineId, true),
  wait: awaitCodexSignin,
};

export type DevicePhase =
  "idle" | "starting" | "waiting" | "expired" | "signed-in" | "mismatch";

const deviceCode = (
  challenge: ProviderSigninChallenge
): challenge is Extract<ProviderSigninChallenge, { userCode: string }> =>
  "userCode" in challenge;

export class DeviceFlow {
  phase = $state<DevicePhase>("idle");
  code = $state<string | null>(null);
  url = $state<string | null>(null);
  /** The approval comes back to the machine by itself (`url` is that link): there is no code. */
  waits = $state(false);
  /** When the code lapses, epoch ms. */
  expiresAt = $state(0);
  /** Who the machine signed in as, once it has. */
  email = $state<string | null>(null);
  /** The sign-in came out as an account the hub already had: it is that account's now. */
  joined = $state<AccountJoined | null>(null);
  /** The hub's refusal, in its own words. */
  problem = $state<string | null>(null);
  /** The clock the countdown reads, ticking each second while a code waits. */
  now = $state(Date.now());

  readonly #account: () => Promise<string>;
  readonly #machineId: string;
  readonly #asks: DeviceAsks;
  /** Bumped by every start and by dispose: an older wait stops asking. */
  #round = 0;
  #tick: ReturnType<typeof setInterval> | undefined;

  constructor(
    account: () => Promise<string>,
    machineId: string,
    asks: DeviceAsks = providerAsks
  ) {
    this.#account = account;
    this.#machineId = machineId;
    this.#asks = asks;
  }

  /** This sign-in can finish in a browser on its machine, and this may be that browser. */
  get here(): boolean {
    return this.#asks.beginHere !== undefined && onThisComputer();
  }

  /** A code is shown and waited on, or being asked for. */
  get live(): boolean {
    return this.phase === "starting" || this.phase === "waiting";
  }

  /**
   * Takes up the code the hub kept for this sign-in (a reload, or a screen
   * opened after it started) and waits on it again: the same code, never a
   * new one.
   */
  resume(pending: PendingAccountSignin | undefined): void {
    if (this.phase !== "idle" || !pending || pending.expiresAt <= Date.now()) {
      return;
    }
    const { challenge } = pending;
    this.#round += 1;
    const round = this.#round;
    this.phase = "starting";
    this.problem = null;
    detach(
      this.#shows(challenge, round)
        .then(async (shown) => {
          if (shown) {
            await this.#wait(await this.#account(), round);
          } else if (round === this.#round) {
            this.phase = "idle";
          }
        })
        .catch((error: unknown) => this.#failed(error, round)),
      "take up the sign-in"
    );
  }

  /** Draws `challenge`: its code, or the link that comes back to this browser; false for a link that doesn't. */
  async #shows(
    challenge: ProviderSigninChallenge,
    round: number
  ): Promise<boolean> {
    if (deviceCode(challenge)) {
      this.code = challenge.userCode;
      this.url = challenge.verificationUrl;
      this.expiresAt = challenge.expiresAt;
      this.waits = false;
      this.phase = "waiting";
      this.#clock(true);
      return true;
    }
    const { here } = challenge;
    if (!(here && (await comesBack(here))) || round !== this.#round) {
      return false;
    }
    this.code = null;
    this.url = here;
    this.expiresAt = Number.POSITIVE_INFINITY;
    this.waits = true;
    this.phase = "waiting";
    return true;
  }

  #failed(error: unknown, round: number): void {
    if (round === this.#round) {
      this.#clock(false);
      this.code = null;
      this.waits = false;
      this.phase = "idle";
      this.problem = failureWords(error);
    }
  }

  /**
   * Starts the sign-in on the machine and waits for it: by the link that
   * comes back to a browser there, opened in the press itself, where this is
   * one; else a code, minted and waited for until it is entered.
   */
  async start(): Promise<void> {
    if (this.phase === "starting" || this.phase === "waiting") {
      return;
    }
    if (this.here && (await this.#startHere())) {
      return;
    }
    await this.#startCode();
  }

  /** A code after all, where the approval didn't come back. */
  async useCode(): Promise<void> {
    this.#round += 1;
    this.phase = "idle";
    this.waits = false;
    this.url = null;
    await this.#startCode();
  }

  /** The link's way; false where it didn't start here (its listener's port taken, a page forwarded from another computer), which leaves the code. */
  async #startHere(): Promise<boolean> {
    // Before any await: a tab opened after one is a popup the browser blocks.
    const tab = window.open("about:blank", "_blank");
    this.#round += 1;
    const round = this.#round;
    this.phase = "starting";
    this.problem = null;
    let id = "";
    try {
      id = await this.#account();
      const challenge = await this.#asks.beginHere?.(id, this.#machineId);
      if (!(challenge && (await this.#shows(challenge, round)))) {
        tab?.close();
        this.phase = "idle";
        return false;
      }
    } catch {
      tab?.close();
      this.phase = "idle";
      return false;
    }
    if (tab && this.url) {
      tab.opener = null;
      tab.location.href = this.url;
    }
    try {
      await this.#wait(id, round);
    } catch (error) {
      this.#failed(error, round);
    }
    return true;
  }

  async #startCode(): Promise<void> {
    this.#round += 1;
    const round = this.#round;
    this.phase = "starting";
    this.problem = null;
    try {
      const id = await this.#account();
      const challenge = await this.#asks.begin(id, this.#machineId);
      if (round !== this.#round) {
        return;
      }
      if (!(await this.#shows(challenge, round))) {
        this.phase = "idle";
        this.problem = accountsWords.device.notACode;
        return;
      }
      await this.#wait(id, round);
    } catch (error) {
      this.#failed(error, round);
    }
  }

  async #wait(id: string, round: number): Promise<void> {
    while (round === this.#round) {
      const result = await this.#asks.wait(id, this.#machineId);
      if (round !== this.#round) {
        return;
      }
      if (result.state === "pending") {
        if (Date.now() >= this.expiresAt) {
          this.#end("expired");
          return;
        }
        continue;
      }
      if (result.state === "signed-in" || result.state === "mismatch") {
        this.email = result.email;
      }
      if (result.state === "signed-in") {
        this.joined = result.joined ?? null;
      }
      this.#end(result.state);
      return;
    }
  }

  #end(phase: Exclude<DevicePhase, "idle" | "starting" | "waiting">): void {
    this.#clock(false);
    this.phase = phase;
  }

  #clock(on: boolean): void {
    clearInterval(this.#tick);
    this.#tick = undefined;
    if (on) {
      this.now = Date.now();
      this.#tick = setInterval(() => {
        this.now = Date.now();
        if (this.phase === "waiting" && this.now >= this.expiresAt) {
          this.#round += 1;
          this.#end("expired");
        }
      }, 1000);
    }
  }

  /** Stops waiting (its account went away); the code lapses on its own. */
  dispose(): void {
    this.#round += 1;
    this.#clock(false);
  }
}
