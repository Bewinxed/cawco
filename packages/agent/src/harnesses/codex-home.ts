/**
 * The Codex homes CawCo keeps: one per account (`CODEX_HOME`, core
 * `codexAccountHome`), each signed in by Codex itself, and the one thread
 * store every home on the machine shares (core `codexStoreDir`). What goes
 * in each home is CawCo's own config, and what the person's own Codex rules
 * forbid or ask about ({@link keepOwnRules}): nothing else of their
 * `~/.codex` is read, and nothing there is written.
 *
 * Codex's own sign-in (the owner's pick, 2026-11-17): a ChatGPT account
 * signs in with Codex's device code (`account/login/start
 * {type:"chatgptDeviceCode"}`), an API-key account by the key handed to
 * Codex (`{type:"apiKey"}`), each into its own home, where Codex keeps it in
 * its `auth.json`. CawCo never reads that file: it asks Codex who is signed
 * in (`account/read`).
 *
 * The probes this rests on are the Codex audit's (project assets
 * `f1ed8995/codex-harness-parity.md`): C-acct (one sign-in per home), C-k2
 * and C-k3 (a clone is marked untrusted before its first thread, or Codex
 * trusts it and runs its `.codex/config.toml` on the host), C-a2 to C-a4 (a
 * workspace's tools run in an execution environment `environments.toml`
 * names, read once as the app-server starts). The shared store: `sqlite_home`
 * and a `sessions` link, a thread begun in one home resumed and continued in
 * another (2026-11-17, Codex 0.169.0 against a scripted model).
 */
import { existsSync, readdirSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  ProviderSigninChallenge,
  ProviderSigninResult,
} from "@cawco/core/accounts";
import { boundedRead } from "@cawco/core/effect/bounded";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { accountsRoot } from "@cawco/core/paths/claude";
import {
  codexAccountHome,
  codexFleetRoot,
  codexStoreDir,
} from "@cawco/core/paths/harnesses";
import { sessionEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { writeStateFile } from "@cawco/core/state-file";
import type { ToolSpec } from "@cawco/core/tools";
import { CODEX_VERSION, toolSpec } from "@cawco/core/tools";
import { codexWords } from "@cawco/core/words/codex";
import { Deferred, Effect, Exit, Schedule } from "effect";
import { EXEC_SERVER } from "../boundary/processes";
import { type NativeBinary, nativeEnv } from "../codex-native";
import { runFork, runPromise } from "../daemon-runtime";
import { isSignInRefused, markSignInRefused } from "../refused-signins";
import {
  resolveBin,
  runnable,
  type ToolGate,
  toolGate,
  toolPath,
} from "../tools";
import type * as V2 from "./codex-protocol/v2.gen";
import { type CodexPeer, withAppServer } from "./codex-rpc";
import { OWN_RULES } from "./codex-rules";
import { pointLink } from "./fleet-common";

const CODEX_TOOL = toolSpec("codex");
if (!CODEX_TOOL) {
  throw new Error("The tool catalog names no codex");
}
/** Codex's catalog entry: its version gate (tools.ts `toolGate`) reads it. */
export const CODEX_SPEC: ToolSpec = CODEX_TOOL;

/** The `codex` on the machine's PATH. */
const codexOnPath = (): string | undefined => resolveBin("codex");

/** The native Codex binary a start runs, and the environment its launcher would have given it. */
export type CodexStart = Extract<NativeBinary, { kind: "native" }>;

/**
 * The Codex a session starts on: the native binary the machine's `codex`
 * fronts, as `@openai/codex`'s launcher finds it (tools.ts `runnable`,
 * codex-native.ts `codexNative`), so no `node` is needed; refused unless it
 * is the one release CawCo runs (core `CODEX_VERSION`), in the gate's own
 * words, or `refused`'s. The launcher itself is never run.
 */
export const codexToStart = async (
  refused: (gate: ToolGate) => string | undefined = ({ words }) => words
): Promise<CodexStart> => {
  const gate = await toolGate(CODEX_SPEC);
  if (gate.refused) {
    throw new Error(refused(gate));
  }
  const run = gate.path ? runnable(CODEX_SPEC, gate.path) : undefined;
  if (run?.kind !== "native") {
    throw new Error("Codex isn't installed on this machine.");
  }
  return run;
};

/** The Codex that reads what Codex stored: the one a start runs, its refusal saying what the reading lacks, as nothing was to be started. */
export const codexToRead = (): Promise<CodexStart> =>
  codexToStart(({ version }) =>
    codexWords.readingTakes(CODEX_VERSION, version ?? null)
  );

/** Why a Codex session needs an account, in the words its start is refused with. */
export const CODEX_NEEDS_ACCOUNT =
  "Codex runs on an account of yours: sign a ChatGPT account or an OpenAI API key in for Codex on this machine, and start it on that account. Nothing was started.";

/**
 * Codex's environment variables that would sign it in or point it at
 * another home behind CawCo's back: each home's own sign-in is the only one
 * a session runs on.
 */
const CODEX_OWN_ENV = [
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "OPENAI_BASE_URL",
  "CODEX_HOME",
] as const;

/**
 * The environment `codex` runs with for account `accountId`: the host's as a
 * session is started with it, its own sign-in variables gone, with what its launcher would have set
 * (`codex.env`) and its home named.
 */
export const codexEnv = (
  codex: CodexStart,
  accountId: string,
  extra: Readonly<Record<string, string>> = {}
): Record<string, string> => {
  const env = sessionEnvironment(process.env);
  for (const name of CODEX_OWN_ENV) {
    delete env[name];
  }
  return nativeEnv(
    { ...env, PATH: toolPath(), ...extra },
    { ...codex.env, CODEX_HOME: codexAccountHome(accountId) }
  );
};

/** One execution environment a home's `environments.toml` names: a workspace's boundary running `codex exec-server`. */
export interface CodexEnvironment {
  readonly args: readonly string[];
  readonly id: string;
  readonly program: string;
}

/**
 * How many execution environments a workspace's sessions have: the one each
 * starts in and its spares (codex-place.ts), one used up each time the
 * boundary they run in ends. One nobody uses is a few lines of a file; a
 * session that has used them all is started again, on all of them.
 */
const ENVIRONMENTS = 16;

/** Codex's own name for the environment outside any boundary, the app-server's: a session's with no workspace. */
export const HOST_ENVIRONMENT = "local";

/** The ids of workspace `workspace`'s execution environments, in the order a session uses them. */
export const environmentIds = (workspace: string): string[] =>
  Array.from({ length: ENVIRONMENTS }, (_, at) =>
    at === 0 ? `cawco-${workspace}` : `cawco-${workspace}-${at + 1}`
  );

/**
 * How long Codex waits for an environment's first answer, in seconds. Its
 * own 10 give up on one whose executor waits for a boundary being replaced,
 * for good. The executor gives up by itself on a boundary that doesn't come
 * (boundary/exec.ts `restartWait`), so this only has to outlast a start.
 */
const ENVIRONMENT_START_SEC = 600;

/**
 * Workspace `workspace`'s execution environments, all alike: its executor
 * (`exec --claude`, which hands its stdin to the command, as a Claude
 * session's stdio MCP servers get theirs: boundary/exec.ts `execScript`)
 * running `codex exec-server --listen stdio` inside the boundary. Every shell
 * command, file edit and picture read of a thread in it runs there, and a
 * subagent's too (C-a2, C-j, C-v). Codex starts one as a turn first uses it,
 * and never twice.
 */
export const workspaceEnvironments = (
  workspace: string,
  exec: string,
  codex: string
): CodexEnvironment[] =>
  environmentIds(workspace).map((id) => ({
    id,
    program: exec,
    args: ["--claude", `${shellQuote(codex)} ${EXEC_SERVER}`],
  }));

/** Per home, the writes in flight, so two starts never interleave one file's read and write. */
const writing = makeKeyedLock<string>();
const serial = <T>(home: string, work: () => Promise<T>): Promise<T> =>
  writing.run(home, work);

type Toml = Record<string, unknown>;

const isTable = (value: unknown): value is Toml =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readToml = async (path: string): Promise<Toml> => {
  try {
    const parsed: unknown = Bun.TOML.parse(await readFile(path, "utf8"));
    return isTable(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/** `link` pointing at `target`, made or put right. */
const linkTo = async (link: string, target: string): Promise<void> => {
  await makeFolder(target);
  await pointLink(link, target);
};

/** Codex home `home` lists the fleet's skills: its `skills` is CawCo's own dir of them. */
const linkSkills = (home: string): Promise<void> =>
  linkTo(join(home, "skills"), join(codexFleetRoot(), "skills"));

/** {@link linkSkills} for a home no launch prepares (codex-history.ts `inStore`), one at a time. */
export const linkFleetSkills = (home: string): Promise<void> =>
  serial(home, () => linkSkills(home));

/**
 * A rules file of the person's (`text`) as a CawCo session runs under it:
 * each command and address it forbids or asks about, and none it allows, as
 * what they let their own `codex` run unasked is no word on a CawCo mode.
 * Codex reads the file itself, as the body of a Starlark function whose rule
 * calls pass through one that leaves an `allow` out: the decision is each
 * rule's by name, or `prefix_rule`'s second argument and `network_rule`'s
 * third (codex 0.180.0).
 */
const heldRules = (
  text: string
): string => `def _yours(prefix_rule, network_rule):
    pass
${text.replaceAll(/^(?=.*\S)/gmu, "    ")}

def _held(rule, decides):
    def held(*args, **named):
        said = args[decides] if len(args) > decides else "allow"
        if named.get("decision", said) != "allow":
            rule(*args, **named)
    return held

_yours(_held(prefix_rule, 1), _held(network_rule, 2))
`;

/**
 * The person's own Codex rules (`rules/*.rules` in their Codex home), kept in
 * force in `home`, which Codex reads in place of theirs: a command they
 * forbade is refused in every mode, and one they ask about reaches them, in
 * Bypass too (codex-session.ts `HELD_BACK_ONLY`). CawCo's hook reads the same
 * files, for the commands a line runs that Codex doesn't find in it
 * (codex-rules.ts). Written again at each launch, one file for each of
 * theirs, and gone with theirs.
 */
const keepOwnRules = async (home: string): Promise<void> => {
  const own = join(
    process.env.CODEX_HOME ?? join(homedir(), ".codex"),
    "rules"
  );
  const rules = join(home, "rules");
  const theirs = existsSync(own)
    ? readdirSync(own).filter((name) => name.endsWith(".rules"))
    : [];
  const kept = new Set(theirs.map((name) => `${OWN_RULES}${name}`));
  const stale = existsSync(rules)
    ? readdirSync(rules).filter(
        (name) => name.startsWith(OWN_RULES) && !kept.has(name)
      )
    : [];
  await Promise.all([
    ...stale.map((name) => rm(join(rules, name), { force: true })),
    ...theirs.map(async (name) =>
      writeStateFile(
        join(rules, `${OWN_RULES}${name}`),
        heldRules(await readFile(join(own, name), "utf8")),
        { mode: 0o600 }
      )
    ),
  ]);
};

/**
 * CawCo's settings in a home's `config.toml`, over what Codex itself wrote
 * there (its trust of each folder, its hooks' trust): analytics and the
 * update check off, the sign-in kept in the home's file, the shared store's
 * SQLite dir, and each clone in `untrust` marked untrusted (C-k3).
 *
 * Plugins are off (`[features] plugins`, on by default): each app-server
 * otherwise syncs OpenAI's plugin marketplace as it starts (Codex 0.180.0
 * core-plugins `maybe_start_curated_repo_sync_for_config`, gated on
 * `plugins_enabled`), a `git ls-remote https://github.com/openai/plugins.git`
 * from the host, outside any boundary, once per session. CawCo hands Codex
 * its skills and tools itself and installs no Codex plugin.
 *
 * Commands run in a plain shell (`allow_login_shell = false`), not
 * `bash -lc`: inside a boundary the login profile adds no PATH entry (the
 * app-server's environment, on `toolPath`, carries it, and the boundary hides
 * `~/.profile`), and on desktop Ubuntu its `im-config` script's
 * `systemd-cat`, cut off from journald, put three "Failed to create stream
 * fd" lines before every command's output.
 */
const CAWCO_CONFIG: Toml = {
  allow_login_shell: false,
  check_for_update_on_startup: false,
  cli_auth_credentials_store: "file",
  analytics: { enabled: false },
};

/** Codex's feature flags CawCo sets in every home it starts Codex in, over the home's own `[features]`. */
export const CAWCO_FEATURES: Toml = { plugins: false };

/** What a launch writes into its home first. */
export interface HomeLaunch {
  /** The execution environments the launch's thread may name, kept beside those of the home's other live workspaces. */
  readonly environments?: readonly CodexEnvironment[];
  /** Folders whose project config Codex must never load: marked untrusted before the thread starts. */
  readonly untrust?: readonly string[];
}

/**
 * Account `accountId`'s Codex home, ready for an app-server to start in:
 * made, linked to the shared thread store and the fleet's skills, the
 * person's own rules kept in it, its `config.toml` and `environments.toml`
 * written. Returns the home.
 */
export const prepareHome = (
  accountId: string,
  launch: HomeLaunch = {}
): Promise<string> => {
  const home = codexAccountHome(accountId);
  return serial(home, async () => {
    await makeFolder(home);
    const store = codexStoreDir();
    await makeFolder(join(store, "db"));
    await linkTo(join(home, "sessions"), join(store, "sessions"));
    await linkSkills(home);
    await keepOwnRules(home);
    const configPath = join(home, "config.toml");
    const held = await readToml(configPath);
    const config = { ...held, ...CAWCO_CONFIG };
    config.features = {
      ...(isTable(held.features) ? held.features : {}),
      ...CAWCO_FEATURES,
    };
    config.sqlite_home = join(store, "db");
    const projects = isTable(config.projects) ? { ...config.projects } : {};
    for (const folder of launch.untrust ?? []) {
      projects[folder] = { trust_level: "untrusted" };
    }
    if (Object.keys(projects).length > 0) {
      config.projects = projects;
    }
    await writeStateFile(configPath, Bun.TOML.stringify(config), {
      mode: 0o600,
    });
    await writeEnvironments(home, launch.environments ?? []);
    return home;
  });
};

/**
 * The home's `environments.toml`: its {@link HOST_ENVIRONMENT}, and the
 * environments of each workspace a session of it runs in. Codex reads the
 * file once, as an app-server starts (C-a4), so every launch's file names the
 * environments of the home's other live workspaces too: one whose program
 * (its executor) is gone with its workspace is dropped.
 *
 * None is a default. With one named, Codex gives a thread that names no
 * environment every one in the file, not that one alone (codex-rs
 * exec-server/src/environment.rs `default_environment_ids`, 0.180.0): a
 * resumed or forked thread, which can name none as it opens, started a server
 * in every live workspace of its account and waited for each. So each session
 * names its own as it starts and on every turn (codex-session.ts
 * `#environments`).
 *
 * Each program is written with a space after it, which Codex takes off
 * (environment_toml.rs `parse_environment_toml`). 0.1.23 and earlier keep an
 * entry whose program exists, and up to 0.1.21 they name a default too: put
 * back as an update is undone, those had each session outside a workspace
 * start every environment here, the spares too. By the space no such file
 * exists, so they drop these and write their own.
 */
const writeEnvironments = async (
  home: string,
  wanted: readonly CodexEnvironment[]
): Promise<void> => {
  const path = join(home, "environments.toml");
  const held = await readToml(path);
  const kept = new Map<string, CodexEnvironment>();
  for (const entry of Array.isArray(held.environments)
    ? held.environments
    : []) {
    if (
      isTable(entry) &&
      typeof entry.id === "string" &&
      typeof entry.program === "string" &&
      Array.isArray(entry.args) &&
      existsSync(entry.program.trim())
    ) {
      kept.set(entry.id, {
        id: entry.id,
        program: entry.program.trim(),
        args: entry.args.map(String),
      });
    }
  }
  for (const environment of wanted) {
    kept.set(environment.id, environment);
  }
  await writeStateFile(
    path,
    Bun.TOML.stringify({
      default: "none",
      include_local: true,
      environments: [...kept.values()].map((one) => ({
        id: one.id,
        program: `${one.program} `,
        args: [...one.args],
        initialize_timeout_sec: ENVIRONMENT_START_SEC,
      })),
    }),
    { mode: 0o600 }
  );
};

/** `work` against a one-off app-server in account `accountId`'s home. */
const inHome = async <T>(
  accountId: string,
  work: (peer: CodexPeer) => Promise<T>,
  options: { cwd?: string; timeoutMs?: number } = {}
): Promise<T> => {
  const codex = await codexToStart();
  await prepareHome(accountId);
  return await withAppServer(
    codex.bin,
    codexEnv(codex, accountId),
    work,
    options
  );
};

/** Who account `accountId`'s Codex home is signed in as, in Codex's own words; null when signed out. */
const codexSignedIn = (
  accountId: string
): Promise<V2.GetAccountResponse["account"]> =>
  inHome(accountId, async (peer) => {
    const read = await peer.request("account/read", { refreshToken: false });
    return read.account;
  });

/** A device-code sign-in waiting for the person, held until it ends. */
interface CodexSignIn {
  readonly done: Deferred.Deferred<"done" | "expired" | Error>;
  readonly end: () => void;
  readonly expiresAt: number;
}

const signIns = new Map<string, CodexSignIn>();

/** How long Codex's device code is good for (OpenAI's device flow: 15 minutes). */
const DEVICE_CODE_MS = 15 * 60_000;

/**
 * Starts Codex's own sign-in in account `accountId`'s home: a device code,
 * its page and the code the person enters on any device; or with `here`, for
 * a browser on this machine, the link whose approval comes back to Codex's
 * own listener here, with nothing to copy. The app-server that asked
 * stays up until Codex says the sign-in ended, or the code expires.
 */
export const beginCodexLogin = async (
  accountId: string,
  here = false
): Promise<ProviderSigninChallenge> => {
  signIns.get(accountId)?.end();
  signIns.delete(accountId);
  const codex = await codexToStart();
  await prepareHome(accountId);
  // The page and code Codex shows, or its link; how the sign-in ended; and its stop,
  // which a later begin, a completion or a sign-out says.
  const challenge = Deferred.makeUnsafe<
    { authUrl: string } | { userCode: string; verificationUrl: string },
    Error
  >();
  const done = Deferred.makeUnsafe<"done" | "expired" | Error>();
  const stopped = Deferred.makeUnsafe<void>();
  const ended = (outcome: "done" | "expired" | Error): void => {
    Deferred.doneUnsafe(done, Exit.succeed(outcome));
  };
  const expiresAt = Date.now() + DEVICE_CODE_MS;
  withAppServer(
    codex.bin,
    codexEnv(codex, accountId),
    async (peer) => {
      const started = await peer.request("account/login/start", {
        type: here ? "chatgpt" : "chatgptDeviceCode",
      });
      if (!("authUrl" in started || "userCode" in started)) {
        throw new Error(
          `Codex started a ${started.type} sign-in, not a link or a device code.`
        );
      }
      Deferred.doneUnsafe(challenge, Exit.succeed(started));
      // The promise edge of the wait for the sign-in's end, or its stop.
      await runPromise(
        Effect.raceFirst(Deferred.await(done), Deferred.await(stopped))
      );
    },
    {
      timeoutMs: DEVICE_CODE_MS,
      notification: (message) => {
        if (message.method === "account/login/completed") {
          ended(
            message.params.success
              ? "done"
              : new Error(message.params.error ?? "Codex's sign-in failed.")
          );
        }
      },
    }
  ).then(
    () => ended("expired"),
    (error: unknown) => {
      const why = error instanceof Error ? error : new Error(String(error));
      Deferred.doneUnsafe(challenge, Exit.fail(why));
      ended(why);
    }
  );
  // The promise edge of the wait for Codex's page and code.
  const first = await runPromise(Deferred.await(challenge));
  signIns.set(accountId, {
    done,
    end: () => Deferred.doneUnsafe(stopped, Exit.void),
    expiresAt,
  });
  return "authUrl" in first
    ? { here: first.authUrl, url: first.authUrl }
    : { ...first, expiresAt };
};

/** How long a completion waits on the person before it says the sign-in still waits. */
const COMPLETE_WAIT_MS = 60_000;

/**
 * Waits up to a minute for the person to finish account `accountId`'s
 * device-code sign-in, and says how it stands: signed in (who, as Codex
 * says), still waiting, or ended.
 */
export const completeCodexLogin = async (
  accountId: string
): Promise<ProviderSigninResult> => {
  const signIn = signIns.get(accountId);
  if (!signIn) {
    return { state: "expired" };
  }
  // The promise edge of the wait on the person: a minute, then "still waiting".
  const outcome = await runPromise(
    boundedRead(COMPLETE_WAIT_MS, Deferred.await(signIn.done)).pipe(
      Effect.catchTag("Unanswered", () => Effect.succeed(undefined))
    )
  );
  if (outcome === undefined) {
    return Date.now() < signIn.expiresAt
      ? { state: "pending" }
      : { state: "expired" };
  }
  signIns.delete(accountId);
  signIn.end();
  if (outcome === "expired") {
    return { state: "expired" };
  }
  if (outcome instanceof Error) {
    throw outcome;
  }
  const account = await codexSignedIn(accountId);
  const chatgpt = account?.type === "chatgpt" ? account : undefined;
  return {
    state: "signed-in",
    email: chatgpt?.email ?? null,
    identity: null,
    plan: chatgpt?.planType ?? null,
  };
};

/**
 * An OpenAI API key handed to Codex for account `accountId`'s home: Codex
 * keeps it there (`account/login/start {type:"apiKey"}`).
 */
const setCodexKey = async (accountId: string, key: string): Promise<void> => {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error("The key is empty.");
  }
  await inHome(accountId, async (peer) => {
    await peer.request("account/login/start", {
      type: "apiKey",
      apiKey: trimmed,
    });
  });
};

/**
 * An OpenAI key an account was given, handed to its Codex home as well
 * (`setCodexKey`) where the machine runs Codex: a key account runs Codex
 * sessions too. Any other provider's key is none of Codex's. One Codex
 * could not take is said on the log; the key's own store holds it still.
 */
export const keyCodexHome = async (
  accountId: string,
  provider: string,
  key: string
): Promise<void> => {
  if (provider !== "openai" || !codexOnPath()) {
    return;
  }
  await setCodexKey(accountId, key).catch((error: unknown) =>
    console.warn(
      `[codex] account ${accountId}: its Codex home did not take the key: ${error instanceof Error ? error.message : String(error)}`
    )
  );
};

/**
 * Codex signs itself out of account `accountId`'s home (`account/logout`),
 * a device-code sign-in still waiting there ended first. Where Codex can't
 * start (gone from the machine, or a release CawCo doesn't run), its
 * sign-in file is deleted unread. A home with no sign-in is left as it is.
 */
export const forgetCodexLogin = async (accountId: string): Promise<void> => {
  signIns.get(accountId)?.end();
  signIns.delete(accountId);
  const auth = codexAuthFile(accountId);
  if (!existsSync(auth)) {
    return;
  }
  const gate = await toolGate(CODEX_SPEC);
  if (gate.refused || !codexOnPath()) {
    await rm(auth, { force: true });
    return;
  }
  await inHome(accountId, async (peer) => {
    await peer.request("account/logout", undefined);
  });
};

/** Where Codex keeps account `accountId`'s sign-in on this machine. */
const codexAuthFile = (accountId: string): string =>
  join(codexAccountHome(accountId), "auth.json");

/** The accounts whose refused sign-in is watched for the next one ({@link refuseCodexSignIn}). */
const watched = new Set<string>();

/** How often a refused sign-in is looked at for the next one. */
const REFUSED_LOOK = "2 seconds";

/**
 * Codex said account `accountId`'s sign-in was refused at `at` (epoch ms),
 * its own refresh tried: over here until Codex writes another
 * (refused-signins.ts). One written since is not the one refused: a turn's
 * end can be said again long after it, once the hub and this agent are back
 * from an update. `renewed` is called once the sign-in is good, or its file
 * gone: another session on the account may renew it a second later, and the
 * daemon, which looks each minute at which accounts are signed in, would see
 * nothing had changed. Never before a first look's wait, as the hub signs
 * the account out on the refused turn's end, which goes ahead of it.
 */
export const refuseCodexSignIn = (
  accountId: string,
  at: number,
  renewed: () => void
): void => {
  const file = codexAuthFile(accountId);
  markSignInRefused(file, at);
  if (watched.has(accountId)) {
    return;
  }
  watched.add(accountId);
  runFork(
    Effect.sync(() => isSignInRefused(file)).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(REFUSED_LOOK),
        while: (refused) => refused,
      }),
      Effect.delay(REFUSED_LOOK),
      Effect.ensuring(Effect.sync(() => watched.delete(accountId))),
      Effect.tap(() => Effect.sync(renewed))
    )
  );
};

/**
 * The accounts whose Codex home on this machine holds a Codex sign-in: its
 * `auth.json` there, which Codex writes at a sign-in (a ChatGPT account's
 * or an OpenAI key's) and removes at a sign-out, but one Codex was refused
 * ({@link refuseCodexSignIn}). Found, never read: CawCo
 * never reads the token (the owner's pick "Codex's own sign-in",
 * 2026-11-17). The hub reads it as where each account runs Codex.
 */
export const codexSignedInAccounts = (): string[] => {
  try {
    return readdirSync(accountsRoot(), { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() &&
          existsSync(codexAuthFile(entry.name)) &&
          !isSignInRefused(codexAuthFile(entry.name))
      )
      .map((entry) => entry.name)
      .toSorted();
  } catch {
    return [];
  }
};

/** Ends every device-code sign-in still waiting, for the daemon's exit. */
export const endCodexSignIns = (): void => {
  for (const signIn of signIns.values()) {
    signIn.end();
  }
  signIns.clear();
};
