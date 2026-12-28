/**
 * Where the machine keeps its browsers, and the one shape both hosts speak.
 *
 * Each browser has a dir of its own under `<data>/browsers/<slug>/`: its
 * record (`record.json`, written whole by core's state-file) and its lock
 * (`lock`, held by whoever starts, stops or removes it: the daemon, or
 * `cawco browser` in a terminal). The record is the truth both read: the
 * daemon's frames, its idle-down and the CLI act on the same file, so
 * neither needs the other running. A record holds neko's passwords, so the
 * dirs are 0700 and the record 0600.
 *
 * On the local host, Chromium's own files (its profile and its output) are
 * under `<data>/chromium/<slug>/` ({@link chromiumDir}), outside the dir the
 * daemon watches for records (browsers.ts `watchBrowsers`): a running
 * Chromium writes its profile many times a second, and on macOS a watch
 * of a dir is an FSEvents stream over everything beneath it, so each of
 * those writes would be queued by fseventsd for the daemon and handed to it.
 */
import { randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { readWithin } from "@cawco/core/bounded";
import {
  BROWSER_SLOTS,
  type BrowserHostKind,
  type BrowserKey,
  type BrowserPorts,
  type BrowserRelay,
  type BrowserRow,
  type BrowserSignIn,
  type BrowserState,
  browserSlug,
  isBrowserKey,
} from "@cawco/core/browser";
import type { MediaPath } from "@cawco/core/capabilities";
import { browserPorts } from "@cawco/core/env-ports";
import {
  isStillAt,
  lockBy,
  openLockFile,
  tryLock,
  unlock,
} from "@cawco/core/flock";
import { makeFolder } from "@cawco/core/folders";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import {
  isDamagedRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { Effect } from "effect";
import { runPromise } from "../daemon-runtime";
import { BrowserRecordSchema } from "../stored-shapes";

/**
 * The machine's network as pasta copies it when a container starts: whether
 * it has an IPv4 default route, the first nameserver, and the IPv4 address
 * of the default route's interface. pasta takes that address as the
 * namespace's own and as the target of `--map-guest-addr` (resolved once, at
 * start), so `host.containers.internal` and `host-gateway` reach the
 * machine only while it holds it.
 */
export interface MachineNetwork {
  /** The default route's interface's IPv4 address. */
  address?: string;
  /** The first nameserver of /etc/resolv.conf. */
  resolver?: string;
  routed: boolean;
}

/** What a browser's record keeps between processes. */
export interface BrowserRecord {
  /** The container host's: its container, image and volume, what its media port was published for, and neko's two passwords. */
  container?: {
    /** Its slot's address on the runtime's media network (media-network.ts): one made elsewhere is made again. */
    address?: string;
    adminPassword: string;
    id: string;
    image: string;
    /** What its media port was published, and neko's candidates advertised, for. */
    media: MediaPath;
    /**
     * The machine's network as it stood when this container last started;
     * only where the container has a namespace of its own (egress.ts): it is
     * started again when the machine's network no longer matches.
     */
    network?: MachineNetwork;
    /**
     * Chromium's `--host-resolver-rules` it was made with: the hub's preview
     * names that resolve to this machine's loopback, mapped to the machine
     * (preview-names.ts). One made for other rules is made again.
     */
    hostRules?: string;
    /**
     * The `--proxy-pac-url` it was made with (hub-pac.ts): the script that
     * sends the hub's ports and the dashboard's origins to its dashboard
     * door. One made for another is made again.
     */
    pac?: string;
    /** The dashboard's origins its PAC was made from, kept for a start while the hub doesn't answer. */
    pacOrigins?: string[];
    /**
     * Its dashboard door as it was made with it (dashboard-door.ts): the key
     * its Chromium accepts, and where its socat carries the door's port. One
     * made with another, or none, is made again.
     */
    door?: { spki: string; target: string };
    /**
     * The host path bound at its `/run/dbus` for BlueZ (bluez-bus.ts): its
     * proxy's folder, or the machine's system bus. One made with another, or
     * none, is made again.
     */
    bluez?: string;
    /** The ports it was published on: one made for other ports is made again. */
    ports?: BrowserPorts;
    /** The runtime it was made on, as the record names it while that runtime is away. */
    runtime?: { endpoint: string; kind: "docker" | "podman" };
    /**
     * The most processes and threads its runtime lets it have (container-host.ts
     * `TASKS`). One made for another, or its runtime's own, is made again.
     */
    tasks?: number;
    /** The STUN server neko's own ICE servers name (core `stunServer`): one made for another is made again. */
    stun?: string;
    userPassword: string;
    volume: string;
  };
  /** The origins whose storage was copied in from its project's browser, an agent's own browser's alone: what a sign-in there clears first. */
  copied?: string[];
  /**
   * What of its project's sign-ins is still to be copied in, an agent's own
   * browser's alone ({@link BrowserKey} `agent:`): `all` as it is new, or
   * the origins signed in to on the project since it last ran (browsers.ts
   * `bringDue`).
   */
  due?: "all" | string[];
  /** `failed` because its hand-back gave up (shield.ts `giveUpHandBack`), not because it did not start; cleared by any later start. */
  handBackGaveUp?: true;
  /**
   * The host it runs on. A browser made for the first time picks it from
   * what answers then; one made on the local host moves into a container
   * once a runtime answers, its sign-ins carried (browsers.ts
   * `moveIntoContainer`), and a container browser stays one for good.
   */
  host: BrowserHostKind;
  key: BrowserKey;
  lastUsedAt: number;
  /** The local host's Chromium, by its identity, so a later process signals only it. */
  local?: {
    bootId?: string;
    pid: number;
    procStart: string;
    /** The `--proxy-server` it was started with (its dashboard door, dashboard-door.ts): one started without it is started again. */
    proxy?: string;
    /** The door key its Chromium accepts (dashboard-door.ts `doorSpki`): one started with another is started again. */
    spki?: string;
  };
  name: string;
  /** {@link BrowserRow.next}, while it is `failed` for something the person can put right; cleared by any later start. */
  next?: BrowserRow["next"];
  /** Nothing is to be found in it any more: removed with its profile as soon as its host answers (browsers.ts `removeOver`), and no agent's door leads to it meanwhile. */
  over?: true;
  /**
   * The stream relay's credential the hub's last `browser.start` brought: a
   * wake by the gate starts with it, so a container made again keeps its
   * relay.
   */
  relay?: BrowserRelay;
  /** When the stream relay's credential the container was started with lapses (ms epoch). */
  relayExpiresAt?: number;
  /** The relay that credential is for, its URLs and its reach (relay-urls.ts `relayKeyOf`). */
  relayKey?: string;
  /**
   * A container browser whose runtime does not answer now: not live, its
   * `why` naming the runtime, started again as soon as the runtime answers.
   * Its container and volume are kept.
   */
  runtimeAway?: true;
  /** The sign-ins made in it for an ask, and its copies of those every project has (core `BrowserSignIn`), each with every origin of its sites known to hold storage here: what a take-back clears. */
  signIns?: HeldSignIn[];
  /**
   * Its place in BROWSER_PORTS, taken as it first starts and kept until it is
   * removed. None while it was only reserved for a session's browser tool,
   * and none for an agent's own browser at rest, so the ones that sleep keep
   * no ports from the others.
   */
  slot?: number;
  state: BrowserState;
  takeover: BrowserRow["takeover"];
  why?: string;
}

/**
 * A sign-in as a browser's record keeps it. One made for its project
 * (`project`) keeps its place from an older one given to every project
 * (sign-in-browsers.ts `putSignIn`).
 */
export interface HeldSignIn extends BrowserSignIn {
  /** Every origin of its sites known to hold storage here: where the person's page went, and where an agent's page stood since. */
  origins: string[];
  /** Of `sites`, those signed in to rather than passed through (core `CarriedSignIn`): a sign-in's own browser's alone, until it is carried. */
  own?: string[];
}

/** The key of agent door `id`'s own browser. */
export const agentKey = (id: string): BrowserKey => `agent:${id}`;

/** The agent door whose own browser `key` is; undefined for any other browser. */
export const doorOf = (key: BrowserKey): string | undefined =>
  key.startsWith("agent:") ? key.slice("agent:".length) : undefined;

/** Whether `key` is a browser made for one sign-in every project gets. */
export const isSignInKey = (key: BrowserKey): boolean =>
  key.startsWith("signin:");

/** The sites of the sign-ins `record`'s browser holds for `share`. */
export const sitesHeld = (
  record: Pick<BrowserRecord, "signIns"> | undefined,
  share: HeldSignIn["share"]
): ReadonlySet<string> =>
  new Set(
    (record?.signIns ?? [])
      .filter((one) => one.share === share)
      .flatMap((one) => one.sites)
  );

/** Whether `record` is an agent's own browser its door leads to: one that holds a sign-in of its agent's, and is not over. */
export const leadsTo = (record: BrowserRecord | undefined): boolean =>
  !!record && !record.over && sitesHeld(record, "agent").size > 0;

/** A host's part of a browser: the container's or the local Chromium's lifecycle. */
export interface BrowserHost {
  /** The DevTools address the gate (and nothing else) connects to. */
  devtoolsUrl: (record: BrowserRecord) => string;
  /** The slots another agent's browsers hold on this host's runtime, running or stopped; none where the host shares nothing. */
  heldSlots?: () => Promise<ReadonlySet<number>>;
  readonly kind: BrowserHostKind;
  /** Where the passkey extension's files are, as this host's Chromium reads them (passkey-extension.ts). */
  passkeyExtension: (record: BrowserRecord) => Promise<string>;
  /** Stops it and deletes its profile. */
  remove: (record: BrowserRecord) => Promise<void>;
  /**
   * Whether the record's container was made with other preview-name rules
   * than the hub wants now (container-host.ts); none on a host that maps no
   * names.
   */
  rulesDue?: (record: BrowserRecord) => Promise<boolean>;
  /** Whether the record's browser runs now, read from the runtime or the process. */
  running: (record: BrowserRecord) => Promise<boolean>;
  /**
   * Whether its running browser serves on the ports its slot names now: one
   * made for others (the ports moved below the ephemeral range on
   * 2026-10-26, core `BROWSER_PORTS`) is made again on its profile.
   */
  servesItsPorts: (record: BrowserRecord) => Promise<boolean>;
  /** Starts (or wakes) it and answers the record once it is live. */
  start: (
    record: BrowserRecord,
    options: { relay?: BrowserRelay; progress: (row: Progress) => void }
  ) => Promise<BrowserRecord>;
  /** Stops it, keeping its profile, with every sign-in in it (sign-ins.ts `closeChromium`). */
  stop: (record: BrowserRecord) => Promise<void>;
  /**
   * A second Chromium for one trace of the record's running browser (gate.ts
   * `Link`), launched as this host launches the record's, on a profile of
   * its own that holds nothing yet: answered once its DevTools answers.
   */
  traceBrowser: (record: BrowserRecord) => Promise<TraceBrowser>;
  readonly viewer: "neko" | "cdp";
}

/**
 * The Chromium one trace runs in, apart from its project's browser: a trace
 * records every page of the browser it runs in (gate.ts). Nothing of it
 * outlives {@link TraceBrowser.close}; one an agent's end left behind is
 * removed by the next one its host launches.
 */
export interface TraceBrowser {
  /** Ends its Chromium and removes its profile. */
  close: () => Promise<void>;
  /** Its DevTools address on this machine, `http://127.0.0.1:<port>`. */
  devtools: string;
}

/** A start's word while it pulls or builds the image. */
export type Progress = Pick<BrowserRow, "state" | "progress">;

/** Every browser's dir. */
export const browsersDir = (): string => join(cawcoDataDir(), "browsers");

/** The file in a browsers dir naming the agent that keeps them. */
const OWNER_FILE = "owner";

/**
 * This agent's mark on what it makes on a container runtime (its containers'
 * and volumes' names and owner label, container-host.ts): a random id kept
 * in its browsers dir beside the records, made once (an exclusive create, so
 * the daemon and `cawco browser` agree on it). A machine's id is every
 * agent's on it (core machine-id.ts hashes `/etc/machine-id` or the Mac's
 * IOPlatformUUID with the host's name), so two agents of one machine on one
 * runtime (two users of a rootful Docker, two scratch fleets) keep the same
 * keys; their owners are their own.
 */
export const browserOwner = async (): Promise<string> => {
  const kept = await keptBrowserOwner(browsersDir());
  if (kept) {
    return kept;
  }
  await makeFolder(browsersDir(), { mode: 0o700 });
  const made = randomBytes(6).toString("hex");
  try {
    await writeFile(join(browsersDir(), OWNER_FILE), `${made}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    return made;
  } catch (error) {
    const first = await keptBrowserOwner(browsersDir());
    if (errnoCode(error) === "EEXIST" && first) {
      return first;
    }
    throw error;
  }
};

/** The owner the browsers dir `dir` names, or undefined while its agent has made none. */
const keptBrowserOwner = async (dir: string): Promise<string | undefined> =>
  (await readFile(join(dir, OWNER_FILE), "utf8").catch(() => "")).trim() ||
  undefined;

/** One browser's dir. */
export const browserDir = (key: BrowserKey): string =>
  join(browsersDir(), browserSlug(key));

/** One local browser's Chromium files: its profile and its output, beside no record. */
export const chromiumDir = (key: BrowserKey): string =>
  join(cawcoDataDir(), "chromium", browserSlug(key));

const RECORD_FILE = "record.json";

const recordFile = (key: BrowserKey): string =>
  join(browserDir(key), RECORD_FILE);

/** The record of `key`, or undefined when it has none (or it is damaged, said once in the log). */
export const readBrowser = async (
  key: BrowserKey
): Promise<BrowserRecord | undefined> => {
  try {
    return await readRecord(recordFile(key), BrowserRecordSchema);
  } catch (error) {
    if (isDamagedRecord(error)) {
      console.warn(`[browser] ${error.message}; ${key} starts afresh`);
      return;
    }
    throw error;
  }
};

/** Writes `record` whole. */
export const writeBrowser = async (record: BrowserRecord): Promise<void> => {
  await makeFolder(browserDir(record.key), { mode: 0o700 });
  await writeStateFile(
    recordFile(record.key),
    `${JSON.stringify(record, null, 2)}\n`,
    { mode: 0o600 }
  );
};

/** What a removed browser's dir is renamed to before it is deleted: no browser's name. */
const GONE = ".gone-";

/** Whether a change at `name` in the browsers' dir is a record's: one written, or a removed browser's gone. */
export const isRecordChange = (name: string): boolean =>
  name.startsWith(GONE) || name.endsWith(RECORD_FILE);

/**
 * Deletes `key`'s dirs, under its lock ({@link withBrowser}): its local
 * Chromium's profile and output, then its record and the lock itself. Those
 * go at once, by their dir's name, so whoever waits on the lock finds no
 * browser here, and a new one's dir is never the one deleted. A dir an ended
 * process left so goes too.
 */
export const forgetBrowser = async (key: BrowserKey): Promise<void> => {
  await rm(chromiumDir(key), { recursive: true, force: true });
  await rename(
    browserDir(key),
    join(browsersDir(), `${GONE}${randomBytes(8).toString("hex")}`)
  ).catch(unlessGone(undefined));
  const left = (await readdir(browsersDir())).filter((name) =>
    name.startsWith(GONE)
  );
  await Promise.all(
    left.map((name) =>
      rm(join(browsersDir(), name), { recursive: true, force: true })
    )
  );
};

/**
 * `key`'s record as `change` leaves it, written under its lock; undefined
 * when it has none.
 */
export const changeBrowser = (
  key: BrowserKey,
  change: (record: BrowserRecord) => BrowserRecord
): Promise<BrowserRecord | undefined> =>
  withRecord(key, async (record) => {
    const next = change(record);
    await writeBrowser(next);
    return next;
  });

/** `key`'s browser is over: no door leads to it from here on, and it is removed (browsers.ts `removeOver`). */
export const endBrowser = async (key: BrowserKey): Promise<void> => {
  await changeBrowser(key, (record) => ({ ...record, over: true }));
};

/** Every browser this machine keeps a record of. */
export const allBrowsers = async (): Promise<BrowserRecord[]> => {
  const names = await readdir(browsersDir()).catch((): string[] => []);
  const keys = names
    .map((name) => name.replace("-", ":"))
    .filter((key): key is BrowserKey => isBrowserKey(key));
  const records = await Promise.all(keys.map(readBrowser));
  return records.filter((record): record is BrowserRecord => !!record);
};

/** This machine has no ports left for another browser: what a sign-in's own browser is refused with (sign-in-browsers.ts). */
export class NoBrowserPlace extends Error {}

/** How long a caller waits for a lock another holds before it says so. */
const LOCK_WAIT_MS = 15 * 60_000;

/**
 * The lock file at `path`, open and held: a start takes minutes the first
 * time (the image), so a second caller waits for it rather than racing it.
 * One deleted meanwhile, its browser removed ({@link forgetBrowser}), is
 * opened again; its folder gone, that fails as any open there does.
 */
const lockAt = async (path: string, what: string): Promise<number> => {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const fd = openLockFile(path, true);
    if (!(await lockBy(fd, deadline))) {
      unlock(fd);
      throw new Error(
        `${what} is held by another process of this machine for over ${LOCK_WAIT_MS / 60_000} minutes.`
      );
    }
    if (isStillAt(fd, path)) {
      return fd;
    }
    unlock(fd);
  }
};

/** Runs `work`, then lets the lock held as `fd` go. */
export const holding = async <T>(
  fd: number,
  work: () => Promise<T>
): Promise<T> => {
  try {
    return await work();
  } finally {
    unlock(fd);
  }
};

const lockFile = (key: BrowserKey): string => join(browserDir(key), "lock");

/** `key`'s lock, held, its dir as it stands: a browser that has none has no lock to take. */
const lockOf = (key: BrowserKey): Promise<number> =>
  lockAt(lockFile(key), `The browser ${key}`);

/** `key`'s lock taken now, its dir made when it has none; undefined while another holds it. */
export const tryLockOf = async (
  key: BrowserKey
): Promise<number | undefined> => {
  await makeFolder(browserDir(key), { mode: 0o700 });
  const fd = openLockFile(lockFile(key), true);
  if (tryLock(fd) && isStillAt(fd, lockFile(key))) {
    return fd;
  }
  unlock(fd);
};

/** `key`'s lock, held, its dir made when it has none. */
const lockMade = async (key: BrowserKey): Promise<number> => {
  for (;;) {
    await makeFolder(browserDir(key), { mode: 0o700 });
    const fd = await lockOf(key).catch(unlessGone(undefined));
    if (fd !== undefined) {
      return fd;
    }
  }
};

/** Runs `work` as the one process acting on `key`'s browser, which it may make ({@link recordFor}). */
export const withBrowser = async <T>(
  key: BrowserKey,
  work: () => Promise<T>
): Promise<T> => holding(await lockMade(key), work);

/**
 * Runs `work` on `key`'s record, as the one process acting on its browser;
 * undefined when it has none. What acts on a browser that is there goes
 * through here, so nothing it does late (a link that dropped, a tick) brings
 * a removed one's record back.
 */
export const withRecord = async <T>(
  key: BrowserKey,
  work: (record: BrowserRecord) => Promise<T>
): Promise<T | undefined> => {
  if (!(await readBrowser(key))) {
    return;
  }
  const fd = await lockOf(key).catch(unlessGone(undefined));
  if (fd === undefined) {
    return;
  }
  return holding(fd, async () => {
    const record = await readBrowser(key);
    return record && work(record);
  });
};

/** Whether TCP `port` binds on every address now. */
const tcpFree = Effect.fnUntraced(function* (port: number) {
  return yield* Effect.callback<boolean>((resume) => {
    const server = createServer();
    server.once("error", () => resume(Effect.succeed(false)));
    server.listen(port, "0.0.0.0", () =>
      server.close(() => resume(Effect.succeed(true)))
    );
    return Effect.sync(() => server.close());
  });
});

/** Whether UDP `port` binds on every address now. */
const udpFree = Effect.fnUntraced(function* (port: number) {
  return yield* Effect.callback<boolean>((resume) => {
    const socket = createSocket("udp4");
    socket.once("error", () => {
      socket.close();
      resume(Effect.succeed(false));
    });
    socket.bind(port, "0.0.0.0", () =>
      socket.close(() => resume(Effect.succeed(true)))
    );
  });
});

/**
 * Whether `port` is free for a browser now, as its runtime binds it: TCP and
 * UDP on every address (the media port is published on 0.0.0.0 for both,
 * container-host.ts). A probe on 127.0.0.1 alone misses a socket on another
 * address holding the port, such as a connection's ephemeral port, which
 * still refuses the runtime's 0.0.0.0 bind (r247 on build-box: "rootlessport
 * listen tcp 0.0.0.0:43012: bind: address already in use" for a slot a
 * 127.0.0.1 probe called free).
 */
const portFree = (port: number): Promise<boolean> =>
  runPromise(
    Effect.gen(function* () {
      return (yield* tcpFree(port)) && (yield* udpFree(port));
    })
  );

/**
 * The record of `key`, made when it has none: asleep, holding no ports until
 * it first starts ({@link slotted}).
 */
export const recordFor = async (
  key: BrowserKey,
  name: string,
  host: BrowserHostKind
): Promise<BrowserRecord> => {
  const kept = await readBrowser(key);
  if (kept) {
    return kept;
  }
  const record: BrowserRecord = {
    key,
    name,
    host,
    state: "asleep",
    lastUsedAt: Date.now(),
    takeover: null,
  };
  await writeBrowser(record);
  return record;
};

/**
 * `record` with its ports: the lowest slot of BROWSER_PORTS no other record
 * keeps, none of `held` (the slots another agent's browsers hold on the same
 * runtime, running or stopped: their ports and their media network address,
 * container-host.ts `heldSlots`), and whose ports are free now, taken and
 * written as it first starts. A kept slot another agent's browser holds is
 * given up for a free one, so no two browsers on one runtime share ports or
 * an address.
 */
export const slotted = async (
  record: BrowserRecord,
  held: ReadonlySet<number> = new Set()
): Promise<BrowserRecord & { slot: number }> => {
  const { slot: kept } = record;
  if (kept !== undefined && !held.has(kept)) {
    return { ...record, slot: kept };
  }
  await makeFolder(browsersDir(), { mode: 0o700 });
  return holding(
    await lockAt(join(browsersDir(), "slots.lock"), "The browser ports"),
    async () => {
      const taken = new Set((await allBrowsers()).map((one) => one.slot));
      for (let slot = 0; slot < BROWSER_SLOTS; slot += 1) {
        if (taken.has(slot) || held.has(slot)) {
          continue;
        }
        const ports = Object.values(browserPorts(slot));
        const free = await Promise.all(ports.map(portFree));
        if (free.every(Boolean)) {
          const placed = { ...record, slot };
          await writeBrowser(placed);
          return placed;
        }
      }
      throw new NoBrowserPlace(
        `Every browser port of this machine (${browserPorts(0).http}–${browserPorts(BROWSER_SLOTS - 1).door}) is taken by a browser that has run: stop and remove one first.`
      );
    }
  );
};

/**
 * Whether something else listens on one of `record`'s ports now. The ports
 * sit inside Linux's ephemeral range (32768–60999 by default), so any
 * program's connection, or a listener another program left, can hold one
 * across a restart; a browser that is not running holds none of its own.
 */
export const portsTaken = async (record: BrowserRecord): Promise<boolean> => {
  if (record.slot === undefined) {
    return false;
  }
  // Its door is this agent's own listener (dashboard-door.ts), held while
  // the agent runs whether or not the browser does.
  const { door: _door, ...run } = portsOf(record);
  const free = await Promise.all(Object.values(run).map(portFree));
  return !free.every(Boolean);
};

/**
 * The ports `record`'s host uses: DevTools and the dashboard door on the
 * local host, all four in a container. Only a browser that has started has
 * any.
 */
export const portsOf = (
  record: BrowserRecord
): BrowserPorts & { door: number } => {
  if (record.slot === undefined) {
    throw new Error(`${record.key} has not started yet, so it has no ports.`);
  }
  const all = browserPorts(record.slot);
  return record.host === "container"
    ? all
    : { devtools: all.devtools, door: all.door };
};

/**
 * How long a browser's DevTools has to answer whether it is up. One with
 * nothing listening refuses at once; one that is silent is busy, with many
 * pages open or on a loaded machine, and started again it would lose what
 * its pages hold. Our call.
 */
export const DEVTOOLS_ASK_MS = 15_000;

/** Whether `url` answers 2xx within `ms` (a server that is starting, or one asked whether it is up). */
export const httpAnswers = async (
  url: string,
  ms: number
): Promise<boolean> => {
  const read = await readWithin(ms, (signal) =>
    fetch(url, { signal }).then(
      async (response) => {
        await response.body?.cancel();
        return response.ok;
      },
      () => false
    )
  );
  return read.kind === "answered" && read.value;
};
