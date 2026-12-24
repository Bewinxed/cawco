/**
 * The two onboardings' words, written to DESIGN.md's Voice: New project's
 * ask and the examples its field types once; a project's first minutes
 * (Caw at work in his panel, the board before setup, his questions as he
 * drafts, the Assistant and Preview tabs); a stage's look; and a new hub's
 * first screens. The person's picks on the decision
 * page `onboarding-design` set each.
 */
import type { HarnessKind } from "../harness/kinds";
import type {
  OfferedTemplate,
  StageColor,
  StageIcon,
  StageKind,
} from "../views";

export const onboardingWords = {
  /** New project's one question, over the field. */
  ask: "What are we working on?",
  /** The field's placeholder at rest, where the typed examples land. */
  placeholder: "A repo, a launch, a job hunt…",
  /**
   * The examples the placeholder types once (card `describe-hint`, option
   * `once`), spanning the work CawCo takes: code, a launch, posts, and work
   * no template holds.
   */
  examples: [
    "Open the bakery's online shop",
    "Land my open pull requests",
    "Move the office by June",
    "Plan the app's launch for March",
    "Grant applications for a small lab",
    "Three posts a week on X",
  ],
  /** No machine registered: Caw's conversation runs on a machine. */
  noMachine: "No machine has joined yet, so Caw can't start.",
  /** Machines registered, none online. */
  noneOnline: "No machine is online, so Caw can't start.",
  /**
   * The field's placeholder once a template is picked and the field is
   * empty: what that work needs said before Caw can start it.
   */
  templateAsks: {
    code: "Which repo, and what should land?",
    launch: "What are you launching, and when?",
    seo: "Which site, and what should it rank for?",
    brand: "Whose brand, and where does its voice live?",
    design: "What are you designing, and for whom?",
    social: "Which accounts, and what should they say?",
  } satisfies Record<OfferedTemplate, string>,
  /** On the template card the typed words fit: a hint, worn as a badge. */
  fits: "Fits your prompt",
  addMachine: "Add machine",
  checkMachines: "Check machines",
} as const;

/**
 * A project's first minutes, from New project's Send until its setup page
 * is sent: the rail and head while Caw names it, his setup element in his
 * panel (him at work, what he is on, the setup's four steps), the board
 * before setup, and his questions on it.
 */
export const setupWords = {
  /** Beside the unnamed project (words/project `placeholderName`) while Caw names it. */
  naming: "Naming…",
  /** The setup element's four steps, ticked from his own calls. */
  steps: {
    read: "Read what you wrote",
    name: "Name it",
    named: (name: string) => `Named it ${name}`,
    draft: "Draft the stages and who does the work",
    board: "Hand you the draft",
  },
  /** Said before a done step's label, for a screen reader. */
  stepDone: "Done:",
  /**
   * What he is on now, under him in his setup element, over the steps: the
   * whole while he works (the step he is on breathes under it, so the line
   * never repeats it), what holds him while a question does, and where the
   * draft is once he hands it over.
   */
  doing: {
    reading: "Setting it up",
    naming: "Setting it up",
    drafting: "Setting it up",
    asking: "Drafting the rest while you decide",
    waiting: "Waiting on your answer",
    board: "The draft is on the board",
  },
  /** His element's name, for a screen reader. */
  element: "Caw setting up the project",
  /** The board before setup: his scene's claim. */
  notSetUp: "Not set up yet",
  /** Under the claim: what fills the board, and when. */
  notSetUpLine: "Its stages show here once you set it up.",
  /** The board's one action with no setup under way (Caw off, or a setup left unsent long ago). */
  askSetup: "Set it up with Caw",
  /** What that action sends him. */
  askSetupWords: "Set this project up with me.",
  /**
   * Under the draft while its setup page is one the board can't draw (a
   * page made before setups were drafted on the board: no program, or one
   * with no Setup); its way on is `askSetup`.
   */
  pageUnread:
    "This setup page is from an earlier build, so the board can't draw it. Ask Caw to set the project up again.",
  /** The head's ⋯ while the project is not set up. */
  finishSetup: "Finish setting it up",
  /** The head's ⋯ once it is: the same page, to change how it runs. */
  changeSetup: "Change how it runs",
  changeSetupWords: "I want to change how this project runs.",
  /** His questions on the board: their region's name. */
  questions: "Caw's questions",
  /**
   * The board as Caw's draft, over its columns while he writes them (the
   * house draft bar's words: words/views `drafted`).
   */
  draftingHow: (name: string) => `Caw is drafting how ${name} runs`,
  draftedHow: (name: string) => `Caw drafted how ${name} runs`,
  /** Under the draft bar's line: where a change is made. */
  draftHint: "Change a stage here, or tell Caw.",
  /** The draft bar while a question of his holds his work. */
  waitingOn: (count: number) =>
    count === 1
      ? "Caw is waiting on your answer"
      : `Caw is waiting on ${count} answers`,
  waitingWhy: "He goes on drafting once you answer.",
  /** Under the bar's line while questions that hold nothing are open. */
  asksOpen: (count: number) =>
    count === 1 ? "1 question from Caw" : `${count} questions from Caw`,
  /** Under the drafted bar's line while his questions are open: Set up waits on them. */
  asksBefore: (count: number) =>
    count === 1
      ? "Answer his question, then set it up."
      : `Answer his ${count} questions, then set it up.`,
  /** The draft bar once it is set up, while the board has no task: the next step, named. */
  isSetUp: (name: string) => `${name} is set up`,
  firstTask: (stage: string) =>
    `Add the first task to ${stage}, or tell Caw what to work on.`,
  /**
   * Over the draft while his setup page holds cards beside the draft (the
   * project-setup skill's `area`, `account`, `routines`, `what-moves`): what
   * else it asks, each part named, and the way to the page where they are
   * answered. One entry per card the hub lists beside the Setup (hub
   * setup.ts `BESIDE_CARDS`, typed by these keys).
   */
  alsoAsks: {
    area: "its area",
    account: "the account it runs on",
    routines: "its routines",
    "what-moves": "where its tasks move",
  },
  alsoOnPage: (parts: string[]) =>
    `The setup page also asks ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}.`,
  openPage: "Open the setup page",
  /** His setup element once the draft is on the board: where the person goes next. */
  reviewDraft: "Review the draft",
  /** The bar's act while he asks: his questions, where they are asked. */
  answer: "Answer Caw",
  /** A draft column's name, for a screen reader. */
  draftStage: (name: string) => `${name}, a stage in Caw's draft`,
  /** What a draft column says in its body: what happens to work in it. */
  stageRuns: (who: string) => `Runs the ${who.toLowerCase()}`,
  stageAfter: (span: string) => `Moves on after ${span}`,
} as const;

/**
 * A project's setup page (the decision library's `Setup`, drawn by the
 * decision host): its parts' names, said or read, as a product names them.
 */
export const setupPageWords = {
  /** The name's field, for a screen reader: the title stands with no label. */
  name: "Project name",
  /** The description's field, for a screen reader: under the title it needs no label. */
  aim: "What it's for",
  stageName: (at: number) => `Stage ${at} name`,
  addStage: "Add a stage",
  newStage: "New stage",
  kinds: {
    todo: "To do",
    active: "Active",
    waiting: "Waiting",
    you: "Needs you",
    done: "Done",
    dropped: "Dropped",
  } satisfies Record<StageKind, string>,
  /** A stage's menu: its kind, a level in place. */
  kindItem: "Kind",
  /** A stage's menu: who does its work, a level in place. */
  worker: "Who does it",
  /** No type does the stage's work. */
  noWorker: "No one",
  /** A stage's menu: its glyph and colour, a level in place. */
  look: "Glyph and colour",
  /** Back to the menu's first level. */
  back: "Back",
  /** Under the kinds, on a stage that needs you: why it has no look of its own. */
  youMark: "A stage that needs you keeps the Needs-you mark.",
  glyph: "Glyph",
  color: "Colour",
  noColor: "No colour",
  moreFor: (name: string) => `More for ${name}`,
  earlier: "Move earlier",
  later: "Move later",
  remove: (name: string) => `Remove ${name}`,
  /** The page's Send: what it does, to the project by name. */
  send: (name: string) => `Set up ${name}`,
  /** Set up on its way. */
  sending: "Setting up…",
} as const;

/**
 * Caw's panel's two tabs (card `artifact-open`): his conversation, and what
 * he has to show (a preview, a canvas, a component), which widens the panel
 * as it opens.
 */
export const cawPanelWords = {
  tabs: "Caw's panel",
  assistant: "Assistant",
  preview: "Preview",
} as const;

/**
 * A stage's look (stages.md `color:` and `icon:`), as a screen reader and
 * the setup page's pickers name it.
 */
export const stageLookWords = {
  colors: {
    cyan: "Cyan",
    amber: "Amber",
    orange: "Orange",
    green: "Green",
  } satisfies Record<StageColor, string>,
  icons: {
    inbox: "Inbox",
    idea: "Idea",
    search: "Search",
    pen: "Pen",
    chat: "Chat",
    eye: "Eye",
    clock: "Clock",
    hourglass: "Hourglass",
    calendar: "Calendar",
    send: "Send",
    rocket: "Rocket",
    code: "Code",
    palette: "Palette",
    graph: "Graph",
    user: "Person",
    globe: "Globe",
    book: "Book",
    pin: "Pin",
    bolt: "Bolt",
    list: "List",
    lab: "Lab",
    map: "Map",
    phone: "Phone",
    money: "Money",
    done: "Done",
    archive: "Archive",
    trash: "Bin",
  } satisfies Record<StageIcon, string>,
} as const;

/**
 * A new hub's onboarding (dashboard first-run/): the computer, an agent on
 * it signed in, the folder the work runs in and the first request, asked
 * only for what isn't settled already.
 */
export const firstRunWords = {
  /** The screen, for a screen reader. */
  title: "Set up CawCo",
  skip: "Skip",
  back: "Back",
  /** Before the first screen can be told: what is being read, the hub's computers, then the agents on the one there. */
  reading: {
    computers: "Reading your computers…",
    agents: (machine: string) => `Reading the agents on ${machine}…`,
    /** Under the folders' heading, which names the computer. */
    folders: "Reading your folders…",
  },
  ask: {
    title: "What do you want done first?",
    /** The field at rest: one plain request, in the folder it would run in. */
    placeholder: (folder: string | null) =>
      folder ? `Find and fix a bug in ${folder}` : "Find and fix a bug",
    label: "Your first request",
    start: "Start",
    starting: "Starting…",
    startingIn: (agent: string, folder: string | null) =>
      folder ? `Starting ${agent} in ${folder}` : `Starting ${agent}`,
    /** The agent is signed out, and nothing is typed yet. */
    signIn: (account: string) => `Sign in to ${account}`,
    /** The agent is signed out, and a request waits: signing in starts it. */
    signInAndStart: "Sign in and start",
    /** The agent runs on any of several accounts, or on none: the press lists them. */
    chooseAccount: "Choose an account",
    /** Beside that press, the agent being on the computer already: what it asks, and what it leaves alone. */
    ownSignIn: (agent: string) =>
      `CawCo needs its own sign-in. ${agent} in your terminal stays as it is.`,
    /** What is still being read before a start can go: the agent's models, right after a sign-in. */
    readying: (agent: string) => `Getting ${agent} ready…`,
    installing: (agent: string) => `Installing ${agent}…`,
    notStarted: "Your request didn't start",
    notInstalled: (agent: string, machine: string) =>
      `${agent} didn't install on ${machine}`,
    /** What an installer printed last, for a screen reader. */
    installerSaid: "What the installer said",
    copySaid: "Copy what the installer said",
    otherAgent: "Choose another agent",
    /** An agent whose install failed, or one too old to run. */
    mend: (state: "failed" | "outdated", agent: string) =>
      state === "failed" ? `Install ${agent} again` : `Update ${agent}`,
  },
  agents: {
    label: "Agent",
    signedOut: "Needs a sign-in",
    installing: "Installing",
    failed: "Didn't install",
    outdated: "Needs an update",
    free: "Free model",
  },
  folders: {
    title: (machine: string) => `Folder on ${machine}`,
    other: "Another folder",
    otherLine: "Browse, or clone a repository",
    clonedInto: (folder: string) => `Cloned into ${folder}`,
    /** The computer's folders couldn't be read, over the one card left; they are read again meanwhile. */
    unread: (machine: string) =>
      `Your folders on ${machine} can't be read right now. Pick one with Another folder.`,
    /** The folder a person with none yet starts in, made as the work starts. */
    fresh: "New folder",
  },
  /** No agent on the computer: one is put there. */
  install: {
    /** What is missing and what for: CawCo itself was just installed, and isn't the agent. */
    title: "Install an agent to do the work",
    /** The press got no answer: nothing says yet whether it took. */
    notThere: (agent: string, machine: string) =>
      `${agent} isn't on ${machine} yet`,
    notKnown: (agent: string) => `whether ${agent} is installing isn't known`,
    /** The way on, by the cards: a second press installs it once. */
    again: (agent: string) => `Choose ${agent} again.`,
    /** What each one is used with: the account a person needs for it. */
    uses: {
      claude: "Uses your Claude plan or an Anthropic key",
      codex: "Uses your ChatGPT plan or an OpenAI key",
      opencode: "Uses any provider's key, or a free model",
      pi: "Uses any provider's key, or your ChatGPT plan",
      agy: "Uses your Google account",
    } satisfies Record<HarnessKind, string>,
  },
  signIn: {
    /** Which account the agent signs in with, where it takes several. */
    which: (agent: string) => `Which account should ${agent} use?`,
    another: "Use another account",
    reading: "Reading the accounts it takes…",
    opening: (account: string) => `Opening ${account}'s sign-in…`,
    /** The tab didn't open, or its link lapsed. */
    closed: (account: string) => `Sign in to ${account}`,
    open: "Open sign-in page",
    openAgain: "Open the page again",
    /** The provider's page is open, in this browser on the agent's own computer: finishing there is all it takes. The act is named whole, for the person's own request stands right under it. */
    inTab: (account: string) => `Sign in to ${account} in the new tab`,
    /** Under the request that waits for it. */
    startsOnceIn: "Starts once you're signed in",
    waiting: "Waiting for you to sign in",
    useCode: "Use a code instead",
    paste: (account: string) => `Paste the code from ${account}`,
    /** The code is this page's to show: it is typed on the provider's. */
    enter: (account: string) => `Enter the code below at ${account}`,
    /** A key is asked for, by whose it is. */
    key: (provider: string) => `Paste your ${provider} API key`,
    /** Antigravity's own key is a Gemini one. */
    geminiKey: "Paste your Gemini API key",
    keyLabel: "API key",
    act: "Sign in",
    checking: "Checking…",
    /** A key on its way to the computer: its provider judges it at the first request, not here. */
    saving: "Signing in…",
    newCode: "Get a new code",
    expired: "That code expired.",
    spent: "That didn't sign you in. Open the sign-in page again.",
    done: (who: string | null) => (who ? `Signed in as ${who}` : "Signed in"),
  },
  machine: {
    none: "Connect a computer",
    connect: "Connect",
    noneLine: "Your agents and folders are read from it.",
    offline: (name: string) => `${name} isn't connected`,
    offlineLine: "Run this in a terminal on it. This page goes on by itself.",
    command: "cawco service restart agent",
    commandLabel: "The command that connects this computer again",
    copy: "Copy the command",
    waiting: (name: string) => `Let ${name} in?`,
    /** Who asks, by where it asks from, and what approving gives it. */
    waitingLine: (address: string | null) =>
      `It asks to join${address ? ` from ${address}` : ""}. Agents run on it once it's in.`,
    approve: "Approve",
    approving: "Approving…",
    deny: "Deny",
    denying: "Denying…",
    notAnswered: "The hub didn't take that answer",
  },
} as const;
