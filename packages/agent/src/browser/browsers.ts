/**
 * The machine's browsers over both hosts (Projects spec §5.11): a container
 * where the machine's runtime answers, a local Chromium where it has none. A
 * browser is made on the host that answers as it is first made. One made on
 * the local host moves into a container once a runtime answers, at rest,
 * its sign-ins carried by cookie, localStorage and IndexedDB (sign-ins.ts), its local
 * profile removed only once the container holds them. A container browser
 * stays one for good: nothing of it is removed because a runtime was absent
 * for a while (a Mac's agent starting before Colima does); while its runtime
 * does not answer it is not live, and says which runtime is away, and it
 * starts again by itself once that runtime answers. The runtime is looked for as the agent starts, every
 * minute while a browser waits on it, and every 10 minutes while none
 * answers, so a new install is found without a restart. A browser takes its
 * ports as it first starts, not as it is reserved, and stops after 30
 * minutes with no agent connection and no viewer, its profile kept, waking
 * on the next need. The daemon tells the hub the whole list on each change
 * ({@link BrowserFrame}), and answers it whole when the hub asks as the
 * machine registers; `cawco browser` acts on the same records from a
 * terminal.
 *
 * The daemon serves the machine's DevTools gate (gate.ts) on its one port
 * (`BROWSER_GATE_PORT`), with a gate behind it for every browser it keeps a
 * record of, asleep ones and ones only reserved for a session's browser tool
 * too: a session's browser tool connecting wakes its browser (with the stream relay
 * the hub last gave it), and holds it awake while connected. It watches the
 * records' dir, so a browser `cawco browser` starts has its gate as its
 * record is written, and one it removes has none.
 *
 * On a runtime that places containers in a namespace of their own
 * (egress.ts), it follows the machine's network ({@link followNetwork}): such
 * a container copied the machine's network as it started, and is started
 * again once the machine is routed and that copy no longer matches, so it
 * has the internet whenever the machine does, whatever order the machine
 * booted in. Elsewhere nothing is read.
 */
import { watch } from "node:fs";
import type {
  BrowserFrame,
  BrowserKey,
  BrowserPasskeyFault,
  BrowserRelay,
  BrowserRow,
  BrowserRuntime,
  BrowserStartArgs,
  BrowserViewerSession,
} from "@cawco/core/browser";
import { isBrowserKey } from "@cawco/core/browser";
import { makeJoin } from "@cawco/core/effect/join";
import { lookUntil } from "@cawco/core/effect/poll";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock, makeLock } from "@cawco/core/keyed-lock";
import { namedAndMore } from "@cawco/providers/names";
import { Deferred, Effect } from "effect";
import type { AgentPorts } from "../agent-ports";
import { every, runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { BrowserNotStarted } from "./chromium-install";
import {
  ContainerHost,
  keepAdapter,
  nekoSession,
  RELAY_RENEW_MS,
} from "./container-host";
import { closeDoor, openDoor } from "./dashboard-door";
import { followsNetwork, machineNetwork, startAgainDue } from "./egress";
import { frontOrigin, syncOrigins } from "./front-origin";
import {
  gateOf,
  gateTokenFile,
  listenGates,
  servedGates,
  serveGate,
  sharedKeyOf,
  stopGate,
} from "./gate";
import { LocalHost } from "./local-host";
import { detectPasskeyRelay } from "./passkey-detect";
import { addPasskeyExtension, NoPasskeys } from "./passkey-extension";
import { relayKeyOf } from "./relay-urls";
import { findRuntime, type Runtime } from "./runtime";
import {
  clearSignIns,
  missingSignIns,
  readSignIns,
  type SignedInTraceBrowser,
  type SignIns,
  siteOfOrigin,
  type Uncarried,
  writeSignIns,
} from "./sign-ins";
import {
  allBrowsers,
  type BrowserHost,
  type BrowserRecord,
  browsersDir,
  changeBrowser,
  DEVTOOLS_ASK_MS,
  doorOf,
  forgetBrowser,
  holding,
  httpAnswers,
  isRecordChange,
  isSignInKey,
  type MachineNetwork,
  type Progress,
  portsOf,
  portsTaken,
  readBrowser,
  recordFor,
  sitesHeld,
  slotted,
  tryLockOf,
  withBrowser,
  withRecord,
  writeBrowser,
} from "./state";

/** How long a browser with no agent connection and no viewer stays up. */
const BROWSER_IDLE_MS = 30 * 60_000;

/** How often the runtime is looked for again while none answers and no browser waits on it. */
const RUNTIME_RECHECK_MS = 10 * 60_000;

/**
 * How long a browser made for a sign-in stands with none in it and nobody
 * holding it before it is removed: one whose page came up elsewhere, which
 * the person may still go on with (sign-in-browsers.ts), or one this agent's
 * end left half made. Our call: time to read the card and press again.
 */
const UNUSED_MS = 10 * 60_000;

/** How often idle browsers are looked for. */
const TICK_MS = 60_000;

/** How often the machine's network is read ({@link followNetwork}): our call, a few seconds of a page failing at most. */
const NETWORK_POLL_MS = 5000;

let runtime: Runtime | { missing: string } | undefined;
let runtimeAt = 0;

/** The runtime as last found, looked for again when `fresh` or never yet. */
export const browserRuntime = async (
  fresh = false
): Promise<Runtime | { missing: string }> => {
  if (!runtime || fresh) {
    runtime = await findRuntime();
    runtimeAt = Date.now();
  }
  return runtime;
};

const local = new LocalHost();

/** The host a browser being made for the first time is made on: the container host wherever a runtime answers. */
const hostFor = async (): Promise<BrowserHost> => {
  const found = await browserRuntime();
  return "missing" in found ? local : new ContainerHost(found);
};

/** The host that runs `record` as it stands (the runtime may have gone since). */
const hostOf = async (
  record: BrowserRecord
): Promise<BrowserHost | undefined> => {
  if (record.host === "local") {
    return local;
  }
  const found = await browserRuntime();
  return "missing" in found ? undefined : new ContainerHost(found);
};

/** What a start says while it runs, by key: the frame shows it until the record does. */
const starting = new Map<BrowserKey, Progress>();

let lastSent = "";

/**
 * What the registry tells the hub through, and the machine its frames are
 * of. The daemon's; a terminal's `cawco browser` has no hub link, so it
 * passes a port that goes nowhere, and the daemon's watch of the records
 * tells the hub what it wrote.
 */
export type BrowserPorts = Pick<AgentPorts, "browsers" | "machineId">;

const runtimeRow = (found: Runtime | { missing: string }): BrowserRuntime =>
  "missing" in found
    ? { missing: found.missing }
    : { kind: found.kind, endpoint: found.endpoint, version: found.version };

/** The sign-ins of `record`, as the hub is told of them. */
const signInsTold = (record: BrowserRecord): Pick<BrowserRow, "signIns"> => {
  const known = (record.signIns ?? []).map(
    ({ id, origin, share, since, sites }) => ({
      id,
      origin,
      share,
      since,
      sites,
    })
  );
  return known.length > 0 ? { signIns: known } : {};
};

const rowOf = (record: BrowserRecord): BrowserRow => {
  const now = starting.get(record.key);
  const live = record.state === "live";
  const origin = live && frontOrigin(record.key);
  const noPasskeys = live && passkeyFaults.get(record.key);
  return {
    key: record.key,
    name: record.name,
    host: record.host,
    state: now?.state ?? record.state,
    ...(now?.progress ? { progress: now.progress } : {}),
    ...signInsTold(record),
    ...(record.slot === undefined ? {} : { ports: portsOf(record) }),
    lastUsedAt: record.lastUsedAt,
    viewers: 0,
    takeover: record.takeover,
    ...(gateOf(record.key)?.closedWhy ? { closed: true as const } : {}),
    ...(record.why ? { why: record.why } : {}),
    ...(record.next ? { next: record.next } : {}),
    ...(record.handBackGaveUp ? { handBackGaveUp: true as const } : {}),
    ...(origin ? { origin } : {}),
    ...(noPasskeys ? { noPasskeys } : {}),
  };
};

/** Every browser of the machine as its records say. */
export const browserRows = async (): Promise<BrowserRow[]> =>
  (await allBrowsers())
    .sort(
      (a, b) =>
        (a.slot ?? Number.POSITIVE_INFINITY) -
        (b.slot ?? Number.POSITIVE_INFINITY)
    )
    .map(rowOf);

/** The runtime and every browser of the machine, whole, as its records hold them now. */
export const browserFrame = async (
  ports: BrowserPorts
): Promise<BrowserFrame> => {
  const relay = await detectPasskeyRelay();
  const hasRelay = relay.hasBle || relay.hasVhci;
  return {
    kind: "browsers",
    keepsSignIns: true,
    machineId: ports.machineId,
    ...(hasRelay ? { passkeyRelay: relay } : {}),
    runtime: runtimeRow(await browserRuntime()),
    browsers: await browserRows(),
  };
};

/** Tells the hub the runtime and every browser, when anything of it changed. */
const tell = async (ports: BrowserPorts): Promise<void> => {
  // The daemon reads each live browser's page origin (front-origin.ts).
  if (servingGates) {
    syncOrigins(
      new Map(
        (await allBrowsers())
          .filter(
            (record) => record.state === "live" && record.slot !== undefined
          )
          .map((record) => [
            record.key,
            {
              devtools: `http://127.0.0.1:${portsOf(record).devtools}`,
              host: record.host,
            },
          ])
      ),
      // A page's origin that settled is told as any change is.
      () => told(ports),
      // A link that failed: the browser checked, and brought back.
      (key) => reviveBrowser(ports, key),
      (key) =>
        readyPasskeys(key).then(
          () => notePasskeys(ports, key),
          (error: unknown) => {
            console.warn(
              `[browser] ${key} has no passkey extension: ${why(error)}`
            );
            notePasskeys(ports, key, error);
          }
        )
    );
  }
  const frame = await browserFrame(ports);
  const text = JSON.stringify(frame);
  if (text !== lastSent) {
    lastSent = text;
    ports.browsers(frame);
  }
};

const told = (ports: BrowserPorts): void => {
  tell(ports).catch((error: unknown) =>
    console.warn(`[browser] the frame was not sent: ${String(error)}`)
  );
};

/** A record changed outside the registry (the shield's take-over): the hub is told. */
export const browsersChanged = (ports: BrowserPorts): void => told(ports);

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Why each browser's Chromium can't hand its pages' passkey requests on, as last tried ({@link notePasskeys}). */
const passkeyFaults = new Map<BrowserKey, BrowserPasskeyFault>();
const addingPasskeys = makeKeyedLock<BrowserKey>();

/**
 * `key`'s Chromium has the passkey extension, added when it does not
 * (passkey-extension.ts): as the daemon first reaches it, so a request an
 * agent's press makes waits for whoever takes over, however late, and as a
 * take-over starts. Throws why it has none.
 */
export const readyPasskeys = (key: BrowserKey): Promise<void> =>
  addingPasskeys.run(key, async () => {
    const record = await readBrowser(key);
    const host = record && (await hostOf(record));
    if (record?.state === "live" && host) {
      await runPromise(
        addPasskeyExtension(host.devtoolsUrl(record), () =>
          host.passkeyExtension(record)
        )
      );
    }
  });

/** `key`'s Chromium hands its pages' passkey requests on, or why it can't (`error`), which its row says; one that only did not answer says nothing of that. */
export const notePasskeys = (
  ports: BrowserPorts,
  key: BrowserKey,
  error?: unknown
): void => {
  if (error instanceof NoPasskeys) {
    passkeyFaults.set(key, error.fault);
  } else if (error === undefined) {
    passkeyFaults.delete(key);
  }
  told(ports);
};

/** Whether this process serves the gates: the daemon's, never a terminal's. */
let servingGates = false;

/** Writes `key`'s last use as now: a gate connection opened or closed. */
const used = (key: BrowserKey, ports: BrowserPorts): void => {
  changeBrowser(key, (record) => ({ ...record, lastUsedAt: Date.now() }))
    .then(() => told(ports))
    .catch((error: unknown) =>
      console.warn(`[browser] ${key}'s last use was not kept: ${why(error)}`)
    );
};

/** Whether `relay`'s credential holds past the renewal window (its username is `<expiry, s>:<who>`). */
const relayHolds = (relay: BrowserRelay): boolean => {
  const seconds = Number(relay.username.split(":")[0]);
  return (
    Number.isFinite(seconds) && seconds * 1000 > Date.now() + RELAY_RENEW_MS
  );
};

/**
 * What a start of a live browser does with its container's preview-name
 * rules (preview-names.ts) when the hub's names now want others: `match`,
 * the container made again with them; `defer`, kept as it is while another
 * session holds it, and made again once its last connection lets it go
 * ({@link rulesAtRelease}); `keep`, not looked at.
 */
type RulesAt = "match" | "defer" | "keep";

/** The browsers whose rules changed while another session held them: made again at the last release. */
const rulesWaiting = new Set<BrowserKey>();

/**
 * The last connection to `key` let go: a remake its rules waited for
 * ({@link RulesAt} `defer`) happens now, but while the person holds it (a
 * take-over cut every connection), when the next session's acquisition
 * matches them instead.
 */
const rulesAtRelease = (key: BrowserKey, ports: BrowserPorts): void => {
  if (!rulesWaiting.delete(key)) {
    return;
  }
  readBrowser(key)
    .then((record) =>
      record && !record.takeover ? wakeBrowser(ports, key, "match") : undefined
    )
    .catch((error: unknown) =>
      console.warn(
        `[browser] ${key} was not made again for its preview-name rules: ${why(error)}`
      )
    );
};

/**
 * `key`'s DevTools address as its host gives it: with `wake`, the browser
 * started or woken first, with the stream relay the hub last gave it while
 * that credential holds (a container made again keeps its relay), its
 * preview-name rules as `rules` says; without, only while it runs.
 */
const devtoolsOf = async (
  ports: BrowserPorts,
  key: BrowserKey,
  wake: boolean,
  rules: RulesAt
): Promise<string | undefined> => {
  const record = wake
    ? await wakeBrowser(ports, key, rules)
    : await readBrowser(key);
  if (record?.state !== "live") {
    return;
  }
  const host = await hostOf(record);
  return host && (await host.running(record))
    ? host.devtoolsUrl(record)
    : undefined;
};

/**
 * `key` started or woken, with the stream relay the hub last gave it while
 * that credential holds (a container made again keeps its relay), its
 * preview-name rules as `rules` says: its record as it stands then.
 */
export const wakeBrowser = async (
  ports: BrowserPorts,
  key: BrowserKey,
  rules: RulesAt = "keep"
): Promise<BrowserRecord | undefined> => {
  const kept = (await readBrowser(key))?.relay;
  await startBrowser(
    ports,
    {
      key,
      ...(kept && relayHolds(kept) ? { relay: kept } : {}),
    },
    rules
  );
  return readBrowser(key);
};

/**
 * A neko session of its own for one viewer of `key` (core
 * `BROWSER_VIEWER_TOKEN`), the browser woken first when it sleeps.
 */
export const viewerSession = async (
  ports: BrowserPorts,
  key: BrowserKey
): Promise<BrowserViewerSession> => {
  if (!isBrowserKey(key)) {
    throw new Error(`${String(key)} is no browser key.`);
  }
  const before = await readBrowser(key);
  const record =
    before?.state === "live" ? before : await wakeBrowser(ports, key);
  if (!record) {
    throw new Error(`${key} has no record on this machine.`);
  }
  if (record.host !== "container") {
    throw new Error(
      `${key} runs as a local Chromium on this machine: it has no neko session to give a viewer.`
    );
  }
  const { id, token } = await nekoSession(record, "viewer");
  return { session: id, token };
};

/**
 * A browser of its own for one trace of `key`'s (gate.ts `Link`): launched
 * by the host that runs `key`'s, as that host launches it, and given a copy
 * of its sign-ins, read from it and written into the new one by the carry a
 * move into a container makes (sign-ins.ts): its cookies, and the
 * localStorage and IndexedDB of every origin they name. A store that does
 * not carry is named with it, and the trace goes on without. Its close
 * removes it and the copy with it.
 */
const traceBrowserOf = async (
  key: BrowserKey
): Promise<SignedInTraceBrowser> => {
  const record = await readBrowser(key);
  const host = record?.state === "live" ? await hostOf(record) : undefined;
  if (!(record && host && (await host.running(record)))) {
    throw new Error(`${key} does not run.`);
  }
  const [read, launched] = await Promise.allSettled([
    readSignIns(host.devtoolsUrl(record)),
    host.traceBrowser(record),
  ]);
  if (launched.status === "rejected") {
    throw launched.reason;
  }
  const trace = launched.value;
  let signIns: SignIns;
  let uncarried: Uncarried[];
  try {
    if (read.status === "rejected") {
      throw read.reason;
    }
    signIns = read.value;
    uncarried = [
      ...signIns.uncarried,
      ...(await writeSignIns(trace.devtools, signIns)),
    ];
  } catch (error) {
    await trace.close();
    throw error;
  }
  console.info(
    `[browser] ${key}: a trace's browser of its own launched on the ${host.kind} host, ${signIns.cookies.length} cookie(s), ${signIns.storage.length} origin(s)' localStorage and ${signIns.databases.length} origin(s)' IndexedDB read for it, ${uncarried.length} store(s) not carried`
  );
  return { ...trace, uncarried };
};

/** An agent's page in `key`'s browser stood on `origin`: kept with the sign-in it holds of that site, so taking it back clears what it stored there too. */
const stoodOn = (key: BrowserKey, origin: string): void => {
  const site = siteOfOrigin(origin);
  const misses = (record: BrowserRecord | undefined): boolean =>
    !!record?.signIns?.some(
      (one) => one.sites.includes(site) && !one.origins.includes(origin)
    );
  readBrowser(key)
    .then((record) =>
      misses(record)
        ? changeBrowser(key, (now) => ({
            ...now,
            signIns: now.signIns?.map((one) =>
              one.sites.includes(site) && !one.origins.includes(origin)
                ? { ...one, origins: [...one.origins, origin] }
                : one
            ),
          }))
        : undefined
    )
    .catch((error: unknown) =>
      console.warn(
        `[browser] ${key}: a page's origin was not kept with its sign-in: ${why(error)}`
      )
    );
};

/** Serves `record`'s gate behind the machine's one gate port, when this process serves gates. */
const gateFor = (record: BrowserRecord, ports: BrowserPorts): void => {
  if (!servingGates) {
    return;
  }
  const { key } = record;
  const made = !gateOf(key);
  const gate = serveGate({
    key,
    // A session's acquisition matches the rules; while another holds the
    // browser, the remake waits for its release.
    devtools: (wake, alone) =>
      devtoolsOf(ports, key, wake, alone ? "match" : "defer"),
    traceBrowser: () => traceBrowserOf(key),
    seen: (origin) => stoodOn(key, origin),
    used: (held) => {
      used(key, ports);
      if (!held) {
        rulesAtRelease(key, ports);
      }
    },
  });
  // A gate made while the person holds the browser (the daemon restarted
  // mid-take-over, its record read back) starts closed, as the shield
  // closed it: no agent connects until the hand-back opens it.
  if (made && record.takeover) {
    gate.closeAll();
  }
};

/** Every record's gate served, and the gate of a browser no record keeps any more stopped. */
const gatesNow = async (ports: BrowserPorts): Promise<void> => {
  const records = await allBrowsers();
  if (records.some((record) => record.over)) {
    // Work let go: a removal waits on its host, and no gate does.
    removeOver(ports).catch((error: unknown) =>
      console.warn(`[browser] what is over was not removed: ${why(error)}`)
    );
  }
  for (const record of records) {
    gateFor(record, ports);
  }
  // Every browser that has run keeps its dashboard door (dashboard-door.ts):
  // a running one's pages reach the dashboard and the local host's reach
  // everything through it, whether or not a session starts it again after
  // this agent did.
  await Promise.all(
    records.flatMap((record) =>
      record.slot === undefined
        ? []
        : [openDoor(record.key, portsOf(record).door)]
    )
  );
  const kept = new Set(records.map((record) => record.key));
  for (const key of servedGates()) {
    if (!kept.has(key)) {
      await stopGate(key);
    }
  }
};

let gating: Promise<void> | undefined;
let gateAgain = false;

/** {@link gatesNow} as a record is written: one at a time, once more if one was written meanwhile. */
const gatesAsWritten = (ports: BrowserPorts): void => {
  if (gating) {
    gateAgain = true;
    return;
  }
  gating = gatesNow(ports)
    .catch((error: unknown) =>
      console.warn(`[browser] the gates were not served: ${why(error)}`)
    )
    .finally(() => {
      gating = undefined;
      if (gateAgain) {
        gateAgain = false;
        gatesAsWritten(ports);
      }
    });
};

/** Stops `record` on the host it ran on, when that host is still here. */
const stopOn = async (record: BrowserRecord): Promise<void> => {
  await (await hostOf(record))?.stop(record);
};

/** `record` at rest: nobody holds it, and an agent's own browser gives its ports back, so those that sleep keep none from another. */
const asleepOf = (record: BrowserRecord): BrowserRecord => {
  const { slot, ...rested } = record;
  return {
    ...rested,
    ...(slot === undefined || doorOf(record.key) ? {} : { slot }),
    state: "asleep",
    takeover: null,
  };
};

/**
 * Why a container browser cannot start now: its runtime does not answer, in
 * the person's words (WORDS, the error formula): what happened, why, the fix,
 * and what is safe and comes next.
 */
const runtimeAwayWhy = (record: BrowserRecord): string => {
  const madeOn = record.container?.runtime;
  const named = madeOn
    ? `${madeOn.kind === "podman" ? "Podman" : "Docker"} at ${madeOn.endpoint}`
    : "its container runtime";
  return `This browser runs in a container, and ${named} isn't answering, so it can't start. Start the container runtime; the browser starts again by itself, with its sign-ins kept.`;
};

/**
 * `record` whose runtime does not answer, written so (once, while that
 * stays so): not live, its `why` naming the runtime, everything else of it
 * kept (a take-over the person holds included), started again once the
 * runtime answers. Answers that `why`.
 */
const markAway = async (
  record: BrowserRecord,
  ports: BrowserPorts
): Promise<string> => {
  const away = runtimeAwayWhy(record);
  if (!(record.runtimeAway && record.why === away)) {
    await writeBrowser({
      ...record,
      state: "failed",
      runtimeAway: true,
      why: away,
    });
    console.info(
      `[browser] ${record.key}: its container runtime does not answer; kept as it is until it does`
    );
    told(ports);
  }
  return away;
};

/**
 * Whether `record`'s browser, running on `host`, answers on its DevTools: a
 * container can run on with its Chromium dead, or respawned listening on no
 * DevTools port (container-host.ts `#revive`).
 */
const devtoolsAnswers = (
  record: BrowserRecord,
  host: BrowserHost
): Promise<boolean> =>
  httpAnswers(`${host.devtoolsUrl(record)}/json/version`, DEVTOOLS_ASK_MS);

/**
 * Whether `record`'s browser, live, stands as a start asks: running, its
 * DevTools answering, its relay credential good, and its preview-name rules
 * as the hub wants them now unless `rules` keeps them; a change another
 * session's hold defers is noted for its release ({@link rulesAtRelease}).
 * One whose DevTools is silent is started again on its host, which brings
 * its Chromium back.
 */
const standsAsAsked = async (
  record: BrowserRecord,
  host: BrowserHost,
  relay: BrowserRelay | undefined,
  rules: RulesAt
): Promise<boolean> => {
  if (!(
    record.state === "live" &&
    (await host.running(record)) &&
    (await devtoolsAnswers(record, host)) &&
    (await host.servesItsPorts(record)) &&
    !relayDue(record, relay)
  )) {
    return false;
  }
  if (rules === "keep" || !(await host.rulesDue?.(record))) {
    return true;
  }
  if (rules === "defer") {
    rulesWaiting.add(record.key);
    console.info(
      `[browser] ${record.key}: the hub's preview names want other rules; another session holds it, so it is made again once released`
    );
    return true;
  }
  console.info(
    `[browser] ${record.key}: the hub's preview names want other rules; made again with them`
  );
  return false;
};

/**
 * Starts the browser of `key`, or wakes it, on the host this machine has
 * now, and answers its row once it is live; a live one's preview-name rules
 * as `rules` says ({@link RulesAt}).
 */
export const startBrowser = (
  ports: BrowserPorts,
  args: BrowserStartArgs,
  rules: RulesAt = "keep"
): Promise<BrowserRow> => {
  const { key, relay } = args;
  if (!isBrowserKey(key)) {
    return Promise.reject(new Error(`${String(key)} is no browser key.`));
  }
  return withBrowser(key, async () => {
    // Made on the host that answers now; kept on the host it was made on.
    let record =
      (await readBrowser(key)) ??
      (await recordFor(key, key, (await hostFor()).kind));
    const host = await hostOf(record);
    if (!host) {
      throw new Error(await markAway(record, ports));
    }
    if (relay) {
      record = { ...record, relay };
    }
    const held = (await host.heldSlots?.()) ?? new Set<number>();
    record = await slotted(record, held);
    if (await standsAsAsked(record, host, relay, rules)) {
      record = { ...record, lastUsedAt: Date.now() };
      await writeBrowser(record);
      await bringDue(ports, record);
      told(ports);
      return rowOf(record);
    }
    // Its kept slot's ports taken by another program while it was down (a
    // restart, a connection's ephemeral port): it moves to a slot whose
    // ports are free, rather than failing to bind them.
    if (!(await host.running(record)) && (await portsTaken(record))) {
      record = await moveSlot(record, held, "another program holds them");
    }
    const row = await launch(ports, record, host, relay, held);
    // Before any agent connects to it: a connection waits on this start.
    const live = await readBrowser(key);
    if (live) {
      await bringDue(ports, live);
    }
    return row;
  });
};

/** The agents' own browsers holding none of their project's copies, for a sign-in being made there ({@link keepBare}). */
const bare = new Set<BrowserKey>();

/** Nothing is brought into agent's own browser `key` from here on ({@link bringDue}), one under way ended: a sign-in is made there with nothing of its project's beside it. */
export const keepBare = async (key: BrowserKey): Promise<void> => {
  bare.add(key);
  await withRecord(key, () => Promise.resolve());
};

/** The sign-in agent's own browser `key` was kept bare for is over: what is due is brought again. */
export const endBare = (key: BrowserKey): void => {
  bare.delete(key);
};

/**
 * An agent's own browser brought what is due of its project's sign-ins
 * ({@link BrowserRecord.due}), under its lock: the sites' stores read from
 * the browser it shares otherwise (woken for it), and laid in place of what
 * it had of them. Never a site its agent alone holds, and never one a
 * sign-in given to every project is on: the hub carries those itself, so it
 * knows where each is (hub kept-sign-ins.ts). What is due stays due while
 * the person holds the project's browser, whose sign-in is not handed back
 * yet, and is brought once they let go ({@link dueOf}).
 */
const bringDue = async (
  ports: BrowserPorts,
  record: BrowserRecord
): Promise<void> => {
  const { due, key } = record;
  const door = doorOf(key);
  if (!(door && due) || record.over || record.takeover || bare.has(key)) {
    return;
  }
  const shared = await sharedKeyOf(door, ports.machineId);
  const kept = await readBrowser(shared);
  if (kept?.takeover) {
    return;
  }
  const from = kept ? await wakeBrowser(ports, shared) : undefined;
  const projects = sitesHeld(from, "project");
  const stays = new Set([
    ...sitesHeld(record, "agent"),
    ...sitesHeld(from, "everyone"),
    // One given to every project gives way to one made for this project since.
    ...[...sitesHeld(record, "everyone")].filter((site) => !projects.has(site)),
  ]);
  const dueSites =
    due === "all" ? undefined : new Set(due.map((one) => siteOfOrigin(one)));
  const wanted = {
    site: (site: string) => !stays.has(site) && (dueSites?.has(site) ?? true),
    origins: due === "all" ? (record.copied ?? []) : due,
  };
  const at = (one: BrowserRecord): string =>
    `http://127.0.0.1:${portsOf(one).devtools}`;
  const stores = from ? await readSignIns(at(from), wanted) : undefined;
  await clearSignIns(at(record), wanted, async () => {
    if (stores) {
      await writeSignIns(at(record), stores);
    }
  });
  const { due: _due, ...now } = (await readBrowser(key)) ?? record;
  await writeBrowser({
    ...now,
    copied: [
      ...new Set([
        ...(now.copied ?? []),
        ...[...(stores?.storage ?? []), ...(stores?.databases ?? [])].map(
          ({ origin }) => origin
        ),
      ]),
    ],
    signIns: now.signIns?.map((one) =>
      one.share === "everyone"
        ? { ...one, sites: one.sites.filter((site) => !wanted.site(site)) }
        : one
    ),
  });
  console.info(
    `[browser] ${key}: ${stores ? `${stores.cookies.length} cookie(s), ${stores.storage.length} origin(s)' localStorage and ${stores.databases.length} origin(s)' IndexedDB of ${shared} copied in` : `nothing of ${shared} left in it`}`
  );
};

/**
 * `origins`' sites, or `all`, of the project's sign-ins due in agent's own
 * browser `key`: brought now where it runs, else as it next starts.
 */
export const dueOf = async (
  ports: BrowserPorts,
  key: BrowserKey,
  origins: "all" | readonly string[]
): Promise<void> => {
  await changeBrowser(key, ({ due, ...record }) => ({
    ...record,
    due:
      origins === "all" || due === "all"
        ? "all"
        : [...new Set([...(due ?? []), ...origins])],
  }));
  await bringNow(ports, key);
};

/** What is due in agent's own browser `key` brought, where it runs ({@link bringDue}). */
export const bringNow = async (
  ports: BrowserPorts,
  key: BrowserKey
): Promise<void> => {
  if (!(await readBrowser(key))?.due) {
    return;
  }
  await withRecord(key, async (record) => {
    const host = record.state === "live" ? await hostOf(record) : undefined;
    if (host && (await host.running(record))) {
      await bringDue(ports, record);
    }
  });
};

/** The agents' own browsers whose doors share `key` otherwise: a project's sign-in is theirs too. */
export const ownBrowsersOf = async (
  ports: BrowserPorts,
  key: BrowserKey
): Promise<BrowserRecord[]> => {
  const own = (await allBrowsers()).filter((record) => !record.over);
  const theirs = await Promise.all(
    own.map(async (record) => {
      const door = doorOf(record.key);
      return door && (await sharedKeyOf(door, ports.machineId)) === key;
    })
  );
  return own.filter((_, at) => theirs[at]);
};

/** A runtime's or a process's refusal to bind a port another socket holds. */
const BIND_REFUSED = /address already in use|EADDRINUSE/iu;

/** `record` on a slot whose ports are free now, none of `held` nor its own; said in the log with `why`. */
const moveSlot = async (
  record: BrowserRecord,
  held: ReadonlySet<number>,
  said: string
): Promise<BrowserRecord> => {
  const from = portsOf(record);
  const { slot: taken, ...unslotted } = record;
  const placed = await slotted(
    unslotted,
    new Set(taken === undefined ? held : [...held, taken])
  );
  console.info(
    `[browser] ${record.key}: its ports (${Object.values(from).join(", ")}): ${said}; moved to ${Object.values(portsOf(placed)).join(", ")}`
  );
  return placed;
};

/**
 * Starts `record` on `host` and answers its row once live. A port taken
 * between the slot's probe and the runtime's bind moves it once more, to a
 * slot whose ports are free then, and it starts there (its container made
 * again on its volume for its ports). A browser that didn't start shows the
 * person nothing to hold: a take-over it carried (from before a restart)
 * ends with it, and the shield's watch answers its ask as stopped; one still
 * running keeps it.
 */
const launch = async (
  ports: BrowserPorts,
  record: BrowserRecord,
  host: BrowserHost,
  relay: BrowserRelay | undefined,
  held: ReadonlySet<number>,
  moved = false
): Promise<BrowserRow> => {
  const { key } = record;
  starting.set(key, { state: "starting" });
  told(ports);
  try {
    const started = await host.start(record, {
      ...(relay ? { relay } : {}),
      progress: (progress) => {
        starting.set(key, progress);
        told(ports);
      },
    });
    const {
      why: _why,
      next: _next,
      runtimeAway: _away,
      handBackGaveUp: _gaveUp,
      ...live
    } = started;
    const now: BrowserRecord = {
      ...live,
      state: "live",
      lastUsedAt: Date.now(),
    };
    await writeBrowser(now);
    // Made with the rules wanted now: no remake waits on a release.
    rulesWaiting.delete(key);
    console.info(`[browser] ${key} live on the ${host.kind} host`);
    gateFor(now, ports);
    // Its row is the record's: live, not the start's last step.
    starting.delete(key);
    return rowOf(now);
  } catch (error) {
    const running = await host.running(record).catch(() => false);
    if (!(moved || running) && BIND_REFUSED.test(why(error))) {
      const placed = await moveSlot(
        record,
        held,
        `refused at start (${why(error)})`
      );
      return launch(ports, placed, host, relay, held, true);
    }
    const { handBackGaveUp: _gaveUp, next: _next, ...earlier } = record;
    const failed: BrowserRecord = {
      ...earlier,
      state: "failed",
      why: why(error),
      ...(error instanceof BrowserNotStarted ? { next: error.next } : {}),
      ...(running ? {} : { takeover: null }),
    };
    await writeBrowser(failed);
    console.warn(`[browser] ${key} failed to start: ${failed.why}`);
    throw error;
  } finally {
    starting.delete(key);
    told(ports);
  }
};

/** How long a reservation waits for another process making the same key's record. */
const RESERVE_MS = 10_000;
const RESERVE_POLL_MS = 100;

/**
 * `key`'s record, made when it has none, without starting its browser. A
 * start holds the key's lock for minutes while an image builds, but writes
 * the record first: the record is read again rather than the lock waited
 * on, so a reservation never waits on a build.
 */
const reserved = async (key: BrowserKey): Promise<BrowserRecord> => {
  const kept = await readBrowser(key);
  if (kept) {
    return kept;
  }
  // The lock taken, or the record another process made while it held it.
  const looked = await runPromise(
    lookUntil(
      { every: RESERVE_POLL_MS, deadlineMs: RESERVE_MS },
      fromPromise(
        async (): Promise<
          { fd: number } | { made: BrowserRecord } | undefined
        > => {
          const fd = await tryLockOf(key);
          if (fd !== undefined) {
            return { fd };
          }
          const made = await readBrowser(key);
          return made ? { made } : undefined;
        }
      )
    )
  );
  if (looked.kind === "deadline") {
    throw new Error(
      `The browser ${key} is held by another process of this machine, which made no record of it in ${RESERVE_MS / 1000} s.`
    );
  }
  if ("made" in looked.value) {
    return looked.value.made;
  }
  return holding(looked.value.fd, async () =>
    recordFor(key, key, (await hostFor()).kind)
  );
};

/**
 * `key`'s record kept, and its gate served behind the machine's gate port,
 * starting no browser and taking no ports: what a session's browser tool is
 * launched toward (door.ts). The gate wakes the browser as the tool first
 * connects, and the browser takes its ports then.
 */
export const reserveBrowser = async (
  ports: BrowserPorts,
  key: BrowserKey
): Promise<void> => {
  gateFor(await reserved(key), ports);
};

/** Whether a live container's relay credential is near its end, or is for another relay, and a fresh one came. */
const relayDue = (
  record: BrowserRecord,
  relay: BrowserRelay | undefined
): boolean =>
  !!relay &&
  record.host === "container" &&
  (record.relayKey !== relayKeyOf(relay) ||
    (record.relayExpiresAt ?? 0) < Date.now() + RELAY_RENEW_MS);

/** Stops the browser of `key`, keeping its profile. */
export const stopBrowser = async (
  ports: BrowserPorts,
  key: BrowserKey
): Promise<BrowserRow | null> => {
  const row = await withRecord(key, async (record) => {
    starting.set(key, { state: "stopping" });
    told(ports);
    try {
      await stopOn(record);
      const asleep = asleepOf(record);
      await writeBrowser(asleep);
      console.info(`[browser] ${key} asleep`);
      starting.delete(key);
      return rowOf(asleep);
    } finally {
      starting.delete(key);
      told(ports);
    }
  });
  return row ?? null;
};

/**
 * Stops the browser of `key` and deletes its profile and record, all under
 * its lock: whoever waits on it (its links dropped as it went) finds none.
 */
export const removeBrowser = async (
  ports: BrowserPorts,
  key: BrowserKey
): Promise<void> => {
  const removed = await withRecord(key, async (record) => {
    const host = await hostOf(record);
    if (!host) {
      throw new Error(
        `${key}'s profile is a volume of the container runtime, which does not answer now: start it, then remove the browser again.`
      );
    }
    await host.remove(record);
    const owns = await ownBrowsersOf(ports, key);
    await stopGate(key);
    await closeDoor(key);
    await forgetBrowser(key);
    return { owns };
  });
  if (!removed) {
    return;
  }
  console.info(`[browser] ${key} removed`);
  told(ports);
  // Its sign-ins are forgotten in the copies its agents' own browsers hold.
  for (const { key: own } of removed.owns) {
    await dueOf(ports, own, "all").catch((error: unknown) =>
      console.warn(`[browser] ${own} kept ${key}'s sign-ins: ${why(error)}`)
    );
  }
};

/** The browsers being removed now ({@link removeOver}). */
const beingRemoved = new Set<BrowserKey>();

/**
 * Removes every browser that is over: one marked so (its chat ended, its
 * sign-in was carried or never made), an agent's own whose door is gone, and
 * one made for a sign-in that holds none and that nobody held for
 * {@link UNUSED_MS}. Never one the person holds: it goes once they let go.
 * One whose host does not answer stays marked, and is tried at each tick.
 */
const removeOver = async (ports: BrowserPorts): Promise<void> => {
  for (const record of await allBrowsers()) {
    const { key } = record;
    if (
      record.takeover ||
      beingRemoved.has(key) ||
      starting.has(key) ||
      !(await isOver(record))
    ) {
      continue;
    }
    beingRemoved.add(key);
    await removeBrowser(ports, key)
      .catch((error: unknown) =>
        console.warn(`[browser] ${key} is over but not removed: ${why(error)}`)
      )
      .finally(() => beingRemoved.delete(key));
  }
};

const isOver = async (record: BrowserRecord): Promise<boolean> => {
  if (record.over) {
    return true;
  }
  const door = doorOf(record.key);
  if (door && !(await Bun.file(gateTokenFile(door)).exists())) {
    return true;
  }
  const unused = door
    ? sitesHeld(record, "agent").size === 0
    : isSignInKey(record.key) && !record.signIns?.length;
  return unused && Date.now() - record.lastUsedAt > UNUSED_MS;
};

/**
 * Reads every record against its host: a browser that is not running is
 * asleep, whatever its record last said (an agent restart ends a local
 * Chromium; a machine restart, a container). A live one that runs with its
 * DevTools silent is revived ({@link reviveBrowser}).
 */
const readBack = async (ports: BrowserPorts): Promise<void> => {
  const silent: BrowserKey[] = [];
  for (const record of await allBrowsers()) {
    if (starting.has(record.key)) {
      continue;
    }
    await withRecord(record.key, async (now) => {
      if (
        now.state === "asleep" ||
        (now.state === "failed" && !now.runtimeAway)
      ) {
        return;
      }
      const host = await hostOf(now);
      // Its runtime does not answer: not known to run or to have stopped.
      if (!host) {
        await markAway(now, ports);
        return;
      }
      if (!(await host.running(now))) {
        await writeBrowser(asleepOf(now));
      } else if (now.state === "live" && !(await devtoolsAnswers(now, host))) {
        silent.push(now.key);
      }
    }).catch((error: unknown) =>
      console.warn(`[browser] ${record.key} was not read back: ${why(error)}`)
    );
  }
  for (const key of silent) {
    await reviveBrowser(ports, key);
  }
};

/** Each browser's revival under way ({@link reviveBrowser}), by key. */
const reviving = makeJoin<BrowserKey, void>();

/**
 * `key`'s browser checked on its host, as its record says it is live but
 * its DevTools may not answer (the daemon's link to it failed,
 * front-origin.ts; a tick found it silent, {@link readBack}): under its
 * lock, so a start or a stop under way ends first. Still live and running
 * with its DevTools silent, it is started again on its host
 * ({@link launch}): its row says it starts meanwhile, and a container keeps
 * its container (no relay is asked for, so it is not made again for one),
 * its Chromium restarted in place and then the container itself
 * (container-host.ts `#revive`); one that doesn't come back is failed, with
 * why. One that no longer runs is asleep. Settles once that is done, and
 * never rejects: a failure is said in the log. One revival at a time each.
 */
const reviveBrowser = (ports: BrowserPorts, key: BrowserKey): Promise<void> =>
  reviving.runPromise(key, () => revive(ports, key));

/** {@link reviveBrowser}'s one revival of `key`: it never rejects. */
const revive = (ports: BrowserPorts, key: BrowserKey): Promise<void> =>
  withRecord(key, async (record) => {
    if (record.state !== "live") {
      return;
    }
    const host = await hostOf(record);
    if (!host) {
      await markAway(record, ports);
      return;
    }
    if (!(await host.running(record))) {
      await writeBrowser(asleepOf(record));
      told(ports);
      return;
    }
    if (await devtoolsAnswers(record, host)) {
      return;
    }
    console.warn(
      `[browser] ${key} is live but its DevTools does not answer: started again`
    );
    const held = (await host.heldSlots?.()) ?? new Set<number>();
    await launch(ports, record, host, undefined, held);
  }).catch((error: unknown) =>
    console.warn(`[browser] ${key} was not revived: ${why(error)}`)
  );

/**
 * Stops the browsers nobody has used for {@link BROWSER_IDLE_MS}, and those
 * whose relay credential runs out; never one an agent is connected to.
 */
const idleDown = async (ports: BrowserPorts): Promise<void> => {
  const now = Date.now();
  for (const record of await allBrowsers()) {
    if (
      record.state !== "live" ||
      record.takeover ||
      gateOf(record.key)?.held
    ) {
      continue;
    }
    const idle = now - record.lastUsedAt > BROWSER_IDLE_MS;
    const lapsing =
      record.relayExpiresAt !== undefined &&
      record.relayExpiresAt < now + RELAY_RENEW_MS;
    if (idle || lapsing) {
      console.info(
        `[browser] ${record.key} ${idle ? "idle for 30 minutes" : "relay credential near its end"}: stopping`
      );
      await stopBrowser(ports, record.key).catch((error: unknown) =>
        console.warn(`[browser] ${record.key} did not stop: ${why(error)}`)
      );
    }
  }
};

/**
 * The browsers that waited on their runtime, started again now that it
 * answers: each as it was, its container and volume kept.
 */
const backFromAway = async (
  ports: BrowserPorts,
  records: BrowserRecord[]
): Promise<void> => {
  for (const record of records) {
    if (!record.runtimeAway) {
      continue;
    }
    console.info(
      `[browser] ${record.key}: its container runtime answers again; starting it`
    );
    await wakeBrowser(ports, record.key).catch((error: unknown) =>
      console.warn(`[browser] ${record.key} did not start again: ${why(error)}`)
    );
  }
};

/** When each key's last move into a container failed: it is tried again a recheck later. */
const moveFailed = new Map<BrowserKey, number>();

/** Whether `record` stands still: on the local host, no take-over held, no agent connected, nothing starting it. */
const atRest = (record: BrowserRecord): boolean =>
  record.host === "local" &&
  !record.takeover &&
  !gateOf(record.key)?.held &&
  !starting.has(record.key);

/** The move under way, if one is: aborted, and awaited, as the agent stops ({@link stopBrowsers}). */
let moving:
  { abort: AbortController; done: Deferred.Deferred<void> } | undefined;
/** The agent is stopping: no move starts. */
let stopping = false;

/** Throws once `signal` is aborted: the agent stops, and the move goes its failure path. */
const goOn = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw new Error("the agent is stopping");
  }
};

/**
 * The registry's part of the agent's stop (daemon.ts's finalizer): no move
 * starts from now on, and one under way is aborted and its own failure path
 * awaited, so the container and volume it made are removed before the agent
 * exits. A step under way (an image build among them) runs to its end first.
 */
export const stopBrowsers: Effect.Effect<void> = Effect.suspend(() => {
  stopping = true;
  const under = moving;
  if (!under) {
    return Effect.void;
  }
  under.abort.abort();
  return Deferred.await(under.done);
});

/**
 * The container `into` names made on `container`, `signIns` written into its
 * Chromium and read back from it, then its record written: the one write
 * that changes a moved browser's host. First, whatever an earlier attempt
 * cut short left labelled with its key is removed: a browser on the local
 * host owns nothing on the runtime. Any step failing, or the agent stopping
 * (`signal`), removes everything labelled with its key again, and says why.
 */
const intoContainer = async (
  ports: BrowserPorts,
  container: ContainerHost,
  into: BrowserRecord,
  signIns: SignIns,
  signal: AbortSignal
): Promise<void> => {
  const { key, relay } = into;
  await container.removeLabelled(key);
  try {
    goOn(signal);
    const made = await container.start(into, {
      ...(relay && relayHolds(relay) ? { relay } : {}),
      progress: (progress) => {
        starting.set(key, progress);
        told(ports);
      },
    });
    goOn(signal);
    const at = container.devtoolsUrl(made);
    await writeSignIns(at, signIns);
    goOn(signal);
    const missing = await missingSignIns(at, signIns);
    if (missing.length > 0) {
      throw new Error(
        `the container's Chromium does not hold ${namedAndMore(missing)}`
      );
    }
    goOn(signal);
    await writeBrowser({ ...made, state: "live", lastUsedAt: Date.now() });
    gateFor(made, ports);
  } catch (error) {
    await container
      .removeLabelled(key)
      .catch((removing: unknown) =>
        console.warn(
          `[browser] ${key}: the container made for its move was not removed: ${why(removing)}`
        )
      );
    throw error;
  }
};

/**
 * `key`'s browser, made on the local host while no runtime answered, moved
 * into a container now that `answering` does, at rest (`atRest`), under its
 * lock. Its sign-ins carry by cookie, localStorage and IndexedDB (sign-ins.ts): read
 * from the local Chromium at its own slot's ports (started for it when
 * asleep), which then stops, since the container takes the same ports or,
 * where another agent's container holds that slot, the next free one;
 * written into the container's Chromium once it is live; and read back
 * from it. Only then is the record
 * written, its host changed this once, and the local profile removed. A move
 * that fails on the way removes the container and volume made for it and
 * leaves the record as it was, on the local host.
 */
const moveIntoContainer = (
  ports: BrowserPorts,
  key: BrowserKey,
  answering: Runtime
): Promise<void> =>
  withRecord(key, async (record) => {
    if (!atRest(record)) {
      return;
    }
    const container = new ContainerHost(answering);
    const abort = new AbortController();
    const done = Deferred.makeUnsafe<void>();
    moving = { abort, done };
    starting.set(key, { state: "starting" });
    told(ports);
    try {
      // The sign-ins are read at the ports the local Chromium runs on: its
      // own slot. The container's slot is taken only once it stopped, since
      // another agent's container may hold that slot (heldSlots counts
      // stopped ones), and a slot moved under a live local Chromium names
      // ports nothing listens on.
      let from: BrowserRecord = await slotted(record);
      if (!(from.state === "live" && (await local.running(from)))) {
        from = await local.start(from, { progress: () => undefined });
      }
      const signIns = await readSignIns(local.devtoolsUrl(from), {
        site: () => true,
        origins: (from.signIns ?? []).flatMap((one) => one.origins),
      });
      // The local profile goes once the move is done, so a store that can't
      // be read keeps the browser here.
      const unread = signIns.uncarried.filter((one) => !one.byRule);
      if (unread.length > 0) {
        throw new Error(
          `${namedAndMore(unread.map((one) => `${one.what} (${one.why})`))} could not be read`
        );
      }
      await local.stop(from);
      goOn(abort.signal);
      const placed = await slotted(from, await container.heldSlots());
      const {
        local: _local,
        why: _why,
        next: _next,
        runtimeAway: _away,
        handBackGaveUp: _gaveUp,
        ...kept
      } = placed;
      await intoContainer(
        ports,
        container,
        { ...kept, host: "container", state: "asleep" },
        signIns,
        abort.signal
      );
      moveFailed.delete(key);
      const removed = await local.remove(from).then(
        () => true,
        (removing: unknown) => {
          console.warn(
            `[browser] ${key}: its local profile was not removed after its move: ${why(removing)}`
          );
          return false;
        }
      );
      console.info(
        `[browser] ${key} moved into a container: ${signIns.cookies.length} cookie(s), ${signIns.storage.length} origin(s)' localStorage and ${signIns.databases.length} origin(s)' IndexedDB carried${removed ? ", its local profile removed" : ""}`
      );
    } catch (error) {
      moveFailed.set(key, Date.now());
      console.warn(
        `[browser] ${key} was not moved into a container, and stays on the local host: ${why(error)}`
      );
    } finally {
      moving = undefined;
      Deferred.doneUnsafe(done, Effect.void);
      starting.delete(key);
      told(ports);
    }
  });

/** Every local browser moved into a container now that `answering` answers, each at rest, a failed one a recheck later. */
const moveLocals = async (
  ports: BrowserPorts,
  records: BrowserRecord[],
  answering: Runtime
): Promise<void> => {
  const now = Date.now();
  for (const record of records) {
    if (
      stopping ||
      !atRest(record) ||
      now - (moveFailed.get(record.key) ?? 0) < RUNTIME_RECHECK_MS
    ) {
      continue;
    }
    await moveIntoContainer(ports, record.key, answering);
  }
};

/**
 * `key`'s browser, live, stopped and started again under its lock because
 * the machine's network is `now` and its container's namespace was made from
 * another ({@link followNetwork}). A start makes its namespace anew from the
 * machine's network as it stands; the stop cuts its held connections with
 * the gate's "The browser stopped.", and each door's pages open again.
 */
const startAgainOnNetwork = (
  ports: BrowserPorts,
  key: BrowserKey,
  now: MachineNetwork
): Promise<void> =>
  withRecord(key, async (record) => {
    if (!(
      record.state === "live" && startAgainDue(record.container?.network, now)
    )) {
      return;
    }
    const host = await hostOf(record);
    if (!(host && (await host.running(record)))) {
      return;
    }
    console.info(
      `[browser] ${key}: the machine's network is ${JSON.stringify(now)}, its container started on ${JSON.stringify(record.container?.network)}; starting it again`
    );
    await host.stop(record);
    const { relay } = record;
    await launch(
      ports,
      record,
      host,
      relay && relayHolds(relay) ? relay : undefined,
      (await host.heldSlots?.()) ?? new Set<number>()
    );
  });

/** What {@link followNetwork} reads and acts through: the daemon's own unless a probe gives others. */
interface NetworkFollowing {
  /** How often the machine's network is read. */
  pollMs?: number;
  read?: () => Promise<MachineNetwork>;
  records?: () => Promise<BrowserRecord[]>;
  startAgain?: (key: BrowserKey, now: MachineNetwork) => Promise<void>;
}

/** A running {@link followNetwork}: its sweep, run by each tick, and its stop. */
interface NetworkFollower {
  stop: () => void;
  /** Reads the machine's network and starts again every live browser {@link startAgainDue} names. */
  sweep: () => Promise<void>;
}

/**
 * Follows the machine's network: read every {@link NETWORK_POLL_MS}, and at
 * its start, whenever the reading changes, and at each {@link sweep} (the
 * minute's tick), every live record whose container
 * {@link startAgainDue} names is stopped and started again
 * ({@link startAgainOnNetwork}). One sweep at a time; a reading that changes
 * during one is swept after it.
 */
const followNetwork = (
  ports: BrowserPorts,
  {
    pollMs = NETWORK_POLL_MS,
    read = machineNetwork,
    records = allBrowsers,
    startAgain = (key, now) => startAgainOnNetwork(ports, key, now),
  }: NetworkFollowing = {}
): NetworkFollower => {
  let last = "";
  const queue = makeLock();
  const once = async (always: boolean): Promise<void> => {
    const now = await read();
    const said = JSON.stringify(now);
    if (!always && said === last) {
      return;
    }
    last = said;
    for (const record of await records()) {
      if (
        record.state === "live" &&
        startAgainDue(record.container?.network, now)
      ) {
        await startAgain(record.key, now).catch((error: unknown) =>
          console.warn(
            `[browser] ${record.key} was not started again on the machine's network: ${why(error)}`
          )
        );
      }
    }
  };
  const look = (always: boolean): Promise<void> =>
    queue.run(() => once(always));
  const unread = (error: unknown): string =>
    `[browser] the machine's network was not read: ${why(error)}`;
  const stop = every(
    "browser network",
    pollMs,
    fromPromise(() => look(false)),
    unread
  );
  look(true).catch((error: unknown) => console.warn(unread(error)));
  return { sweep: () => look(true), stop };
};

/** The daemon's {@link followNetwork}, while {@link watchBrowsers} runs on a runtime that places containers in a namespace of their own. */
let following: NetworkFollower | undefined;

/**
 * The machine's network followed while `found` places containers in a
 * namespace of their own (egress.ts `followsNetwork`), and not otherwise:
 * started as it first does (its start sweeps), swept on each tick after,
 * stopped once it no longer does.
 */
const followAsPlaced = async (
  ports: BrowserPorts,
  found: Runtime | { missing: string }
): Promise<void> => {
  if (!followsNetwork(found)) {
    following?.stop();
    following = undefined;
    return;
  }
  if (following) {
    await following.sweep();
    return;
  }
  following = followNetwork(ports);
};

/** One tick: the runtime again when due, every browser's gate, the records against their hosts, those that waited on the runtime started again, the local ones moved into a container once it answers, those whose namespace the machine's network outgrew started again, the idle ones down, and the frame. */
const tick = async (ports: BrowserPorts): Promise<void> => {
  const records = await allBrowsers();
  const waiting = records.some((record) => record.runtimeAway);
  const missing = "missing" in (await browserRuntime());
  if (waiting || (missing && Date.now() - runtimeAt > RUNTIME_RECHECK_MS)) {
    await browserRuntime(true);
  }
  await gatesNow(ports);
  await readBack(ports);
  const found = await browserRuntime();
  if (!("missing" in found)) {
    await backFromAway(ports, await allBrowsers());
    await moveLocals(ports, await allBrowsers(), found);
  }
  // After the records are read back: a container the machine's restart
  // stopped is asleep then, and only a running one starts again.
  await followAsPlaced(ports, found);
  await removeOver(ports);
  await idleDown(ports);
  await tell(ports);
};

/**
 * The daemon's part: the runtime and the records read as it starts, every
 * gate served and served again as any record is written (a terminal's
 * `cawco browser start` among them), then a tick every minute, which
 * follows the machine's network where the runtime asks it
 * ({@link followAsPlaced}). Answers its stop, which the daemon's scope runs
 * as it ends: the records' watch closed, the network's reading and the tick
 * cleared.
 *
 * The watch covers the records' dir alone: a local Chromium writes its
 * profile under `chromium/` (state.ts `chromiumDir`), so on macOS, where a
 * dir's watch is an FSEvents stream over its whole tree, fseventsd queues
 * the daemon nothing of a running browser.
 */
export const watchBrowsers = async (
  ports: BrowserPorts
): Promise<() => void> => {
  servingGates = true;
  await makeFolder(browsersDir(), { mode: 0o700 });
  // A local browser's profile an earlier agent kept beside its record moves
  // under `chromium/` before anything starts one (local-host.ts `moveKeptFiles`).
  await local.moveKeptFiles();
  // Every kept browser's gate made before the port answers, so a connection
  // as the agent starts meets its gate as its record says: closed under a
  // take-over the daemon restarted in (`gateFor`), never the no-browser 404.
  await gatesNow(ports);
  listenGates();
  const records = watch(browsersDir(), { recursive: true }, (_event, name) => {
    if (name && isRecordChange(name)) {
      gatesAsWritten(ports);
    }
  });
  records.unref();
  let ticks: (() => void) | undefined;
  const stop = (): void => {
    records.close();
    following?.stop();
    following = undefined;
    ticks?.();
  };
  try {
    const found = await browserRuntime(true);
    console.info(
      "missing" in found
        ? "[browser] no container runtime: browsers run as local Chromium"
        : `[browser] runtime ${found.kind} ${found.version} (API ${found.api}${found.rootless ? `, rootless${found.rootlessNetwork ? ` on ${found.rootlessNetwork}` : ""}` : ""}) at ${found.endpoint}`
    );
    await tick(ports);
    // Containers that ran on past the agent's last stop get the virtual BLE
    // adapter that stopped with it, so their passkey relay holds.
    if (
      (await allBrowsers()).some(
        (record) => record.host === "container" && record.state === "live"
      )
    ) {
      await keepAdapter("the live containers");
    }
  } catch (error) {
    stop();
    throw error;
  }
  // A tick waits on a browser's lock while a start holds it (an image build
  // takes minutes): the next one waits for it rather than stacking behind it.
  ticks = every(
    "browser tick",
    TICK_MS,
    fromPromise(() => tick(ports)),
    (error) => `[browser] tick failed: ${why(error)}`
  );
  return stop;
};
