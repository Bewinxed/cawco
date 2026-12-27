/**
 * The local host: a browser as a headless Chromium on a machine with no
 * container runtime yet, one process per key with its profile in its own
 * dir under the agent's data dir (state.ts `chromiumDir`), apart from the
 * records the daemon watches. Started in a process group
 * of its own, so it outlives the terminal or agent that started it, and
 * recorded by its identity, so a later process signals only it. Chrome never
 * saves or fills passwords, addresses or cards here: the profile's
 * preferences say so before it first starts.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  openSync,
} from "node:fs";
import { readdir, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  BROWSER_SCREEN,
  type BrowserKey,
  type BrowserRelay,
  isBrowserKey,
} from "@cawco/core/browser";
import { lookUntil } from "@cawco/core/effect/poll";
import { makeFolder } from "@cawco/core/folders";
import { bootId, processStart } from "@cawco/core/process-identity";
import { standalone } from "@cawco/core/runtime";
import { hostEnvironment } from "@cawco/core/session-env";
import {
  identifiedPid,
  isAlive,
  signal,
  signalGroup,
  spawnedPid,
} from "@cawco/core/signal";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { until } from "@cawco/core/until";
import { z } from "zod";
import { browserExecutable, chromiumSandboxed } from "../capabilities";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { resolveBin, toolEnv } from "../tools";
import { doorProxyUrl, doorSpki, openDoor } from "./dashboard-door";
import { browserFile, PASSKEY_EXTENSION_FILES } from "./image";
import { closeChromium } from "./sign-ins";
import {
  type BrowserHost,
  type BrowserRecord,
  browsersDir,
  chromiumDir,
  httpAnswers,
  type Progress,
  portsOf,
  readBrowser,
  type TraceBrowser,
  withBrowser,
} from "./state";

let installingChromium: Promise<void> | undefined;

/** Playwright's installer owns the exact revision and its OS-specific cache. */
const installChromium = async (): Promise<void> => {
  const node = resolveBin("node");
  if (!node) {
    throw new Error(
      "Node is required to install this agent's Playwright Chromium."
    );
  }
  const cli = join(
    dirname(Bun.resolveSync("playwright-core/package.json", import.meta.dir)),
    "cli.js"
  );
  const installer = Bun.spawn([node, cli, "install", "chromium"], {
    env: { ...toolEnv(), PLAYWRIGHT_SKIP_BROWSER_GC: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    installer.exited,
    new Response(installer.stdout).text(),
    new Response(installer.stderr).text(),
  ]);
  if (code !== 0) {
    throw new Error(
      `Playwright Chromium install failed (exit ${code}): ${(stderr || stdout).trim()}`
    );
  }
};

/** The Chromium this machine runs, or why it has none. */
type Chromium =
  { executable: string } | { unavailable: string } | { failure: string };

/**
 * The Chromium the local host runs, the one Chromium the agent starts for
 * any session: a standalone install uses the browser the person installed;
 * a source install its pinned Playwright revision, installed when missing.
 */
const chromiumExecutable = async (): Promise<Chromium> => {
  if (standalone) {
    const executable = browserExecutable();
    return executable
      ? { executable }
      : {
          unavailable:
            "Install a Chromium browser with the command in this machine's capability report.",
        };
  }
  // Standalone runs the person's own Chromium; only a source install installs Playwright's.
  const { chromium } = await import("playwright-core");
  const executable = chromium.executablePath();
  try {
    if (!(await Bun.file(executable).exists())) {
      installingChromium ??= installChromium().finally(() => {
        installingChromium = undefined;
      });
      await installingChromium;
    }
    accessSync(executable, constants.X_OK);
    return { executable };
  } catch (error) {
    return { failure: error instanceof Error ? error.message : String(error) };
  }
};

/** The profile's preferences that keep passwords, addresses and cards out of it (components/password_manager, components/autofill). */
const PRIVATE_PREFERENCES = {
  credentials_enable_service: false,
  profile: { password_manager_leak_detection: false },
  autofill: { profile_enabled: false, credit_card_enabled: false },
};

type Json = Record<string, unknown>;

const isJson = (value: unknown): value is Json =>
  typeof value === "object" && value !== null;

/** `base` with `over`'s keys laid in, object by object. */
const merged = (base: Json, over: Json): Json =>
  Object.fromEntries(
    [...new Set([...Object.keys(base), ...Object.keys(over)])].map((key) => {
      const a = base[key];
      const b = over[key];
      if (isJson(a) && isJson(b)) {
        return [key, merged(a, b)];
      }
      return [key, b === undefined ? a : b];
    })
  );

/** The profile's name in its browser's {@link chromiumDir}. */
const PROFILE_NAME = "profile";

/** The local browser's profile dir. */
const profileDir = (record: BrowserRecord): string =>
  join(chromiumDir(record.key), PROFILE_NAME);

/** Writes the profile's private preferences, into what Chromium kept there before. */
const writePreferences = async (profile: string): Promise<void> => {
  const file = join(profile, "Default", "Preferences");
  await makeFolder(dirname(file), { mode: 0o700 });
  const kept = await readFile(file, "utf8")
    .then((text): Json =>
      z.record(z.string(), z.unknown()).parse(JSON.parse(text))
    )
    .catch(() => ({}));
  await writeStateFile(
    file,
    JSON.stringify(merged(kept, PRIVATE_PREFERENCES)),
    { mode: 0o600 }
  );
};

/** The log's name in its browser's {@link chromiumDir}. */
const LOG_NAME = "chromium.log";

/** Where the local browser's Chromium writes its output. */
const logFile = (record: BrowserRecord): string =>
  join(chromiumDir(record.key), LOG_NAME);

/** What an agent before 2026-10-20 kept of a local Chromium in its browser's records dir. */
const KEPT_IN_RECORDS = [PROFILE_NAME, LOG_NAME];

/** The first line of the output at `log` that says what went wrong, else its last. */
const lastWords = async (log: string): Promise<string> => {
  const lines = (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    lines.find(
      (line) => line.includes(":FATAL:") || line.includes(":ERROR:")
    ) ??
    lines.at(-1) ??
    "it said nothing"
  );
};

/** How long Chromium has to answer once started, and to end once asked. */
const LIVE_MS = 20_000;
const STOP_MS = 10_000;
const POLL_MS = 100;

const answers = (port: number): Promise<boolean> =>
  httpAnswers(`http://127.0.0.1:${port}/json/version`, 1000);

/**
 * The local Chromium's command line, the project's and a trace's alike
 * ({@link LocalHost.traceBrowser}): DevTools on `devtools` (0, a free port
 * it names in its profile's `DevToolsActivePort`), its profile at
 * `profile`, and every request through its dashboard door at `proxy`.
 */
const chromiumArgs = (at: {
  devtools: number;
  profile: string;
  proxy: string;
  spki: string;
}): string[] => [
  "--headless=new",
  `--remote-debugging-port=${at.devtools}`,
  "--remote-debugging-address=127.0.0.1",
  `--user-data-dir=${at.profile}`,
  "--no-first-run",
  "--no-default-browser-check",
  // Its own secrets kept in its profile, never the system's store:
  // Linux's keyring (`--password-store=basic`) and the person's macOS
  // login Keychain, whose access can wait on a prompt no one sees
  // (`--use-mock-keychain`), the pair Playwright and Puppeteer launch
  // Chromium with (playwright-core 1.66.0 `chromiumSwitches`).
  "--password-store=basic",
  "--use-mock-keychain",
  "--disable-sync",
  // Every request through its dashboard door, loopback too: Chromium's
  // implicit bypass rules send it direct unless `<-loopback>` removes
  // them (net/docs/proxy.md), and the door signs the dashboard's in as
  // this browser and refuses the hub's ports elsewhere. Its key is the
  // one certificate the door ends the dashboard's TLS with.
  `--proxy-server=${at.proxy}`,
  "--proxy-bypass-list=<-loopback>",
  `--ignore-certificate-errors-spki-list=${at.spki}`,
  "--disable-background-networking",
  // The container host's screen (core `BROWSER_SCREEN`): Chromium's
  // headless screen is a virtual 800x600 one unless `--screen-info`
  // names it (components/headless/screen_info/README.md), and a window
  // is kept within it. A window's page is smaller by the browser's own
  // UI, as on neko's desktop; the take-over lays the page it shows out
  // at the whole screen (cdp-takeover.ts).
  `--screen-info={${BROWSER_SCREEN.width}x${BROWSER_SCREEN.height}}`,
  `--window-size=${BROWSER_SCREEN.width},${BROWSER_SCREEN.height}`,
  // A desktop with a mouse, as the container host's X server is
  // (browser/xorg.conf): headless Chromium has no input device, so
  // every page reads (pointer: none) and (hover: none). Blink's pointer
  // and hover settings say a mouse instead (ui::PointerType FINE = 4,
  // ui::HoverType HOVER = 2), the switch Playwright launches every
  // headless Chromium with (playwright-core 1.66.0). A page that
  // emulates touch (`Emulation.setTouchEmulationEnabled`) still reads
  // coarse while it does.
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
  // Chromium's own sandbox: the daemon's rule (capabilities.ts), as the
  // canvas screen and stage renderer launch it.
  ...(chromiumSandboxed() ? [] : ["--no-sandbox"]),
  "about:blank",
];

/** Where a local browser's traces run ({@link LocalHost.traceBrowser}): a dir each, named by its id. */
const tracesDir = (key: BrowserKey): string => join(chromiumDir(key), "traces");

/**
 * The traces this process launched and has not closed, by id: any other
 * dir under a {@link tracesDir} is one an earlier agent's end left.
 */
const liveTraces = new Set<string>();

/** A trace's Chromium by its identity, kept in its dir, so a later process signals only it. */
const TraceProcess = z.object({
  bootId: z.string().optional(),
  pid: z.number(),
  procStart: z.string(),
});

/** The file in a trace's dir that names its Chromium. */
const TRACE_PROCESS = "process.json";

/**
 * A trace's Chromium ended, its whole process group, and its dir removed.
 * Killed outright: its profile is thrown away, so nothing of it needs to be
 * written first.
 */
const removeTrace = async (dir: string): Promise<void> => {
  const marker = await readRecord(join(dir, TRACE_PROCESS), TraceProcess).catch(
    () => undefined
  );
  const pid = marker ? await identifiedPid(marker) : undefined;
  if (pid) {
    signalGroup(pid, "SIGKILL");
    await until(() => !isAlive(pid), {
      deadline: Date.now() + STOP_MS,
      every: POLL_MS,
    });
  }
  await rm(dir, { recursive: true, force: true });
};

/**
 * The port a Chromium started with `--remote-debugging-port=0` took, once its
 * DevTools answers there: Chromium names it on the first line of its
 * profile's `DevToolsActivePort` (content/browser/devtools/
 * devtools_http_handler.cc). Throws when Chromium ends or doesn't answer
 * within {@link LIVE_MS}, with the last words of its `log`.
 */
const activePort = async (
  profile: string,
  pid: Parameters<typeof isAlive>[0],
  log: string
): Promise<number> => {
  const looked = await runPromise(
    lookUntil(
      { every: POLL_MS, deadlineMs: LIVE_MS },
      fromPromise(async () => {
        const said = await readFile(
          join(profile, "DevToolsActivePort"),
          "utf8"
        ).catch(() => "");
        const port = Number(said.split("\n")[0]);
        if (port > 0 && (await answers(port))) {
          return { port };
        }
        return isAlive(pid) ? undefined : ("ended" as const);
      })
    )
  );
  if (looked.kind === "deadline") {
    throw new Error(
      `Chromium's DevTools did not answer within ${LIVE_MS / 1000} s: ${await lastWords(log)}`
    );
  }
  if (looked.value === "ended") {
    throw new Error(
      `Chromium ended before its DevTools answered: ${await lastWords(log)}`
    );
  }
  return looked.value.port;
};

/**
 * Chromium started with `args` in a process group of its own, so it
 * outlives the process that started it, its output written to `log`:
 * answered by its identity, so a later process signals only it.
 */
const launchChromium = async (
  executable: string,
  args: string[],
  log: string
): Promise<{
  boot: string | undefined;
  pid: Parameters<typeof isAlive>[0];
  procStart: string;
}> => {
  const out = openSync(log, "w", 0o600);
  const child = spawn(executable, args, {
    detached: true,
    env: hostEnvironment(),
    stdio: ["ignore", out, out],
  });
  closeSync(out);
  child.unref();
  const pid = spawnedPid(child);
  if (!pid) {
    throw new Error(`Chromium did not start (${executable}).`);
  }
  const [procStart, boot] = await Promise.all([processStart(pid), bootId()]);
  if (!procStart) {
    throw new Error(`Chromium ended as it started (${executable}).`);
  }
  return { boot, pid, procStart };
};

export class LocalHost implements BrowserHost {
  readonly kind = "local";
  readonly viewer = "cdp";

  devtoolsUrl(record: BrowserRecord): string {
    return `http://127.0.0.1:${portsOf(record).devtools}`;
  }

  /** Written beside its profile as each Chromium is given it, and gone with it: a folder of the build's own is pruned while a Chromium from an earlier build runs on. */
  async passkeyExtension(record: BrowserRecord): Promise<string> {
    const dir = join(chromiumDir(record.key), "passkey-extension");
    await makeFolder(dir, { mode: 0o700 });
    await Promise.all(
      PASSKEY_EXTENSION_FILES.map(async (name) =>
        writeStateFile(join(dir, basename(name)), await browserFile(name), {
          mode: 0o600,
        })
      )
    );
    return dir;
  }

  async running(record: BrowserRecord): Promise<boolean> {
    const pid = record.local ? await identifiedPid(record.local) : undefined;
    return !!pid && isAlive(pid);
  }

  servesItsPorts(record: BrowserRecord): Promise<boolean> {
    return answers(portsOf(record).devtools);
  }

  async start(
    record: BrowserRecord,
    options: { relay?: BrowserRelay; progress: (row: Progress) => void }
  ): Promise<BrowserRecord> {
    const { devtools, door } = portsOf(record);
    // Its dashboard door, open before its Chromium is (dashboard-door.ts).
    await openDoor(record.key, door);
    const proxy = doorProxyUrl(door);
    const spki = await doorSpki();
    if (await this.running(record)) {
      // One started without its door is started again: it could reach the hub.
      if (
        record.local?.proxy === proxy &&
        record.local.spki === spki &&
        (await answers(devtools))
      ) {
        return { ...record, host: "local", state: "live" };
      }
      // Running, but not on its DevTools port (one an earlier range gave
      // it) or without the proxy: ended, so the one started here has its profile to itself.
      await this.stop(record);
    }
    options.progress({ state: "starting" });
    const chromium = await chromiumExecutable();
    if (!("executable" in chromium)) {
      throw new Error(
        "unavailable" in chromium ? chromium.unavailable : chromium.failure
      );
    }
    const profile = profileDir(record);
    await makeFolder(profile, { mode: 0o700 });
    await writePreferences(profile);
    // A Chromium that ended unasked leaves its lock behind.
    await Promise.all(
      ["SingletonLock", "SingletonCookie", "SingletonSocket"].map((name) =>
        rm(join(profile, name), { force: true })
      )
    );
    // Its own output, kept beside its profile: the one word on why it ended.
    const { pid, procStart, boot } = await launchChromium(
      chromium.executable,
      chromiumArgs({ devtools, profile, proxy, spki }),
      logFile(record)
    );
    const next: BrowserRecord = {
      ...record,
      host: "local",
      local: {
        pid,
        procStart,
        proxy,
        spki,
        ...(boot ? { bootId: boot } : {}),
      },
    };
    // Its DevTools answering, or Chromium gone first.
    const looked = await runPromise(
      lookUntil(
        { every: POLL_MS, deadlineMs: LIVE_MS },
        fromPromise(async () => {
          if (await answers(devtools)) {
            return "answers" as const;
          }
          return isAlive(pid) ? undefined : ("ended" as const);
        })
      )
    );
    if (looked.kind === "deadline") {
      await this.stop(next);
      throw new Error(
        `Chromium's DevTools did not answer on 127.0.0.1:${devtools} within ${LIVE_MS / 1000} s.`
      );
    }
    if (looked.value === "ended") {
      throw new Error(
        `Chromium ended before its DevTools answered: ${await lastWords(logFile(record))}`
      );
    }
    return { ...next, state: "live" };
  }

  /**
   * Its Chromium asked to close itself, its sign-ins on its disk (sign-ins.ts
   * `closeChromium`), or told to end where its DevTools is silent; its whole
   * group is killed when it doesn't.
   */
  async stop(record: BrowserRecord): Promise<void> {
    const pid = record.local ? await identifiedPid(record.local) : undefined;
    if (!pid) {
      return;
    }
    if (!(await closeChromium(this.devtoolsUrl(record), pid))) {
      signal(pid, "SIGTERM");
    }
    await until(() => !isAlive(pid), {
      deadline: Date.now() + STOP_MS,
      every: POLL_MS,
    });
    if (isAlive(pid)) {
      signalGroup(pid, "SIGKILL");
    }
  }

  async remove(record: BrowserRecord): Promise<void> {
    await this.stop(record);
    await rm(chromiumDir(record.key), { recursive: true, force: true });
  }

  /**
   * A second local Chromium for one trace of `record`'s, launched with the
   * same command line and dashboard door on a profile of its own under
   * {@link tracesDir} and a DevTools port Chromium picks. Its close kills it
   * and removes its dir; a dir an earlier agent's end left goes as the next
   * trace launches.
   */
  async traceBrowser(record: BrowserRecord): Promise<TraceBrowser> {
    const chromium = await chromiumExecutable();
    if (!("executable" in chromium)) {
      throw new Error(
        "unavailable" in chromium ? chromium.unavailable : chromium.failure
      );
    }
    const traces = tracesDir(record.key);
    const left = await readdir(traces).catch((): string[] => []);
    await Promise.all(
      left
        .filter((name) => !liveTraces.has(name))
        .map((name) => removeTrace(join(traces, name)))
    );
    const { door } = portsOf(record);
    const proxy = doorProxyUrl(door);
    const spki = await doorSpki();
    const id = randomBytes(8).toString("hex");
    const dir = join(traces, id);
    const profile = join(dir, PROFILE_NAME);
    const log = join(dir, LOG_NAME);
    liveTraces.add(id);
    const close = async (): Promise<void> => {
      await removeTrace(dir);
      liveTraces.delete(id);
    };
    try {
      await makeFolder(profile, { mode: 0o700 });
      await writePreferences(profile);
      const { pid, procStart, boot } = await launchChromium(
        chromium.executable,
        chromiumArgs({ devtools: 0, profile, proxy, spki }),
        log
      );
      await writeStateFile(
        join(dir, TRACE_PROCESS),
        `${JSON.stringify({ pid, procStart, ...(boot ? { bootId: boot } : {}) })}\n`,
        { mode: 0o600 }
      );
      const port = await activePort(profile, pid, log);
      return { devtools: `http://127.0.0.1:${port}`, close };
    } catch (error) {
      await close();
      throw error;
    }
  }

  /**
   * Moves each local browser's profile and log from its records dir, where
   * an agent before 2026-10-20 kept them, into its {@link chromiumDir}, once,
   * as the agent starts (browsers.ts `watchBrowsers`), so the person's
   * sign-ins come with it. One is moved only where its new place has none:
   * a rename, both being under the agent's data dir, so nothing is left at
   * the old place to read again. A Chromium still running from the old
   * profile (it outlives the agent that started it) is stopped first: it
   * opens its files by its `--user-data-dir`, and would grow a second
   * profile there. Its next start runs from the moved one.
   */
  async moveKeptFiles(): Promise<void> {
    const names = await readdir(browsersDir()).catch((): string[] => []);
    for (const name of names) {
      const key = name.replace("-", ":");
      if (!isBrowserKey(key)) {
        continue;
      }
      const from = join(browsersDir(), name);
      const to = chromiumDir(key);
      const moving = KEPT_IN_RECORDS.filter(
        (file) => existsSync(join(from, file)) && !existsSync(join(to, file))
      );
      if (moving.length === 0) {
        continue;
      }
      await withBrowser(key, async () => {
        const record = await readBrowser(key);
        if (record) {
          await this.stop(record);
        }
        await makeFolder(to, { mode: 0o700 });
        for (const file of moving) {
          await rename(join(from, file), join(to, file));
        }
      });
      console.info(`[browser] ${key}: ${moving.join(" and ")} moved to ${to}`);
    }
  }
}
