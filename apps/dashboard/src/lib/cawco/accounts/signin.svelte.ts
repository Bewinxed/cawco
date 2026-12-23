/**
 * One account signing in on one machine, with Claude Code's own login there:
 * the hub asks the machine for the link, the link opens in a new tab, the
 * code it shows is pasted back, and the machine says who it signed in as.
 * The sign-in popover and the setup's machine rows both draw this.
 *
 * The tab is opened in the press itself, blank, and sent to the link once
 * the machine answers: a tab opened after an `await` is a popup the
 * browser blocks.
 */
import type { AccountJoined, PendingAccountSignin } from "@cawco/core/accounts";
import { accountsWords } from "@cawco/core/words/accounts";
import { failureWords, unreachable } from "#lib/platform/hub-read.js";
import { beginSignin, completeSignin } from "../stores/accounts.svelte";

export type SigninPhase =
  "idle" | "opening" | "ready" | "checking" | "signed-in" | "mismatch";

/**
 * What SigninPanel draws: a sign-in by a link and the code its page shows,
 * pasted back: an account's (`SigninFlow`).
 */
export interface PasteSignin {
  code: string;
  done: () => Promise<void>;
  /** Who it signed in as, where the sign-in says. */
  readonly email?: string | null;
  open: () => Promise<void>;
  readonly phase: SigninPhase;
  readonly problem: string | null;
  readonly url: string | null;
}

/**
 * Opens a sign-in's link in a new tab: the tab opens in the press itself,
 * blank, and goes to the link `ask` answers (a tab opened after an `await`
 * is a popup the browser blocks); refused, the tab closes and the refusal
 * is thrown. Call it before any `await` of the press.
 */
async function openSigninTab<T extends { url: string }>(
  ask: () => Promise<T>
): Promise<T> {
  const tab = window.open("about:blank", "_blank");
  try {
    const answer = await ask();
    if (tab) {
      tab.opener = null;
      tab.location.href = answer.url;
    }
    return answer;
  } catch (error) {
    tab?.close();
    throw error;
  }
}

export class SigninFlow implements PasteSignin {
  phase = $state<SigninPhase>("idle");
  /** The link Claude Code's login answered, once it has. */
  url = $state<string | null>(null);
  code = $state("");
  /** The hub's refusal, in its own words, for the field to show. */
  problem = $state<string | null>(null);
  /** Who the machine signed in as, once it has. */
  email = $state<string | null>(null);
  /** The sign-in came out as an account the hub already had: it is that account's now. */
  joined = $state<AccountJoined | null>(null);

  readonly #account: () => Promise<string>;
  readonly #machineId: string;

  /**
   * `account` answers the account's id, creating the account first where
   * the setup has not yet (it is made when its first link is asked for).
   */
  constructor(account: () => Promise<string>, machineId: string) {
    this.#account = account;
    this.#machineId = machineId;
  }

  get busy(): boolean {
    return this.phase === "opening" || this.phase === "checking";
  }

  /** The sign-in is under way: a link shown, its code not yet taken. */
  get live(): boolean {
    return this.phase === "opening" || this.phase === "ready" || this.busy;
  }

  /**
   * Takes up the link the hub kept for this sign-in (a reload, or a screen
   * opened after it started): the same link again, never a new one.
   */
  resume(pending: PendingAccountSignin | undefined): void {
    if (this.phase !== "idle" || !pending || !("url" in pending.challenge)) {
      return;
    }
    this.url = pending.challenge.url;
    this.phase = "ready";
  }

  /** Asks the machine for the link and opens it in a new tab. */
  async open(): Promise<void> {
    if (this.busy) {
      return;
    }
    const opened = openSigninTab(async () =>
      beginSignin(await this.#account(), this.#machineId)
    );
    this.phase = "opening";
    this.problem = null;
    try {
      const { url } = await opened;
      this.url = url;
      this.phase = "ready";
    } catch (error) {
      this.phase = this.url ? "ready" : "idle";
      this.problem = failureWords(error);
    }
  }

  /** Types the pasted code into the machine's login. */
  async done(): Promise<void> {
    const code = this.code.trim();
    if (this.busy || code === "") {
      return;
    }
    this.phase = "checking";
    this.problem = null;
    try {
      const id = await this.#account();
      const result = await completeSignin(id, this.#machineId, code);
      this.email = result.probe?.identity?.email ?? null;
      this.joined = result.joined ?? null;
      this.code = "";
      // Signed in, or signed in as someone else, is the machine's answer;
      // any other (signed out, or a code still waited on) the code didn't
      // take, and the field says so, as the app's does.
      if (result.state !== "signed-in" && result.state !== "mismatch") {
        this.#spent(accountsWords.signin.refused);
        return;
      }
      this.phase = result.state;
    } catch (error) {
      const said = failureWords(error);
      // Part of a code is refused before it is typed, and one the hub never
      // heard was not typed either: the link still waits for the whole of it.
      if (unreachable(error) || said.includes(accountsWords.signin.notWhole)) {
        this.phase = "ready";
        this.problem = said;
        return;
      }
      this.#spent(said);
    }
  }

  /** The login took one code and ended on it (agent login.ts `finishSignIn`): its link is good for nothing more, so the way on is a new one. */
  #spent(problem: string): void {
    this.phase = "idle";
    this.url = null;
    this.code = "";
    this.problem = problem;
  }
}
