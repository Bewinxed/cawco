/**
 * Every word Configure › Accounts says, on the dashboard and in the native
 * app alike: its list, an account's page and its machines' sign-ins, the
 * stepped setup, a provider's routing, the strategy figures, and the names
 * accounts, harnesses and colours go by.
 *
 * The dashboard imports this module; `bun run words` writes it into the app
 * as `Words.Accounts` (CawCoCore/Words.generated.swift) and `words:check`
 * fails the typecheck chain when that file is stale or when an Accounts file
 * on either side spells a word itself. Grouped by the web component that
 * shows each; a word marked "the app's alone" is one only the app says,
 * where the HIG asks for something the web does another way.
 */

import { andList } from "@cawco/providers/names";
import type {
  AccountHue,
  ColdMove,
  CompactMethod,
  PlacementStrategy,
} from "../accounts/kinds";
import { commonWords } from "./common";
import { pad2 } from "./helpers";

/** One strategy, as its card names it and its line explains it. */
export interface StrategyWords {
  id: PlacementStrategy;
  label: string;
  line: string;
}

/** One account colour, in the order the swatches offer them. */
export interface SwatchWords {
  hue: AccountHue;
  name: string;
}

export const accountsWords = {
  /** A session moved to another account, refused by the hub: what came of it, said after the hub's sentence (`hubRefusal`), naming the account it stays on. */
  notMovedThen: (account: string) => `so the session stayed on ${account}.`,
  /** Why an account's limits aren't known when no read of them failed: its last reading is too old to count (core `READING_COUNTS_MS`). It follows "could not be read: ". */
  limitsTooOld: "no machine it is signed in on has read them in the last hour",
  /** The account a session runs on, where its name isn't known yet. */
  itsAccount: "its account",
  /** A session's transcript line once it moved off an account a person removed (core `AccountMove` `removed`). */
  removedMove: (to: string, from: string) =>
    `Moved to ${to}: ${from} was removed`,
  /** The same move as a line's last clause says why it went. */
  removedFrom: (from: string) => `${from} was removed`,
  /**
   * A session's transcript line once it moved off an account a person signed
   * out on its machine, `machine` (core `AccountMove` `signedOut`,
   * `signedOutOn`); null for a line written before moves named it.
   */
  signedOutMove: (to: string, from: string, machine: string | null) =>
    `Moved to ${to}: ${from} was signed out on ${machine ?? "its machine"}`,
  /** The same move as a line's last clause says why it went. */
  signedOutFrom: (from: string, machine: string | null) =>
    `${from} was signed out on ${machine ?? "its machine"}`,
  /** Why a session moved off an account whose folder wasn't on its machine, as when its disk is away, as a line's last clause says it (core `AccountMove` `away`); its move line is "Moved to B: " and this. */
  awayFrom: (from: string, machine: string | null) =>
    `${from}’s folder isn’t on ${machine ?? "its machine"}`,
  /** Why a session moved off an account Claude Code refused for good, as a line's last clause says it; its move line is "Moved to B: " and this. */
  refusedFrom: (from: string) => `${from}’s sign-in was refused`,
  // ── The list (accounts/+page.svelte, AccountListRow) ──────────────────
  add: "Add account",
  addFirst: "Add your first account",
  /** The empty accounts page: what is missing, and why it matters. */
  none: "No accounts yet",
  noneLine: "Sessions run on a provider's account. Add one to start.",
  routing: "Routing",
  /** An account no machine has signed in yet, which has no name to go by. */
  notSignedInYet: "Not signed in yet",
  /** The same account where a sentence names it (core `accountName`). */
  unnamed: "an account not signed in yet",
  /** A key account with no nickname: its last four characters. */
  keyTail: (tail: string) => `••••${tail}`,
  /**
   * An Antigravity account's sign-in method, as its picker row and its
   * account name it (core harness/agy-account.ts `AgyMethod`): agy's four
   * ACP methods.
   */
  agyMethods: {
    "oauth-personal": "Antigravity with a Google account",
    "oauth-business": "Antigravity with Gemini Enterprise",
    "gemini-api-key": "Antigravity with a Gemini API key",
    "agent-platform": "Antigravity on Agent Platform",
  },
  /** What is wrong with an account, in its row's second line. */
  problem: {
    someoneElse: (machine: string) => `${machine} is signed in as someone else`,
    nowhere: "Not signed in on any machine",
    /**
     * The button under an account-wide refusal (the sign-in's `reason`, Claude
     * Code's own words, as the account's problem line): runs the hub's
     * check now, one turn as the account.
     */
    checkAgain: "Check again",
    /** That button while its check runs. */
    checking: "Checking…",
    /** Under the refusal once a check ran and Claude Code refused it again. */
    stillRefused: "Still refused",
    /** Under the refusal once a check gave no verdict (no machine answered), with why. */
    noVerdict: (why: string) => `Couldn't check: ${why}`,
    /**
     * Why a check gave no verdict, as `noVerdict`'s `why` (hub accounts.ts
     * `checkRefusal`, server.ts `checkRefused`); several machines' join with
     * "; ". A machine that didn't answer says the hub's machine fault, its
     * next step off.
     */
    checkWhy: {
      noMachine: "none of its machines is connected",
      notRun: (machine: string) => `${machine} didn't run it`,
      /** The same, with the error the machine gave. */
      notRunWith: (machine: string, error: string) =>
        `${machine} didn't run it (${error})`,
      said: (text: string, machine: string, error: string) =>
        `Claude Code said “${text}” on ${machine} (${error})`,
      answered: (error: string, machine: string) =>
        `Claude Code answered ${error} on ${machine}`,
    },
    missingOn: (machine: string, others: number) =>
      others === 0
        ? `Not signed in on ${machine}`
        : `Not signed in on ${machine} and ${others} other${others === 1 ? "" : "s"}`,
  },

  // ── Providers and harnesses (model.svelte.ts) ─────────────────────────
  /** Claude's two picker rows ("Claude", "Anthropic Console"), and its name. */
  claude: "Claude",
  anthropicConsole: "Anthropic Console",
  /** "Claude Code and OpenCode". */
  harnessList: (names: readonly string[]) => andList(names),

  // ── An account (AccountEditor) ────────────────────────────────────────
  editor: {
    /** What the editor's row is, for "That account is gone". */
    what: "account",
    nickname: "Nickname",
    save: commonWords.saveChanges,
    remove: "Remove account",
    removing: "Removing…",
    removeTitle: (name: string) => `Remove ${name}?`,
    /** What the removal reaches: the machines signed in to it, named. */
    removeBody: (machines: readonly string[], harnesses: string) =>
      machines.length > 0
        ? `${andList(machines)} ${machines.length === 1 ? "is" : "are"} signed in to it: ${machines.length === 1 ? "it signs" : "each signs"} it out of ${harnesses} and forgets it. New sessions stop being placed on it.`
        : "No machine is signed in to it. New sessions stop being placed on it.",
    /**
     * What the removal does with the sessions on it, after `removeBody`: how
     * many move to another account and how many no account can take.
     */
    removeSessions: (moving: number, staying: number) =>
      `${moving > 0 ? `${moving === 1 ? "1 session on it moves" : `${moving} sessions on it move`} to another account.` : ""}${moving > 0 && staying > 0 ? " " : ""}${staying > 0 ? `${staying === 1 ? "1 session on it has" : `${staying} sessions on it have`} no other account to go to and ${staying === 1 ? "stops" : "stop"} until one is signed in.` : ""}`,
    machines: "Machines",
    looks: "Looks",
    limits: "Limits",
    neverBackup: "Never use as a backup",
    /** At a plan limit with extra usage on (core `AtPlanLimit`): on, its sessions keep going there. */
    extraUsage: "Keep going on extra usage at a plan limit",
    extraUsageOn: "Its sessions carry on here, paid from its extra usage.",
    extraUsageOff:
      "Its sessions move to an account with plan room when that costs less than their next turn here.",
    /** Its floors (core `Account.reservePct`, `sessionReservePct`): nothing new is placed or moved onto it past them. */
    reserve: "Stop placing or moving new work past",
    reserveUnit: "% of the week",
    sessionReserve: "and past",
    sessionReserveUnit: "% of the 5-hour window",
    reserveInvalid:
      "A reserve is a whole number from 0 to 100. Empty it for none.",
    /** The app's alone: a field and its unit as VoiceOver reads them, one label. */
    fieldWithUnit: (label: string, unit: string) => `${label}, ${unit}`,
    /** The app's alone: a field whose text is not a whole number from 0 to 100. */
    invalid: "Invalid",
  },

  // ── An account's machines (AccountMachines) ───────────────────────────
  machines: {
    /** What a row says where the account is not signed in. */
    state: {
      "signed-out": "Not signed in",
      mismatch: "Signed in as someone else",
      offline: "Offline",
    },
    none: "No machine runs this account's agents yet.",
    signIn: "Sign in",
    sendKey: "Send key",
    /** A sign-in under way, its popover put away: one press opens it again as it was. */
    openSignIn: "Open sign-in",
    pasteCode: "Paste code",
    /** What a row says while its sign-in waits, the popover put away. */
    waitingCode: "Waiting for the code",
    waitingPaste: "Waiting for the pasted code",
    waitingApproval: "Waiting for your approval",
    /** The sign-in's label: "Sign in you@x.com on build-box". */
    signInOn: (verb: string, account: string, machine: string) =>
      `${verb} ${account} on ${machine}`,
    signOut: "Sign out on this machine",
    /** A ChatGPT account signed in for pi and OpenCode on a machine, and not yet for Codex. */
    codexOut: "Codex not signed in",
    /** Codex's own sign-in on a machine, signed out alone. */
    signOutCodex: "Sign Codex out on this machine",
    /**
     * A Codex row whose sign-out waits for the Codex sessions still running
     * on it there (hub limit-moves.ts `signOutCodex`): Codex signs out once
     * the last is at rest.
     */
    /** Takes that waiting sign-out back: Codex stays signed in there. */
    keepSignedIn: "Keep signed in",
    codexLeaving: (sessions: number) =>
      sessions === 0
        ? "Signing out…"
        : `Signs out once its ${sessions === 1 ? "session rests" : `${sessions} sessions rest`}`,
    /** Where a login moved into CawCo was found, in Home's notice of it. */
    foundOn: (machine: string) => `found on ${machine}`,
    /** A row's ⋯ menu's subject: "you@x.com on build-box". */
    accountOn: (account: string, machine: string) => `${account} on ${machine}`,
    /**
     * The app's alone: a sign-out running on its row. A machine's answer
     * takes a moment, and the HIG asks that a wait be shown where it was
     * asked (Feedback); the web's ⋯ menu closes on it and says nothing.
     */
    signingOut: "Signing out…",
    /**
     * The app's alone: the row's sign-in opens under it (a popover on a
     * phone is a sheet, which hides the row it is about), so its button
     * closes it again.
     */
    close: "Close",
    closeOn: (machine: string) => `Close the sign-in on ${machine}`,
  },

  // ── Claude Code's sign-in on a machine (SigninPanel, signin.svelte.ts) ─
  signin: {
    offline: (machine: string) =>
      `${machine} is offline. Sign in there once it's back.`,
    openLink: "Open sign-in link",
    opening: "Opening…",
    thenPaste: "then paste the code",
    /** In a browser on the machine: the approval comes back by itself. */
    approve: "Waiting for you to approve it there",
    useCode: "Use a code instead",
    /** Gemini Enterprise's: Google sends the browser back to the machine, whose address is pasted. */
    thenPasteAddress: "then paste the redirect URL",
    codeLabel: "Code from the sign-in page",
    /** Gemini Enterprise's field: the address the browser was sent back to. */
    addressLabel: "Redirect URL",
    codePlaceholder: "Code",
    done: "Done",
    checking: "Checking…",
    signedInAs: "Signed in as",
    /** Who it signed in as, when the machine did not say. */
    theAccount: "the account",
    mismatch: (machine: string, who: string | null, expected: string | null) =>
      `${machine} signed in as ${who ?? "another account"}, so it signed out again. Sign in as ${expected ?? "this account"} with a new link.`,
    /** A code the machine's login did not take. */
    refused:
      "That code didn't sign the machine in. Open the sign-in link again for a new code.",
    /** Part of the page's code: the machine's login still waits for the whole of it. */
    notWhole:
      "That's only part of the code. Copy all of it from the sign-in page, then paste it again.",
    /** A machine that answered a device code where a link was asked for. */
    notALink:
      "The machine answered a code, not a sign-in link. Update CawCo on it, then start again.",
  },

  // ── A device-code sign-in (DevicePanel, device.svelte.ts) ─────────────
  device: {
    start: "Start sign-in",
    again: "Start again",
    starting: "Starting…",
    copy: "Copy code",
    /** As the web's CopyButton says it, for as long as its check stands. */
    copied: "Copied",
    /** The code as a screen reader hears it. */
    said: (code: string) => `Code ${code}`,
    enterWithin: "Enter it within",
    /** How long is left to enter it: "4:05". */
    countdown: (minutes: number, seconds: number) =>
      `${minutes}:${pad2(seconds)}`,
    expired: "Code expired.",
    mismatch: (machine: string, who: string | null) =>
      `${machine} signed in as ${who ?? "another account"}, so it signed out again.`,
    notACode:
      "The machine answered a sign-in link, not a code. Update CawCo on it, then start again.",
    /** The text answer to a question the provider's sign-in asks. */
    answer: "Continue",
    answering: "Continuing…",
    /** Under a sign-in link: what to paste back once the page is done. */
    linked:
      "Sign in at the link, then paste the code or the address the page ends on.",
  },

  // ── A key account's key (KeyPanel) ────────────────────────────────────
  key: {
    label: "API key",
    placeholder: "Paste the key",
    show: "Show key",
    hide: "Hide key",
    /** The app's alone: the reveal toggle's state, as VoiceOver reads it. */
    shown: "Shown",
    machines: "Machines",
    offline: "Offline",
    send: "Send key",
    sending: "Sending…",
    sent: "Key sent",
    /** An Antigravity key method's press: the key, or none for Agent Platform, set up on the machines ticked. */
    connect: "Connect",
    connecting: "Connecting…",
    connected: "Connected",
    otherKey:
      "That's a different key from this account's; it was taken back off.",
    notTaken: "The machine didn't take the key.",
  },

  // ── Adding an account (AccountSetup) ──────────────────────────────────
  setup: {
    title: "Add account",
    /** An account whose setup was left before it was done, on its row in the list. */
    unfinished: (step: string) => `Setup not finished, left at ${step}`,
    steps: {
      provider: "Provider",
      signIn: "Sign in",
      nameIt: "Name it",
      yourSessions: "Your sessions",
      delegates: "Delegates",
      atLimit: "At the limit",
      done: "Done",
    },
    stepsLabel: "Steps",
    /** The app's alone: a step's state, as VoiceOver reads it (the web marks the current one `aria-current`). */
    stepPassed: "Done",
    stepCurrent: "Current step",
    back: "Back",
    next: "Continue",
    save: "Save account",
    openAccounts: "Open Accounts",
    chooseFirst: "Choose a provider first.",
    search: "Search providers",
    /** The picker's two groups, by how an account signs in. */
    pickSignin: "Sign in",
    pickKeys: "API keys",
    noMatch: (query: string) => `No provider matches “${query}”`,
    /** Why a row no machine can use is dimmed: "No machine runs OpenCode or pi". */
    noMachineRuns: (harnesses: readonly string[]) =>
      `No machine runs ${harnesses.join(" or ")}`,
    signedIn: "Signed in",
    /** A sign-in that came out as an account the hub already had: the setup carries on with that one. */
    joined: (who: string) =>
      `${who} was already one of your accounts, so this sign-in joined it. Naming it here renames that account.`,
    someoneElse: "Someone else",
    offline: "Offline",
    signIn: "Sign in",
    /** The app's row's Sign in, as VoiceOver reads it, and New Session's way out of a signed-out harness. */
    signInOn: (machine: string) => `Sign in on ${machine}`,
    codeFor: (machine: string) => `Code for ${machine}`,
    pasteCode: "Paste the code",
    /** Gemini Enterprise: the address the browser was sent back to, pasted in place of a code (words decided by Gemini 4 Neon, the project's `assets/b6a2f599/neon-ui-answer.md`). */
    addressFor: (machine: string) => `Redirect URL for ${machine}`,
    pasteAddress: "http://localhost:...",
    /** The Google Cloud project and location a Gemini Enterprise or Agent Platform account runs in. */
    gcpProject: "Google Cloud project",
    gcpLocation: "Location",
    /** What each field takes, in its own empty field. */
    gcpProjectExample: "my-project",
    gcpLocationExample: "us-central1",
    mismatch: (machine: string, who: string | null) =>
      `${machine} signed in as ${who ?? "another account"}, so it signed out again. Open the link again and sign in as the account you're adding.`,
    none: (harnesses: string) =>
      `No machine runs ${harnesses} yet. Install it on one, and it shows here.`,
    howItShows: "How it shows",
    nickname: "Nickname",
    optional: "optional",
    nicknamePlaceholder: "Leave empty to use the email",
    /** The app's alone: the nickname field as VoiceOver reads it. */
    nicknameSaid: "Nickname, optional",
    setUp: (first: string, second: string) =>
      `${first} and ${second} are set up`,
    withMoves: (line: string) => `${line}. Moves at the limit`,
  },

  // ── A provider's routing (RoutingEditor, StrategyPicker, OrderList) ───
  routingEditor: {
    /** What the editor's row is, for "That routing is gone". */
    what: "routing",
    title: (provider: string) => `${provider} routing`,
    save: "Save routing",
    whichSessions: "Which sessions",
    yours: "Your sessions",
    delegates: "Delegates",
    pinnedAccount: "Pinned account",
    /** A card as a screen reader hears it: "Spread: The account that lasts longest with the session on it". */
    card: (label: string, line: string) => `${label}: ${line}`,
    forks: "Forks start on their parent’s account, whatever the strategy.",
    /** Under the strategy cards while the figures draw the first few of `total` accounts: pressed, they draw every one. */
    showAll: (total: number) => `Show all ${total} accounts`,
    order: "Order: drag to change it",
    draggable: "draggable",
    place: (name: string, place: number, count: number) =>
      `${name}, place ${place} of ${count}. Arrow keys move it.`,
    /** The app's alone: VoiceOver moves a row with its Move up and Move down actions, not arrow keys. */
    placeSaid: (name: string, place: number, count: number) =>
      `${name}, place ${place} of ${count}`,
    moveUp: "Move up",
    moveDown: "Move down",
    /** "Pinned to you@gmail.com". */
    pinnedTo: (strategy: string, account: string) =>
      `${strategy} to ${account}`,
    /** "You: Pinned to you@gmail.com. Delegates: Soonest reset". */
    line: (yours: string, delegates: string) =>
      `You: ${yours}. Delegates: ${delegates}`,
  },

  /** The strategies, in the picker's order. */
  strategies: [
    { id: "pinned", label: "Pinned", line: "Always one account" },
    {
      id: "fill-first",
      label: "Fill first",
      line: "In your order; the next when one is blocked",
    },
    {
      id: "spread",
      label: "Spread",
      line: "The account that lasts longest with the session on it",
    },
    {
      id: "soonest-reset",
      label: "Soonest reset",
      line: "Whose window resets first",
    },
  ] satisfies StrategyWords[],

  // ── At the limit (AtLimitBlock) ───────────────────────────────────────
  atLimit: {
    head: "When a session hits its limit and another account is free",
    /**
     * The block's notice while the provider's saved policy can't be read
     * (core `ProviderRouting.atLimitUnread`: its fields that don't, as the
     * code): the settings shown are the restrictive policy the hub acts on.
     */
    unread: (fields: string) =>
      `Saved at-limit policy unreadable (${fields}). No automatic moves, compaction or filing until saved.`,
    move: "Move running sessions between accounts",
    /**
     * ChatGPT's block, in place of the move settings (core `routesOnePlan`,
     * `ACCOUNT_RULES.onePlanProviders`): none of its sessions moves at the
     * limit. Antigravity, the other, has no At the limit step.
     */
    onePlan:
      "A ChatGPT session at its limit waits for its own plan to reset: OpenAI’s terms keep a ChatGPT session on its own plan. Its line offers to continue it on your OpenAI API key, charged per token, or on another agent or model.",
    wait: "Wait if the window resets within",
    minutes: "minutes",
    /** The floor under which a session moves whole, never compacted (core `AtLimit.moveWholeUnderK`). */
    over: "Move it whole if it’s under",
    kTokens: "k tokens",
    /** How a session moving to another organization at its limit is made small, unless its cache is cold (core `Compaction.atLimit`). */
    atLimit: "Moved at its limit",
    /** What a move does with a cold cache (core `Compaction.coldMove`). */
    coldMove: "When its cache is cold",
    coldMoves: {
      whole: "Move it whole",
      cheapest: "Take the cheapest path",
    } satisfies Record<ColdMove, string>,
    methods: {
      native: "Its own /compact",
      summary: "A summary",
      whole: "Whole",
    } satisfies Record<CompactMethod, string>,
    /** Under the choice while A summary is picked. */
    summaryHint:
      "It goes on in a fresh conversation: the summary, its open items, the files it touched and its last few turns.",
    /** The heading of the picker for who writes summaries (core `Compaction.summarizer`). */
    summarizer: "Summaries written by",
    terms:
      "Moving a conversation between Claude subscriptions is subject to Anthropic’s terms",
    /**
     * The room short of where its harness compacts a session at which it
     * files its open items (core `Compaction.fileRoom`), in thousands of
     * tokens.
     */
    fileRoom: "File a session’s open items when its context comes within",
    fileRoomUnit: "k tokens of where its harness compacts it",
    fileRoomOff: "0 turns it off.",
    /** The cutoff past which a held session is no longer carried on by itself (core `AtLimit.staleAfterHours`). */
    stale: "Carry a stopped session on by itself up to",
    staleHours: "hours after its reset",
    staleAfter:
      "Stopped longer, it waits in Needs you until you write to it or stop it.",
  },

  // ── A delegate stopped at its account's limit (DelegateTray, delegate_list) ─
  stalled: {
    /** Moving to an account with room, now or once its turn ends. */
    moving: (from: string, to: string) =>
      `Stopped at ${from}’s limit; continues on ${to}`,
    /** Its move whole to `to` is announced, and goes at `clock` ("20:17") unless it is stopped. */
    movingAt: (from: string, to: string, clock: string) =>
      `Stopped at ${from}’s limit; moves whole to ${to} at ${clock}`,
    /**
     * Its move to `to` waits for work in flight (`work`: "1 command running"),
     * which can't go on without its process: it moves when that ends.
     */
    carrying: (from: string, to: string, work: string) =>
      `Stopped at ${from}’s limit; moves to ${to} when its work in flight ends (${work}), which no move ends while nobody waits on it`,
    /**
     * Its move to `to` waits for work in flight, and `from` resets first, at
     * `clock`: it moves when that work ends, else carries on where it is then.
     */
    carryingUntilReset: (
      from: string,
      to: string,
      work: string,
      clock: string
    ) =>
      `Stopped at ${from}’s limit; moves to ${to} when its work in flight ends (${work}), or continues at ${clock}`,
    /** No account has room: held until its own account resets at `clock` ("15:40"). */
    waiting: (from: string, clock: string) =>
      `Stopped at ${from}’s limit; continues at ${clock}`,
    /** No account has room, and its own account named no reset to wait for. */
    unknownReset: (from: string) =>
      `Stopped at ${from}’s limit, reset time not known; continues once an account can take it`,
    /** No account has room now: `on` frees first, at `clock`, and takes it. */
    waitingOn: (from: string, on: string, clock: string) =>
      `Stopped at ${from}’s limit; continues on ${on} at ${clock}`,
    /** Claude Code refused its account's sign-in, and no other account can take it yet. */
    refused: (from: string) =>
      `Stopped: ${from}’s sign-in was refused; continues once an account can take it`,
    /** A person removed its account and no other could take it: it runs on no account (hub `strandedStall`). */
    removed: (from: string) =>
      `Stopped: ${from} was removed; continues once an account can take it`,
    /** A person signed its account out on its machine, `machine` (`forWhat`: " for Codex" when Codex alone was), and no other account there could take it (hub `strandedStall`). */
    signedOut: (from: string, machine: string, forWhat: string) =>
      `Stopped: ${from} was signed out${forWhat} on ${machine}; continues once an account can take it`,
    /**
     * Held past the cutoff (core `AtLimit.staleAfterHours`) since `day`
     * ("2 Oct"): nothing carries it on until a person or its parent writes.
     */
    stale: (from: string, day: string) =>
      `Stopped at ${from}’s limit since ${day}; carries on once written to`,
    /** The same, held on a refused sign-in. */
    staleSignedOut: (from: string, day: string) =>
      `Stopped: ${from}’s sign-in was refused on ${day}; carries on once written to`,
    /**
     * Any of the above, held on an account whose provider's saved at-limit
     * policy does not read (hub db/accounts.ts `atLimitUnread`): the hub acts
     * on the restrictive policy (core `RESTRICTIVE_AT_LIMIT`) until it is
     * saved again.
     */
    policyUnread: (stalled: string) =>
      `${stalled}. The saved at-limit policy can't be read, so nothing moves, compacts or files by itself until it is saved again in Configure › Accounts`,
  },

  // ── A session held past the cutoff, in Needs you (hub at-limit.ts `goneStale`) ─
  staleNotice: {
    /** Its line: what stopped it, and since when ("2 Oct"). */
    title: (from: string, day: string) =>
      `Stopped at ${from}’s limit since ${day}`,
    signedOutTitle: (from: string, day: string) =>
      `Stopped since ${day}: ${from}’s sign-in was refused`,
    /** Why nothing carries it on, and what the person can do. */
    body: (hours: number) =>
      `It has waited more than ${hours} ${hours === 1 ? "hour" : "hours"}, so it isn’t carried on by itself. Write to it to carry on, or stop it. Its conversation is kept as it was.`,
  },

  // ── A limit window's name (core usage/windows.ts `windowWords`) ───────
  /**
   * A window's name, by its group (`session`, `weekly`, `monthly`; `other`:
   * a window of a length CawCo has no name for), in three forms: in a
   * sentence's slot ("A hit its weekly limit"; `other` is empty, so the slot
   * reads "its limit"), as a noun ("40% left of its week"), and as a limit
   * bar's label. A model's own window puts its scope first in a sentence and
   * a noun ("Fable weekly", "Fable week"), after in a label ("Week · Fable").
   */
  windows: {
    sentence: {
      session: "5-hour",
      weekly: "weekly",
      monthly: "monthly",
      other: "",
    },
    noun: {
      session: "5 hours",
      weekly: "week",
      monthly: "month",
      other: "window",
    },
    label: {
      session: "5-hour",
      weekly: "Week",
      monthly: "Month",
      other: "Window",
    },
    /** A model's own window in a sentence or as a noun: "Fable weekly", "Fable week". */
    scoped: (scope: string, name: string) => `${scope} ${name}`,
    /** A model's own window as a bar's label: "Week for Fable". */
    scopedLabel: (label: string, scope: string) => `${label} for ${scope}`,
    /** A window of no known length where placement lists an account's windows: "another window 20%". */
    another: "another window",
  },

  // ── The strategy figures (figure.ts) ──────────────────────────────────
  figure: {
    blocked: "blocked",
    full: "full",
    /** A lane's clock: "resets 4h 25m". */
    resets: (time: string) => `resets ${time}`,
    /** A time left: "4h 05m", "12m". */
    time: (hours: number, minutes: number) =>
      hours > 0 ? `${hours}h ${pad2(minutes)}m` : `${minutes}m`,
    /** A lane drawn as a 5-hour window, just reset: the whole of it ahead. */
    window: "5h",
    policyBelow: "At the limit → the policy below",
    unusedWasted: "What’s unused at reset is wasted, so it goes first.",
    fullSkipped: "A full account is skipped.",
    waits: (minutes: number) => `Waits ${minutes}m for the window to reset`,
    movesWhole: "Moves the whole conversation",
    compacts: "Moves it whole, then compacts it",
    summarises: "Continues it from a summary",
    tokens: (k: number) => `${k}k`,
    reread: (k: number) => `re-read ${k}k`,
    compacted: (k: number) => `${k}k compacted`,
  },

  // ── Colours (Swatches) ────────────────────────────────────────────────
  colour: "Colour",
  /** The seven account colours, in the order the swatches offer them. */
  swatches: [
    { hue: "orange", name: "Orange" },
    { hue: "cyan", name: "Cyan" },
    { hue: "green", name: "Green" },
    { hue: "amber", name: "Amber" },
    { hue: "blue", name: "Blue" },
    { hue: "rose", name: "Rose" },
    { hue: "violet", name: "Violet" },
  ] satisfies SwatchWords[],
};
