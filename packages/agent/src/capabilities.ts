import { existsSync, readdirSync } from "node:fs";
import { cpus, homedir, networkInterfaces, platform, totalmem } from "node:os";
import { join } from "node:path";
import { nestedBwrapLabel } from "@cawco/core/boundary-nesting";
import { type Bounded, readWithin } from "@cawco/core/bounded";
import type {
  MachineCapabilities,
  MachineCapability,
} from "@cawco/core/capabilities";
import { descriptorOf } from "@cawco/core/harness/kinds";
import { isPublicAddress } from "@cawco/core/public-address";
import { hostEnvironment } from "@cawco/core/session-env";
import { spawnRead, untether } from "@cawco/core/tether";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { packageInstall } from "@cawco/core/workspace-needs";
import { hostWorkspaceNeeds } from "./boundary/host-needs";
import { nestedSeatbelt, walls } from "./boundary/outer";
import { mediaForwarding } from "./browser/media-forwarding";
import { detectPasskeyRelay } from "./browser/passkey-detect";
import { routerAddress } from "./browser/relay-reach";
import {
  findRuntime,
  type Runtime,
  runtimeInstallCommand,
  runtimeMissing,
} from "./browser/runtime";
import { nativeEnv } from "./codex-native";
import type { HarnessCliRead } from "./harness-cli";
import { officeToolsItem } from "./office/tools";
import { probeStarted } from "./probe-count";
import { installAdvice, resolveBin } from "./tools";

let sandboxable: boolean | undefined;

/**
 * Whether a Chromium this process launches runs its own sandbox: always,
 * but where this process already runs inside a workspace's boundary (a
 * scratch fleet's daemon started from a workspace), which holds the browser
 * already and refuses Chromium's own sandbox what it needs, so a sandboxed
 * launch there dies at once ("Chromium sandboxing failed!"): beneath bwrap
 * under the host's `bwrap-userns-restrict` its namespaces get no
 * capabilities, and macOS's Seatbelt does not nest (core
 * boundary-nesting.ts). So does a boundary on a host without that profile,
 * which leaves no user namespace to make (boundary/outer.ts). Read once per
 * process.
 */
export const chromiumSandboxed = (): boolean => {
  sandboxable ??=
    platform() === "darwin"
      ? nestedSeatbelt() === undefined
      : nestedBwrapLabel() === undefined && walls() !== "outer";
  return sandboxable;
};

export function browserExecutable(): string | undefined {
  const candidates =
    platform() === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : [
          "google-chrome",
          "google-chrome-stable",
          "chromium",
          "chromium-browser",
        ];
  return (
    candidates
      .map((name) => {
        if (name.startsWith("/")) {
          return existsSync(name) ? name : undefined;
        }
        return resolveBin(name);
      })
      .find(Boolean) ?? playwrightBrowser()
  );
}

/** The file Playwright's installer writes into a browser's folder once all of it is there (playwright-core registry `INSTALLATION_COMPLETE`). */
export const PLAYWRIGHT_WHOLE = "INSTALLATION_COMPLETE";

function playwrightBrowser(): string | undefined {
  const root =
    platform() === "darwin"
      ? join(homedir(), "Library/Caches/ms-playwright")
      : join(homedir(), ".cache/ms-playwright");
  if (!existsSync(root)) {
    return undefined;
  }
  for (const name of readdirSync(root)
    .filter(
      (entry) =>
        entry.startsWith("chromium-") &&
        // One cut short, by a full disk or an agent's end, holds its program and not all of it.
        existsSync(join(root, entry, PLAYWRIGHT_WHOLE))
    )
    .sort()
    .reverse()) {
    for (const suffix of [
      "chrome-linux64/chrome",
      "chrome-linux/chrome",
      "chrome-linux-arm64/chrome",
      "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
      // Playwright 1.5x+ ships Chrome for Testing on macOS (playwright-core registry "mac-arm64"/"mac-x64").
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    ]) {
      const path = join(root, name, suffix);
      if (existsSync(path)) {
        return path;
      }
    }
  }
  return undefined;
}

/** Every global unicast address of the machine's interfaces (a stream relay listens on one, Projects spec §5.11). */
const publicAddresses = (): string[] => [
  ...new Set(
    Object.values(networkInterfaces()).flatMap((addresses) =>
      (addresses ?? [])
        .filter((one) => isPublicAddress(one.address))
        .map((one) => one.address)
    )
  ),
];

/**
 * How the internet reaches the machine (a stream relay listens there,
 * Projects spec §5.11): its interfaces' public addresses, else the public
 * address its router maps it to, as a STUN binding answers it
 * (browser/relay-reach.ts), so a machine at home can run the relay behind
 * its router.
 */
const publicAddressItem = async (): Promise<MachineCapability> => {
  const addresses = publicAddresses();
  const nat = addresses.length > 0 ? undefined : await routerAddress();
  if (addresses.length > 0 || nat) {
    return {
      id: "public-address",
      available: true,
      addresses,
      ...(nat ? { nat } : {}),
      installCommand: "",
    };
  }
  return {
    id: "public-address",
    available: false,
    addresses,
    installCommand: "",
    reason:
      "No interface of this machine holds a public address, and no STUN server answered with its router's",
  };
};

function linuxInstall(pkg: string): string {
  return (
    packageInstall([pkg]) ??
    `Install ${pkg} with this Linux distribution's package manager`
  );
}

const VERSIONED: readonly string[] = ["git", "node"];
const VERSION = /\d+\.\d+\.\d+(?:[-+][\w.-]+)?/u;

/**
 * Asks an installed tool for its version, so the report says which one it is.
 * Never synchronously: `opencode --version` takes about a second, and a
 * synchronous spawn holds the agent's whole loop for it, long enough for every
 * keeper dial and HTTP timeout pending meanwhile to fire before its answer is
 * read (and under Bun, spawnSync's private loop misplaces the agent's own
 * polls: oven-sh/bun#34069). Answered with what it said (undefined when its
 * command failed), or unanswered when it said nothing within
 * {@link TOOL_VERSION_MS}: its version is then not known, never "none".
 */
export function toolVersion(
  path: string,
  /** Set over the host's environment for it (a launcher's, codex-native.ts `nativeEnv`). */
  over: Readonly<Record<string, string | undefined>> = {}
): Promise<Bounded<string | undefined>> {
  return readWithin(TOOL_VERSION_MS, async (signal) => {
    // Tethered (core tether.ts `spawnRead`): ended at the wait's end, and
    // with the agent however it ends, never left running past it.
    const child = spawnRead([path, "--version"], {
      // Never the embedded pi's package dir: `pi --version` would read CawCo's pi as its own.
      env: nativeEnv(hostEnvironment(), over),
      stderr: "pipe",
      signal,
    });
    const [stdout, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      child.exited,
      new Response(child.stderr).text(),
    ]).finally(() => untether(child.stdin));
    const text = stdout.trim();
    return exitCode === 0 ? (VERSION.exec(text)?.[0] ?? text) : undefined;
  });
}

/** How long a tool's `--version` may take to answer. */
const TOOL_VERSION_MS = 5000;

/**
 * Reads `item`'s version into it, by `read` (a harness's own, as its version
 * gate reads it, so the two never disagree), or its `--version` for a tool
 * {@link VERSIONED} names.
 */
async function readVersion(
  item: MachineCapability,
  read?: (path: string) => Promise<Bounded<string | undefined>>
): Promise<void> {
  if (!(item.available && item.path && (read || VERSIONED.includes(item.id)))) {
    return;
  }
  const answer = await (read ?? toolVersion)(item.path);
  switch (answer.kind) {
    case "answered":
      if (answer.value) {
        item.version = answer.value;
      } else {
        item.reason = "Installed tool did not answer its version command";
      }
      break;
    case "unanswered":
      console.info(
        `[capabilities] ${item.path} --version did not answer within ${answer.after / 1000} s; its version is not known`
      );
      item.reason = `Installed tool did not answer its version command within ${secondsOf(answer.after)} s; its version is not known`;
      break;
    default:
      unhandled("read", answer);
  }
}

/**
 * A found runtime's report: its socket and version, and what it forwards to
 * the browser's media port (measured, once a start has measured it short);
 * short of UDP and TCP, `reason` tells the person how to get them.
 */
async function foundRuntimeFacts(
  runtime: Runtime
): Promise<Pick<MachineCapability, "media" | "path" | "reason" | "version">> {
  const forwarding = await mediaForwarding(runtime.endpoint);
  return {
    path: runtime.endpoint,
    version: `${runtime.kind} ${runtime.version}`,
    media: forwarding.media,
    ...(forwarding.advice ? { reason: forwarding.advice } : {}),
  };
}

/**
 * Presence is read fresh on registration and every explicit probe. Each
 * harness's CLI is read by its adapter's `cli`, in `adapters`' order
 * (machine-capabilities.ts hands the registry's).
 */
export async function probeCapabilities(
  adapters: readonly HarnessCliRead[]
): Promise<MachineCapabilities> {
  probeStarted();
  const mac = platform() === "darwin";
  const git = resolveBin("git");
  const node = resolveBin("node");
  const browser = browserExecutable();
  const passkeyRelay = await detectPasskeyRelay();
  let service: string | undefined;
  if (mac) {
    service = resolveBin("launchctl");
  } else if (existsSync("/run/systemd/system")) {
    service = resolveBin("systemctl");
  }
  const nodeInstall =
    'curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash && . "$HOME/.nvm/nvm.sh" && nvm install 24';
  const runtime = await findRuntime();
  const runtimeFacts =
    "missing" in runtime
      ? { reason: runtimeMissing() }
      : await foundRuntimeFacts(runtime);
  const [reach, office, workspace] = await Promise.all([
    publicAddressItem(),
    officeToolsItem(),
    hostWorkspaceNeeds(),
  ]);
  // Each harness CLI, in its adapters' order among the items, with what the
  // install action runs here for it (tools.ts `installAdvice`): the way its
  // copy got here, or the first way this machine can run, or why there is
  // none.
  const harnessItems = await Promise.all(
    adapters.map(async (adapter) => {
      const id = descriptorOf(adapter.kind).tool;
      const [path, advice] = await Promise.all([
        adapter.cli.find(),
        installAdvice(id),
      ]);
      const item: MachineCapability = {
        id,
        available: !!path,
        path,
        ...("command" in advice
          ? { installCommand: advice.command }
          : { installCommand: "", reason: advice.refusal }),
        ...(path || adapter.cli.missing === undefined
          ? {}
          : { reason: adapter.cli.missing }),
      };
      return { item, read: adapter.cli.version };
    })
  );
  const items: MachineCapability[] = [
    {
      id: "git",
      available: !!git,
      path: git,
      installCommand: mac ? "xcode-select --install" : linuxInstall("git"),
    },
    ...harnessItems.map(({ item }) => item),
    {
      id: "node",
      available: !!node,
      path: node,
      installCommand: mac ? "brew install node@24" : nodeInstall,
    },
    {
      id: "browser",
      available: !!browser,
      path: browser,
      installCommand: mac
        ? "brew install --cask google-chrome"
        : linuxInstall("chromium"),
      // browser/chromium-install.ts
      ...(browser
        ? {}
        : { reason: "Downloaded when an agent first opens its browser" }),
    },
    // CawCo's Python environment of Paper's packages, which agents edit
    // Office files with, as its last setup left it (office/tools.ts).
    office,
    {
      // The browser's container runtime (browser/runtime.ts); without one the
      // browser runs as a local Chromium (`browser` above).
      id: "container-runtime",
      available: !("missing" in runtime),
      installCommand: runtimeInstallCommand(),
      ...runtimeFacts,
    },
    reach,
    {
      id: "passkey-relay",
      available: passkeyRelay.hasBle || passkeyRelay.hasVhci,
      installCommand: "",
      reason: (() => {
        const parts: string[] = [];
        if (!passkeyRelay.hasBle) {
          parts.push("No Bluetooth adapter found");
        }
        if (!passkeyRelay.hasVhci) {
          parts.push("No vhci device; load it with `sudo modprobe hci_vhci`");
        }
        return parts.length > 0 ? parts.join(". ") : undefined;
      })(),
    },
    {
      id: "service-manager",
      available: !!service,
      path: service,
      installCommand: mac
        ? "launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/dev.cawco.agent.plist"
        : `${linuxInstall("systemd")} && sudo loginctl enable-linger "$(id -un)"`,
      ...(service
        ? {}
        : {
            reason: mac
              ? "launchd is unavailable"
              : "systemd must be running as the service manager; installing its package alone does not change PID 1",
          }),
    },
    // What a delegate's workspace needs here, read as a delegate is refused by it.
    workspace,
  ];
  const harnessReads = new Map(
    harnessItems.map(({ item, read }) => [item, read])
  );
  await Promise.all(
    items.map((item) => readVersion(item, harnessReads.get(item)))
  );
  return {
    at: Date.now(),
    // The machine's cores, never the ones this process may run on.
    cores: cpus().length,
    memoryGib: Math.round(totalmem() / 1024 ** 3),
    platform: platform(),
    items,
  };
}
