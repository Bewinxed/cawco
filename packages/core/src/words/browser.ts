import { andList } from "@cawco/providers/names";
import type {
  BrowserRow,
  BrowserSharers,
  SignInHandedBack,
  SignInShare,
} from "../browser";
import { commonWords } from "./common";

/** Who can use a sign-in besides the agent it was made for, as that agent is told it. */
const KEEPERS: Record<SignInShare, string> = {
  agent:
    "It is yours alone. You have a browser of your own from here, which your browser tool now reaches in place of the one you shared; what that one was signed in to elsewhere is copied into it, and it goes when this chat ends.",
  project: "Every agent that shares your browser can use it.",
  everyone:
    "Every project's agents can use it: it is in your browser now, and reaches the others as their browsers run.",
};

/**
 * A browser artifact's view in the panel (Projects spec §5.11, "The view"):
 * the head's address (the page's origin and who has control), its Take
 * over and Hand back, and the states the well stands in when it shows no
 * stream.
 */
export const browserWords = {
  /** The view's label, for a screen reader. */
  view: "Browser",
  /** The head's address: the page in front, or none. */
  noPage: "No page open",
  /** The head's address: who has control (its name, and More's line). */
  agentDriving: "The agent is driving",
  youHaveControl: "You have control",
  /** What holding the browser means, after "You have control" in the address's name and tooltip. */
  privateLine: "What you do here doesn't reach the agent",
  /** The line under the stream for a machine with no container runtime. */
  localLine:
    "This machine shows one page at a time until a container runtime is installed.",
  /** Beside the page while you have control of a browser no passkey can be used in: what would let one. */
  noPasskeysTitle: "Passkeys don't work in this browser",
  noPasskeys: {
    old: (machine: string) =>
      `Update Chrome or Chromium on ${machine}, then restart the machine.`,
    failed: (machine: string) =>
      `Install Docker or Podman on ${machine} to use them here.`,
    /** One already in a container. */
    contained: "Hand it back, then take over again.",
  },
  /** The stream's floating control on a touch screen while you have control: the phone's keyboard, typing into the page. */
  showKeyboard: "Show keyboard",
  hideKeyboard: "Hide keyboard",
  /** The take-over's layout switch in the head: the page laid out as a phone's or as a desktop's, and its one-button form. */
  layout: "Layout",
  phoneLayout: "Phone layout",
  deskLayout: "Desktop layout",
  toPhoneLayout: "Switch to phone layout",
  toDeskLayout: "Switch to desktop layout",
  /** In the head's More while you have control: the page loaded again in the layout you're in. */
  reloadPage: "Reload page",
  /** Beside the address while you have control: the page before this one. */
  back: "Back",
  /** The address while you have control, a field, for a screen reader. */
  address: "Page address",
  /** An address typed there that opens nothing. */
  addressRefused: {
    "not-an-address": "That isn't a web address",
    "own-machine":
      "Addresses on the browser's own machine don't open in an agent's browser",
  },
  /** Under the page while you have control: what the agent asked for, wherever the page has gone since, and who can use what you sign in to. */
  askedFor: (site: string, signIn: boolean) =>
    signIn ? `Sign in to ${site}` : `The agent asked for ${site}`,
  usedBy: (share: SignInShare, sharers: BrowserSharers): string =>
    ({
      agent: "Only this agent can use what you sign in to here.",
      project:
        sharers === "project"
          ? "Every agent in this project can use what you sign in to here."
          : "Every chat without a project on this machine can use what you sign in to here.",
      everyone: "Agents in every project can use what you sign in to here.",
    })[share],
  /** The desktop layout on a phone: the whole page in view, and back to reading size. */
  fitPage: "Fit the page",
  /** The desktop layout on a phone, zoomed in: the whole page in small, the part in view marked; a press there, or an arrow key, moves the view. */
  overview: "Move the view on the page",
  /** The field the phone's keyboard types into, for a screen reader. */
  keyboardField: "Type into the browser",
  /** The head's buttons, and while they go. */
  takeOver: "Take over",
  takingOver: "Taking over…",
  handBack: "Hand back",
  handingBack: "Handing back…",
  /** A take-over or a hand-back the hub refused: what it said goes after. */
  cantTakeOver: (why: string) =>
    `Couldn't take over: ${why} The agent keeps the browser; try Take over again.`,
  cantHandBack: (why: string) =>
    `Couldn't hand back: ${why} The browser stays private until it is handed back; try Hand back again.`,
  /** The well while the browser starts, or its image builds. */
  starting: "Starting the browser",
  /** The same while a machine that had none gets what it needs first, in the view and on the call that waits in the transcript. */
  progress: ({ done, total, what }: NonNullable<BrowserRow["progress"]>) =>
    what === "chromium"
      ? `Downloading the browser, ${Math.round((100 * done) / total)}%`
      : `Building the browser, step ${done} of ${total}`,
  connecting: "Connecting to the browser",
  /** The browser didn't start on its machine. */
  failedTitle: "The browser didn't start",
  /** Its hand-back gave up and its machine stopped it; the details line says what happened. */
  stoppedTitle: "The browser stopped",
  stoppedLine: (machine: string) =>
    `Try again starts it again; Show details has what ${machine} found.`,
  failedLine: (machine: string) =>
    `${machine} couldn't start it. Try again starts it again; Show details has what ${machine} said.`,
  /** Its machine isn't connected to the hub. */
  awayTitle: (machine: string) => `${machine} isn't connected`,
  awayLine: (machine: string) =>
    `The browser runs on ${machine}, so it shows here again once ${machine} is back.`,
  /** The view's socket was refused or lost. */
  lostTitle: "The view lost the browser",
  lostLine:
    "The link from this screen to the browser closed. It opens again on its own; Try again opens it now.",
  /** The link's reopens gave up (dashboard browser-stream.ts `REOPENS`). */
  lostOverLine:
    "The link from this screen to the browser closed and didn't open again. Try again opens it.",
  refusedTitle: "The hub didn't open the browser",
  /** The stream's media found no way to this screen (ICE failed). */
  noStreamTitle: "The stream didn't connect",
  noStreamLine: (machine: string) =>
    `This screen and ${machine} found no way to each other. Set up the stream relay so the browser reaches any network, then try again.`,
  relaySettings: "Stream relay settings",
  /** The stream's video can't be played here. */
  noCodecTitle: "This browser can't play the stream",
  noCodecLine: (codec: string) =>
    `The browser sends ${codec} video, which this browser doesn't play. Open the panel in Chrome, Edge or Safari.`,
  tryAgain: commonWords.tryAgain,
  tryingAgain: commonWords.tryingAgain,
};

/**
 * What the person does about a browser that didn't start, where that is
 * known (agent browser/chromium-install.ts): the panel's line, and what the
 * agent is told to pass on. A command, where there is one, stands apart
 * under it.
 */
export const browserStartWords = {
  notDownloaded: (machine: string) =>
    `Chromium didn't finish downloading to ${machine}. Check its internet connection, then try again.`,
  noRoom: (machine: string) =>
    `${machine} has no room for Chromium, which takes about 450 MB. Free some space, then try again.`,
  librariesMissing: (machine: string) =>
    `${machine} is missing libraries Chromium needs. Run this on it, then try again:`,
  libraryMissing: (machine: string, library: string) =>
    `${machine} is missing ${library}, which Chromium needs. Install Chromium with its package manager, then try again.`,
  appArmor: (machine: string) =>
    `AppArmor stops Chromium on ${machine}. Run this on it once, then try again:`,
};

/**
 * Why a browser is at rest, as its machine writes it on its record and the
 * browser's view shows it under Show details.
 */
export const browserFaultWords = {
  /** The machine's own hand-back failed until it gave up (agent shield.ts `giveUpHandBack`). */
  handBackGaveUp:
    "The browser stopped answering while you had control, so it couldn't be handed back to the agent. Its machine stopped it, and nothing you typed reached the agent. Try again starts it again.",
};

/** Settings › Browsers' switch for the browser agents use: what it is, and that it is not the person's own. */
export const agentBrowserWords = {
  name: "Browser for agents",
  what: "One per project, separate from yours",
};

/**
 * Settings › Browsers' list of the sites the person signed in to for their
 * agents (hub kept-sign-ins.ts), and signing the agents out of one.
 */
export const agentSignInWords = {
  title: "Sign-ins",
  /** Who can use one: every project, a project by its name, the chats with none on a machine, or one chat by its name. */
  everyone: "All projects",
  projectless: (machine: string) => `Chats without a project on ${machine}`,
  only: (chat: string) => `Only “${chat}”`,
  /** One whose chat's name the hub no longer has. */
  onlyOne: "Only one agent",
  /** When, and through which other site (an identity provider's). */
  since: (ago: string, through: readonly string[]) =>
    `Signed in ${ago}${through.length > 0 ? ` through ${andList(through)}` : ""}`,
  none: "No sign-ins yet. Sites you sign in to for an agent appear here.",
  signOut: "Sign out",
  signingOut: "Signing out…",
  /** The button, as a screen reader names it. */
  signOutOf: (site: string) => `Sign agents out of ${site}`,
  askTitle: (site: string, one: boolean) =>
    `Sign ${one ? "the agent" : "agents"} out of ${site}?`,
  /** What follows for the agents, the other sites it reaches, and what it leaves alone. */
  askBody: (one: boolean, through: readonly string[]): string[] => [
    `${one ? "It" : "They"}'ll need to ask you to sign in again.${through.length > 0 ? ` This also signs ${one ? "it" : "them"} out of ${andList(through)}.` : ""}`,
    "You'll stay signed in on your own devices.",
  ],
  /** A row signed out of: where an agent is signed in still, and when that ends. */
  leftAway: (machines: readonly string[]) =>
    `${andList(machines)} ${machines.length === 1 ? "is" : "are"} offline. Agents there will be signed out when ${machines.length === 1 ? "it's" : "they're"} back online.`,
  leftHere: (machines: readonly string[]) =>
    `Couldn't sign out on ${andList(machines)}. Retrying automatically.`,
};

/**
 * The passkey QR overlay in the take-over view: a FIDO URI from the
 * browser's page, rendered as a QR for the person's phone to scan.
 */
export const passkeyWords = {
  /** The card's title: the site, as the agent says it, else its address. */
  title: (site: string) => `Sign in to ${site}`,
  /** The title when the site is not known. */
  titleBare: "Sign in with your passkey",
  /** Under the asking session's name: where it asks from. */
  asksFrom: (project: string | undefined) =>
    project ? `Asking from ${project}` : "Asking you to sign in",
  /** The QR, as a screen reader names it. */
  qrCode: "Passkey QR code",
  /**
   * The row under the code: a name over a fact, for what the code itself
   * can't say. `machines` are the ones that listen, or the one macOS keeps
   * from listening.
   */
  relay: {
    scanning: (machines: readonly string[]) =>
      machines.length === 1
        ? { name: machines[0] ?? "", fact: "Keep your phone near it" }
        : {
            name: `${machines.length} machines`,
            fact: "Keep your phone near one of them",
          },
    denied: (machines: readonly string[]) => ({
      name: machines[0] ?? "",
      fact: "Allow Bluetooth for CawCo Agent in Privacy & Security",
    }),
    captured: () => ({ name: "Finish on your phone", fact: null }),
    timeout: () => ({
      name: "Your phone wasn't heard",
      fact: "Start the sign-in again on the page",
    }),
    no_ble: () => ({
      name: "No machine can hear your phone",
      fact: "Connect one that has Bluetooth",
    }),
  },
};

/**
 * The same card where the page asks for a new passkey. The person chooses
 * where it is kept, so each way names its place: the code, their phone; the
 * button ({@link passkeyHereWords}), this computer.
 */
export const newPasskeyWords = {
  title: (site: string) => `Create a passkey for ${site}`,
  titleBare: "Create a passkey",
  asksFrom: (project: string | undefined) =>
    project ? passkeyWords.asksFrom(project) : "Asking you to create a passkey",
  relay: {
    ...passkeyWords.relay,
    scanning: (machines: readonly string[]) => ({
      name: "Scan to save it on your phone",
      fact:
        machines.length === 1
          ? `Keep your phone near ${machines[0] ?? ""}`
          : `Keep your phone near one of ${machines.length} machines`,
    }),
    captured: () => ({
      name: "Finish on your phone",
      fact: "The passkey is saved there",
    }),
    timeout: () => ({
      name: "Your phone wasn't heard",
      fact: "Start again on the page",
    }),
  },
};

/**
 * The other way to answer the same request: a passkey on the computer in
 * front of the person, through the CawCo extension. The card's button and its
 * one line, the extension's windows, and Settings' row.
 */
export const passkeyHereWords = {
  /** What the button and the extension's windows say where the page asks for a passkey the person has. */
  signIn: {
    /** The card's button. */
    use: "Use a passkey on this computer",
    /** The same button once the extension's window is open: it may stand behind this one. */
    show: "Show the sign-in window",
    /** The extension's window, the first time a CawCo asks: what it is about to do. */
    wants: (site: string) => `It wants to use your passkey for ${site}.`,
    /** The window every time after: the session that asks, by its title. */
    fact: (asker: string | undefined) => (asker ? `For “${asker}”` : undefined),
    /** The same window while the password manager or the system asks. */
    waiting: "Waiting for your passkey",
  },
  /** The same, where it asks for a new one. */
  create: {
    use: "Save it on this computer",
    show: "Show the passkey window",
    wants: (site: string) =>
      `It wants to save a new passkey for ${site} in your password manager or on this computer.`,
    fact: (asker: string | undefined) =>
      `${asker ? `For “${asker}”. ` : ""}It will be saved in your password manager or on this computer.`,
    waiting: "Waiting for you to save it",
  },
  /** Under the button while the store's page stands open. */
  adding: "Add CawCo to this browser to go on",
  /** Under the button when it did not work. */
  failed: {
    /** The site's page didn't open here, or lets nobody use a passkey on it. */
    site: (host: string) => `Couldn't ask on ${host}. Use your phone.`,
    /** The request the answer was for is over, or the answer isn't one to it. */
    over: "That request had already ended. Start it again on the page.",
    /** The extension answers another CawCo. */
    elsewhere: "This browser is connected to another CawCo.",
  },
  /** The extension's window, the first time a CawCo asks. */
  connect: {
    title: (address: string) => `Is ${address} your CawCo?`,
    yes: "Yes, connect",
    no: "No",
  },
  /** The extension's window every time after. */
  ask: {
    go: "Continue",
    cancel: "Cancel",
  },
  /** What the extension's icon opens. */
  icon: {
    connected: "Connected to",
    disconnect: "Disconnect",
    none: "Not connected",
  },
  /** Settings' row. */
  setting: {
    name: "Passkeys on this computer",
    here: "Ready in this browser",
    away: "Not in this browser yet",
    add: "Add to browser",
  },
};

/** How the browser came back: by the person, or `unwatched`, by its machine once nobody had viewed it for two minutes. */
const backWords = (unwatched: boolean): string =>
  unwatched
    ? "They took the browser over and then left it for two minutes, so they may not have finished. It came back to you by itself"
    : "They handed the browser back";

/**
 * What a browser ask says: to its agent, the person's hand-back (hub
 * browser-tools.ts) and the call's refusal when the agent has no page open
 * on the origin it named (agent shield.ts `askedPage`); to the person, the
 * refusal of a take-over whose page closed after the ask.
 */
export const browserAskWords = {
  handedBack: (origin: string | null, unwatched: boolean) =>
    `${backWords(unwatched)}${origin ? `, on ${origin}` : "; it did not say which origin it was on"}. Go on in your browser tool.`,
  /** A sign-in's hand-back: the sites it is on, who else can use it, and the pages the agent has now. */
  signedIn: ({ pages, share, sites }: SignInHandedBack, unwatched: boolean) =>
    [
      sites.length > 0
        ? `${backWords(unwatched)}, and what they did on ${andList(sites)} is kept.`
        : `${backWords(unwatched)}, and no site kept anything: you are likely not signed in.`,
      sites.length > 0 ? KEEPERS[share] : "",
      pages.length > 0
        ? `Your pages now: ${andList(pages)}.`
        : "You have no page open now.",
      "Go on in your browser tool.",
    ]
      .filter(Boolean)
      .join(" "),
  /** A sign-in every project gets, which did not reach the asker's browser. */
  notCarried: (why: string) =>
    `They signed in for every project, but it did not reach your browser yet: ${why} Your browser tool works meanwhile; ask again with browser_ask if the page still needs a sign-in.`,
  /** The browser stopped in the person's hands, or its machine stopped it because it could not be handed back. */
  handedBackStopped:
    "The browser stopped while they had it, so what they did there may not be finished. Your browser tool starts it again and opens your pages again.",
  /** A `browser_ask` of a session the fleet gives no browser tool: `where`, Configure's page that has its switch. */
  turnedOff: (where: string) =>
    `You have no browser here: the person turned agents' browser off. They can turn it on in ${where}; until then, tell them what only they can do, and where.`,
  /** A call of the browser tool whose browser didn't start: why, and what the person does about it where that is known. */
  notStarted: (why: string, next?: BrowserRow["next"]) =>
    next
      ? `Your browser didn't start, and only the person can put it right. Tell them: ${next.words}${next.command ? ` ${next.command}` : ""} (${why})`
      : `Your browser didn't start: ${why}`,
  noPage: (origin: string) =>
    `You have no page open on ${origin} in your browser, so there is nothing to hand over. Open it with your browser tool (chrome-devtools), then call browser_ask again with that page in front.`,
  noBrowser: (origin: string) =>
    `Your browser isn't running on this machine, so you have no page open on ${origin}. Open it with your browser tool (chrome-devtools), then call browser_ask again with that page in front.`,
  pageClosed:
    "The page the agent asked about was closed before you took over. Decline it, so the agent knows to open the page again and ask again.",
};

/**
 * What every agent's browser tool is told while the person holds the
 * browser privately (agent shield.ts): the gate's refusal of every
 * connection (423). Said at the use, so it is true whenever it is read: a
 * note sent ahead to the project's sessions stood on after Hand back. Whole,
 * in the owner's words (ASD-STE100).
 */
export const SHIELD_WORDS =
  "The person took over this browser in CawCo. Do not use your browser tools. Your browser tools work again when the person presses Hand back.";

/**
 * The close reason of a connection the take-over cuts (agent gate.ts
 * `closeAll`): a WebSocket carries 123 bytes at most, which
 * {@link SHIELD_WORDS} is past, so the cut says this whole and the tool's
 * next connection is refused with SHIELD_WORDS.
 */
export const SHIELD_CLOSE_WORDS = "The person took over this browser.";

/**
 * What an agent is told when its page did not carry its owner's mark in time
 * (agent gate.ts `marked`): the page was not loaded, and stays on its blank
 * address. A page loaded unmarked would be nobody's on the dashboard's socket.
 */
export const MARK_WAIT_WORDS =
  "This page was not marked as yours in time, so it was not loaded. It is still blank. Open it again.";

/**
 * A preview origin's own pages as an agent's browser reads them, in place
 * of the person's line (core browser-gate.ts `gatedLineScript`): what
 * failed, and the call that opens the artifact.
 */
export const GATED_PAGE_WORDS = {
  /** Its origin serves nothing at this address now (the proxy's closed page). */
  closed:
    "Nothing is served at this address now: load the url artifact_browse { id } answers for the artifact.",
  /** It came without a pass, or with a spent ticket (the preview's locked page). */
  locked:
    "This browser holds no pass for this preview: load the url artifact_browse { id } answers, which sets one.",
} as const;
