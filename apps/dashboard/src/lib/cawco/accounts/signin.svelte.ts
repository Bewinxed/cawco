/**
 * One account signing in on one machine, with Claude Code's own login there:
 * the hub asks the machine for the link, the link opens in a new tab, and
 * the machine says who it signed in as. In a browser on that machine the
 * approval comes back to the login by itself, and this waits for it
 * (`waits`); in any other, the code the page shows is pasted back. The
 * onboarding, the sign-in popover and the setup's machine rows draw this.
 *
 * The tab is opened in the press itself, blank, and sent to the link once
 * the machine answers: a tab opened after an `await` is a popup the
 * browser blocks.
 */
import type {
  AccountJoined,
  AccountSigninAnswer,
  PendingAccountSignin,
} from "@cawco/core/accounts";
import { readWithin } from "@cawco/core/bounded";
import { detach } from "@cawco/core/detach";
import { isLoopbackSource } from "@cawco/core/fleet";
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
  /** The link whose page shows a code; `url` is it, but while the sign-in `waits`. */
  readonly byCode: string | null;
  code: string;
  done: () => Promise<void>;
  /** Who it signed in as, where the sign-in says. */
  readonly email?: string | null;
  open: () => Promise<void>;
  readonly phase: SigninPhase;
  readonly problem: string | null;
  readonly url: string | null;
  /** The code is pasted after all, from the page at `byCode`: the approval didn't come back. */
  useCode: () => void;
  /** The approval comes back by itself: there is no code to paste. */
  readonly waits: boolean;
}

/** How long the login's own listener has to answer this browser, on one machine with it. Our call. */
const REACH_MS = 1000;

/**
 * Whether this browser is on the machine that signs in: the page is this
 * computer's own, and what listens for `link`'s approval answers it (a page
 * forwarded from another computer finds nothing there). Asked nothing but
 * whether it is there: any path but the approval's own is a 404 to it.
 */
async function comesBack(link: string): Promise<boolean> {
  const back = URL.parse(
    URL.parse(link)?.searchParams.get("redirect_uri") ?? ""
  );
  if (!(back && isLoopbackSource(location.href))) {
    return false;
  }
  const asked = await readWithin(REACH_MS, (signal) =>
    fetch(back.origin, { mode: "no-cors", signal })
  ).catch(() => null);
  return asked?.kind === "answered";
}

/** How long to leave the hub, once it went unheard, before it is asked again. Our call. */
const AGAIN_MS = 2000;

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
  /** The approval comes back to the machine by itself (`url` is that link). */
  waits = $state(false);
  byCode = $state<string | null>(null);
  /** Bumped by each link: an older one's wait stops asking. */
  #round = 0;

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
    this.phase = "opening";
    detach(this.#take(pending.challenge), "take up the sign-in");
  }

  /** Asks the machine for the link and opens it in a new tab. */
  async open(): Promise<void> {
    if (this.busy) {
      return;
    }
    const opened = openSigninTab(async () => {
      await this.#take(
        await beginSignin(await this.#account(), this.#machineId)
      );
      return { url: this.url ?? "" };
    });
    this.phase = "opening";
    this.problem = null;
    try {
      await opened;
    } catch (error) {
      this.phase = this.url ? "ready" : "idle";
      this.problem = failureWords(error);
    }
  }

  /** The sign-in's link for this browser: the one that comes back by itself, waited on, where it can. */
  async #take({ here, url }: { here?: string; url: string }): Promise<void> {
    this.#round += 1;
    const round = this.#round;
    const back = here !== undefined && (await comesBack(here));
    if (round !== this.#round) {
      return;
    }
    this.byCode = url;
    this.waits = back;
    this.url = back ? here : url;
    this.phase = "ready";
    if (back) {
      detach(this.#wait(round), "wait for the approval");
    }
  }

  /** To the page that shows a code, in place of the one that comes back; either finishes the sign-in. */
  useCode(): void {
    if (this.byCode) {
      this.waits = false;
      this.url = this.byCode;
    }
  }

  async #wait(round: number): Promise<void> {
    while (round === this.#round) {
      try {
        const id = await this.#account();
        const result = await completeSignin(id, this.#machineId);
        if (round !== this.#round) {
          return;
        }
        if (result.state !== "pending") {
          this.#came(result);
          return;
        }
      } catch (error) {
        if (round !== this.#round) {
          return;
        }
        if (!unreachable(error)) {
          this.#spent(failureWords(error));
          return;
        }
        await new Promise((again) => setTimeout(again, AGAIN_MS));
      }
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
      this.#came(await completeSignin(id, this.#machineId, code));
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

  /** What the machine says it came to: signed in, or as someone else; anything else, it didn't take. */
  #came(result: AccountSigninAnswer): void {
    if (result.state !== "signed-in" && result.state !== "mismatch") {
      this.#spent(accountsWords.signin.refused);
      return;
    }
    this.#round += 1;
    this.email = result.probe?.identity?.email ?? null;
    this.joined = result.joined ?? null;
    this.code = "";
    this.problem = null;
    this.phase = result.state;
  }

  /** The login took one code and ended on it (agent login.ts `finishSignIn`): its link is good for nothing more, so the way on is a new one. */
  #spent(problem: string): void {
    this.#round += 1;
    this.phase = "idle";
    this.waits = false;
    this.url = null;
    this.code = "";
    this.problem = problem;
  }

  /** Stops waiting: its account went away, or its outcome was read. */
  dispose(): void {
    this.#round += 1;
  }
}
