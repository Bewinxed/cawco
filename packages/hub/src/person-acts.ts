/**
 * THE PERSON'S OWN ACTS: the one list of what only the person does, refused
 * to every caller that is not the person (hub-auth.ts `allows`), an agent's
 * browser above all (the owner, 2026-11-25: an agent's browser "acts as
 * that agent, with the same powers its tools already have"; what stays his
 * is the permission stop and his recorded picks). Each entry names the act
 * in the words its refusal says.
 *
 * - approving a harness's permission prompt or answering the person's asks:
 *   a page's request (routes/pending.ts), the app's socket
 *   (relay-control.ts `relayPermissionAnswer`, which answers only on a
 *   person's dashboard) and an approved action's approval;
 * - a delegate's reach ask answered from its card (reach-calls.ts `answer`);
 * - whether an agent reads what someone outside wrote, held for the person
 *   (outsiders.ts);
 * - a session handed to another, or taken back, from its menu (control.ts);
 * - a session's away note put away (away-notes.ts `putAway`): nothing takes
 *   the card down but their press or their words to the session;
 * - picks on decision cards and pages: their Send, and a write of a page's
 *   picks into its doc (artifacts/gate.ts, `agent` writers);
 * - pairing and the person's devices, and opening the hub to its networks
 *   (open-network.ts);
 * - sign-ins: accounts, connections, MCP servers, tools, OpenRouter,
 *   GitHub's CLI, and the keys they keep;
 * - where a project's work lives: a folder made, copied or pointed at for
 *   it, a project made with one, and a folder that exists connected to it,
 *   but for the project's own Caw, which connects one the person asks it to
 *   (project-settings.ts `add_place`; the owner's pick "Caw adds it",
 *   ask_9daa1b1f, 2026-12-20). These requests stay refused to every agent's
 *   browser, Caw's among them: its tool is its one way;
 * - a folder of conversations that deletions wait for given up as gone for
 *   good (gone-stores.ts);
 * - a repository whose name or history changed said to be the same project
 *   (changed-origins.ts);
 * - passkeys, and a browser's take-over, hand-back, forgotten sign-ins and
 *   the ones they shared, taken back;
 * - install codes, and the person's preview pass (an agent's is its own,
 *   from `artifact_browse`).
 *
 * Besides it, an agent's browser writes no fleet setting
 * ({@link fleetSettingWrite}): its agent's admin tool does, as the person's
 * ask outside Full Send.
 */

import type { ControlName, DashboardControl } from "@cawco/core/control-table";

/** One of the person's own acts: the requests that make it, and its words. */
interface PersonAct {
  /** `*` any method. */
  readonly method: string;
  readonly path: RegExp;
  readonly words: string;
}

const PERMISSION =
  "Approving a permission prompt or answering the person's ask is the person's alone.";
const REACH =
  "Answering a delegate's reach ask from its card is the person's alone.";
const OUTSIDER =
  "Whether an agent reads what someone outside wrote is the person's alone to say.";
export const PICK_WORDS = "A pick on a decision card is the person's alone.";
const CONTROL =
  "Handing a session to another from its menu is the person's alone: a session takes charge of others with orchestrate.";
const PUT_AWAY = "Putting away a session's away note is the person's alone.";
const REACHABLE = "Opening CawCo to the network is the person's alone.";
const PAIRING = "Pairing and the person's devices are the person's alone.";
const SIGN_IN = "A sign-in, and the keys it keeps, is the person's alone.";
const PASSKEY = "Passkeys are the person's alone.";
const TAKEOVER = "Only the person takes over a browser.";
const FORGET = "Only the person forgets a browser's sign-ins.";
const TAKE_BACK =
  "Who keeps a browser sign-in is the person's to say, and theirs alone to take back.";
const INSTALL = "An install and its one-time code are the person's alone.";
const GIVE_UP_STORE =
  "Giving up a folder that deletions wait for is the person's alone.";
const TRUST_ORIGIN =
  "Whether a repository that changed is still the same project is the person's alone to say.";
const PREVIEW_PASS =
  "The person's preview pass is theirs alone: an agent opens a preview at the address artifact_browse answers.";

const PLACE =
  "Where a project's work lives is the person's to say. The project's own Caw adds a folder that exists, when the person asks it to, with project_settings add_place; making or copying one is the person's alone.";

const PERSON_ACTS: readonly PersonAct[] = [
  { method: "POST", path: /^\/api\/projects$/u, words: PLACE },
  {
    method: "POST",
    path: /^\/api\/projects\/[^/]+\/(?:places|moves|place)(?:\/.*)?$/u,
    words: PLACE,
  },
  {
    method: "POST",
    path: /^\/api\/project-offers\/[^/]+\/accept$/u,
    words: PLACE,
  },
  {
    method: "*",
    path: /^\/api\/actions\/[^/]+\/(?:approve|deny)$/u,
    words: PERMISSION,
  },
  {
    method: "POST",
    path: /^\/api\/asks\/[^/]+\/answer$/u,
    words: PERMISSION,
  },
  {
    method: "POST",
    path: /^\/api\/delegate-asks\/[^/]+\/answer$/u,
    words: REACH,
  },
  {
    method: "POST",
    path: /^\/api\/projects\/[^/]+\/outsiders\/answer$/u,
    words: OUTSIDER,
  },
  {
    method: "POST",
    path: /^\/api\/instances\/[^/]+\/away-note\/put-away$/u,
    words: PUT_AWAY,
  },
  {
    method: "POST",
    path: /^\/api\/instances\/[^/]+\/artifacts\/[^/]+\/send$/u,
    words: PICK_WORDS,
  },
  {
    method: "POST",
    path: /^\/api\/projects\/[^/]+\/decisions\/[^/]+\/send$/u,
    words: PICK_WORDS,
  },
  {
    method: "POST",
    path: /^\/api\/fleet-watch\/notices\/[^/]+\/give-up$/u,
    words: GIVE_UP_STORE,
  },
  {
    method: "POST",
    path: /^\/api\/fleet-watch\/notices\/[^/]+\/trust-origin$/u,
    words: TRUST_ORIGIN,
  },
  { method: "PUT", path: /^\/api\/control$/u, words: CONTROL },
  { method: "PUT", path: /^\/api\/auth\/pairing$/u, words: PAIRING },
  { method: "POST", path: /^\/api\/listens\/open$/u, words: REACHABLE },
  { method: "*", path: /^\/api\/pair\/requests(?:\/.*)?$/u, words: PAIRING },
  { method: "*", path: /^\/api\/devices(?:\/.*)?$/u, words: PAIRING },
  { method: "*", path: /^\/api\/push\/devices(?:\/.*)?$/u, words: PAIRING },
  { method: "*", path: /^\/api\/person\/devices(?:\/.*)?$/u, words: PAIRING },
  {
    method: "*",
    path: /^\/api\/machines\/waiting\/[^/]+\/(?:admit|refuse)$/u,
    words: PAIRING,
  },
  { method: "POST", path: /^\/api\/accounts$/u, words: SIGN_IN },
  { method: "*", path: /^\/api\/accounts\/move-login$/u, words: SIGN_IN },
  { method: "*", path: /^\/api\/accounts\/home-credentials$/u, words: SIGN_IN },
  { method: "*", path: /^\/api\/accounts\/[^/]+\/key$/u, words: SIGN_IN },
  {
    method: "*",
    path: /^\/api\/accounts\/[^/]+\/machines\/[^/]+\/(?:codex-)?signin(?:\/.*)?$/u,
    words: SIGN_IN,
  },
  {
    method: "*",
    path: /^\/api\/connections\/oauth(?:\/.*)?$/u,
    words: SIGN_IN,
  },
  {
    method: "*",
    path: /^\/api\/connections\/[^/]+\/(?:sign-in|key|app)$/u,
    words: SIGN_IN,
  },
  { method: "*", path: /^\/api\/fleet\/mcp\/oauth(?:\/.*)?$/u, words: SIGN_IN },
  { method: "*", path: /^\/api\/fleet\/mcp\/[^/]+\/sign-in$/u, words: SIGN_IN },
  {
    method: "*",
    path: /^\/api\/machines\/[^/]+\/tools\/[^/]+\/signin(?:\/.*)?$/u,
    words: SIGN_IN,
  },
  { method: "*", path: /^\/api\/github-sign-in(?:\/.*)?$/u, words: SIGN_IN },
  { method: "*", path: /^\/api\/openrouter(?:\/.*)?$/u, words: SIGN_IN },
  { method: "*", path: /^\/api\/jev\/typesafe-key$/u, words: SIGN_IN },
  { method: "*", path: /^\/api\/relays\/[^/]+\/secret$/u, words: SIGN_IN },
  {
    method: "*",
    path: /^\/api\/browsers\/[^/]+\/(?:takeover|handback)$/u,
    words: TAKEOVER,
  },
  { method: "*", path: /^\/ws\/browser\//u, words: TAKEOVER },
  { method: "*", path: /^\/api\/browsers\/[^/]+\/remove$/u, words: FORGET },
  {
    method: "*",
    path: /^\/api\/browser-sign-ins(?:\/.*)?$/u,
    words: TAKE_BACK,
  },
  {
    method: "*",
    path: /^\/api\/browsers\/[^/]+\/passkey-(?:advert|answer|refusal)$/u,
    words: PASSKEY,
  },
  // The installer's own report of how it ended (an open route its code
  // authenticates) is the installer's, not the person's act.
  {
    method: "*",
    path: /^\/api\/installs(?!\/code\/)(?:\/.*)?$/u,
    words: INSTALL,
  },
  {
    method: "*",
    path: /^\/api\/preview-(?:ticket|pass)$/u,
    words: PREVIEW_PASS,
  },
];

/** The words that refuse `method path` to anyone but the person, or undefined when it is no act of theirs alone ({@link PERSON_ACTS}). */
export const personActOf = (
  method: string,
  path: string
): string | undefined => {
  const verb = method === "HEAD" ? "GET" : method;
  return PERSON_ACTS.find(
    (act) => (act.method === "*" || act.method === verb) && act.path.test(path)
  )?.words;
};

/** The fleet's settings, which the admin tools write (admin-calls.ts). */
const FLEET_SETTINGS: readonly RegExp[] = [
  /^\/api\/fleet(?:\/.*)?$/u,
  /^\/api\/delegate-types(?:\/.*)?$/u,
  /^\/api\/rules(?:\/.*)?$/u,
  /^\/api\/connections(?:\/.*)?$/u,
  /^\/api\/preview-settings$/u,
];

/** Why an agent's browser writes no fleet setting: its agent's admin tool does, as the person's ask outside Full Send. */
export const FLEET_SETTING_WORDS =
  "An agent changes the fleet's settings with its admin tools (admin_*_write), which ask the person outside Full Send, never from its browser.";

/** Whether `method path` writes a fleet setting ({@link FLEET_SETTINGS}). */
export const fleetSettingWrite = (method: string, path: string): boolean =>
  method !== "GET" &&
  method !== "HEAD" &&
  FLEET_SETTINGS.some((pattern) => pattern.test(path));

/**
 * The dashboard frames that carry the person's own material, which no
 * socket but the person's is sent (wire-socket.ts `limitLine`): the
 * installs and their one-time codes, the pairings and waiting machines,
 * the passkeys, and the browser sign-ins they shared.
 */
const PERSON_FRAMES: ReadonlySet<string> = new Set([
  "installs",
  "hub_auth",
  "passkey_qr",
  "passkey_status",
  "passkey_advert",
  "kept_sign_ins",
]);

/** Whether a socket that is not the person's is sent `message` ({@link PERSON_FRAMES}). */
export const notPersonsOwn = (message: object): boolean => {
  const payload = "payload" in message ? message.payload : undefined;
  return !(
    typeof payload === "object" &&
    payload !== null &&
    "kind" in payload &&
    typeof payload.kind === "string" &&
    PERSON_FRAMES.has(payload.kind)
  );
};

/** Who sends a control from a dashboard: any of them, an agent's browser among them, or the person's alone, with the words that refuse it to any other. */
type ControlSender = "any" | { person: string };

/**
 * EVERY CONTROL A DASHBOARD SENDS A MACHINE (core `DashboardControl`), and
 * who sends it. A control that is not here is the
 * hub's to send, whoever asks for it on a dashboard's socket: it goes out
 * from the route or the tool that decides it (a sign-in, a key, a
 * workspace, a command), which holds who may ask. So a new control is the
 * hub's until it is named here. The person's own beside {@link PERSON_ACTS}:
 * answering a permission prompt or an ask, a session's permission mode,
 * which is where its prompts stop, a tool put on a machine, and a machine's
 * password.
 */
const DASHBOARD_CONTROLS: Readonly<Record<DashboardControl, ControlSender>> = {
  deleteSession: "any",
  folderChanged: "any",
  folderFileSides: "any",
  getContextUsage: "any",
  getSessionInfo: "any",
  ghRepo: "any",
  ghRepos: "any",
  installTool: {
    person: "Installing a tool on a machine is the person's alone.",
  },
  interrupt: "any",
  listSessions: "any",
  mcpServerStatus: "any",
  piDefaultModel: "any",
  probeCapabilities: "any",
  renameSession: "any",
  resolvePermission: { person: PERMISSION },
  setEffort: "any",
  setModel: "any",
  setPermissionMode: {
    person:
      "A session's permission mode, where its prompts stop, is the person's alone.",
  },
  spinOffHeld: "any",
  storedRun: "any",
  supportedCommands: "any",
  tagSession: "any",
  unlockKeychain: { person: SIGN_IN },
};

/** What a dashboard does in place of a control of the hub's, where it has a way of its own. */
const HUB_CONTROL_WAYS: Readonly<Partial<Record<ControlName, string>>> = {
  inspectConfig:
    "Read a machine's config with POST /api/agents/:machineId/inspect.",
  reloadSkills: "Skills reload when synced fleet content changes.",
  workspaceArchive:
    "A workspace retires on its own once its work lands; a held one is discarded with POST /api/workspaces/:id/archive and discard: true.",
};

/** `method`'s entry in `table`; undefined for one it doesn't hold, a method no machine has among them. */
const entryOf = <T>(
  table: Readonly<Record<string, T>>,
  method: string
): T | undefined => (Object.hasOwn(table, method) ? table[method] : undefined);

/**
 * Why a dashboard's control of `method` does not go to its machine
 * ({@link DASHBOARD_CONTROLS}); undefined when it does. `person`: it came on
 * the person's own dashboard. Every control and Ledger command is asked of
 * here (relay-control.ts `relayControl`).
 */
export const controlRefusal = (
  method: string,
  person: boolean
): string | undefined => {
  const sender = entryOf(DASHBOARD_CONTROLS, method);
  if (sender === undefined) {
    const way = entryOf(HUB_CONTROL_WAYS, method);
    return `${method} is the hub's to send.${way ? ` ${way}` : ""}`;
  }
  return sender === "any" || person ? undefined : sender.person;
};

/**
 * What a socket of an agent's browser may not send because the hub would
 * record it as the person's (server.ts `dashboardMessage`): a message to a
 * session and its withdrawal (Ledger `send`, `send.withdraw`), a session
 * started from the dashboard (`spawn`, its row the person's start). The
 * agent sends with
 * `handoff`, starts with `delegate` or `start_session`, and names itself.
 * Beside them, the place picker's listing of a machine's folders (`fs`),
 * which reaches past any agent's own boundary, and no tool of an agent's
 * does.
 */
export const PERSON_SOCKET_WORDS: ReadonlyMap<string, string> = new Map([
  [
    "send",
    "A message from the dashboard is the person's: an agent messages a session with handoff, which names it.",
  ],
  [
    "send.withdraw",
    "A message from the dashboard is the person's: an agent messages a session with handoff, which names it.",
  ],
  [
    "spawn",
    "A session started from the dashboard is the person's: an agent starts one with delegate or start_session, which names it.",
  ],
  // Not the person's words but the person's own reach: the place picker
  // lists any folder of a machine, and no agent tool does; an agent reads
  // its own workspace with its tools.
  [
    "fs",
    "Listing a machine's folders is the person's place picker: an agent reads its own workspace with its own tools.",
  ],
]);
