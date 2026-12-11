/**
 * The version managers a workspace reaches, each a store in the same
 * machinery as the package stores (host-stores.ts, core workspace-stores.ts),
 * so a command inside a workspace resolves a managed tool to the version the
 * person's own shell resolves for that clone, and a version the host lacks
 * installs into the workspace's own store, the way it installs in the shell.
 *
 * Every command in a workspace runs with the workspace's own XDG config,
 * data and state homes (boundary-env.ts `workspaceXdgEnv`), and with only the
 * environment the agent's service has: none of the exports in the person's
 * shell rc. A manager that finds its root from either (mise, proto and aqua
 * follow `XDG_DATA_HOME`; the rest their own variable or a default under
 * home) looked in an empty dir inside: mise answered "bun is not a valid
 * shim", and node fell through its shim to the system's
 * (`not_found_system_fallback`). So each manager here has, in
 * {@link VERSION_MANAGERS}:
 *
 * 1. Its root on the host: from the shape of a dir on the agent's PATH (the
 *    one thing the service keeps of the person's shell), then by asking the
 *    manager in the home dir with the host's environment (host-ask.ts), then
 *    its own variable or default. Only a question no clone can change is
 *    asked: a version pin is never resolved on the host, since the clone is
 *    the sandbox's to write, and a mise template, an asdf plugin script or an
 *    `.envrc` there would run on the host. The shim resolves pins inside.
 * 2. What a workspace reads: the root, never the manager's config dir whole.
 * 3. The variables that pin the root inside ({@link versionManagerEnv}).
 * 4. Where a version the host lacks installs: on Linux the overlay the
 *    workspace's view lays over the root, at its own path, each write landing
 *    in the workspace's upper; on macOS the workspace's APFS clone, for a
 *    manager that finds its root by the variable alone. One whose own files
 *    name the root (pyenv's shims `export PYENV_ROOT="…"`, a conda prefix
 *    baked into its scripts, Homebrew's bottles) is read in place on macOS,
 *    so what the host has runs and an install is refused there, never made
 *    where its shims don't look. mise is read in place on both: it searches
 *    read-only extra install dirs itself (`MISE_SHARED_INSTALL_DIRS`), and
 *    installs into the workspace's own data home.
 *
 * Each root lies under the home dir and outside every folder CawCo keeps
 * (host-stores.ts `refusedPlace`): a manager installed elsewhere (`/usr`,
 * `/opt/homebrew`) is read where it is like any system tool.
 *
 * The table is the seam for roots this table cannot find by shape (opam,
 * elan, juliaup, a conda in an odd place): one the person declares joins as
 * one more entry found from its path alone.
 */

import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { xdgDataHome } from "@cawco/core/paths/roots";
import { type SystemProgram, startedPath } from "@cawco/core/workspace-needs";
import type {
  HostStore,
  StoreName,
  VersionManagerName,
  WorkspaceStore,
} from "@cawco/core/workspace-stores";
import { z } from "zod";
import { askedPath, askedText } from "./host-ask";

/** What `text` says, read by `parse` (JSON's by default); none when it does not parse. */
const parsedText = (
  text: string,
  parse: (text: string) => unknown = JSON.parse
): unknown => {
  try {
    return parse(text);
  } catch {
    return null;
  }
};

/** `mise doctor --json`'s dirs. */
const MiseDoctor = z.object({ dirs: z.object({ data: z.string() }) });

/** `conda info --json`'s base prefix. */
const CondaInfo = z.object({ root_prefix: z.string() });

/** `mise config ls --json`: each config file mise reads. */
const MiseConfigList = z.array(z.object({ path: z.string() }));

/** A TOML table, or a JSON object. */
const TomlTable = z.record(z.string(), z.unknown());

/** `asdf info`'s line naming its data dir. */
const ASDF_DATA_DIR_LINE = /^ASDF_DATA_DIR=(.+)$/mu;

/** Whether `path` is `root` or lies under it. */
const within = (path: string, root: string): boolean =>
  path === root || path.startsWith(`${root}/`);

/** Whether `path` is there. */
const there = async (path: string): Promise<boolean> =>
  (await lstat(path).catch(() => undefined)) !== undefined;

/** A question to put to the manager on the host, and how its answer names the root. */
interface Asked {
  readonly args: readonly string[];
  /** Over the host's environment for the question. */
  readonly env?: Record<string, string>;
  /** The root in what it printed; its first line when not given. */
  readonly pick?: (printed: string) => string | undefined;
  readonly program: SystemProgram;
}

/** Where every command of a workspace reaches a manager's root, and its clone. */
interface PinContext {
  /** Where the workspace reaches the root: the host's own path, or its clone on macOS. */
  readonly at: string;
  /** The workspace's clone (or place's folder). */
  readonly clone: string;
}

/** One version manager ({@link VERSION_MANAGERS}). */
interface VersionManager {
  /** Asked when no PATH dir's shape names its root. */
  readonly asked?: Asked;
  /** macOS: `clone` when it finds its root by its variable alone; `read` when its own files name the root. */
  readonly darwin: "clone" | "read";
  /** Its root by its own variable, else its default, as the agent's environment has them. */
  readonly defaults: () => readonly string[];
  /** Linux: `overlay`, writable through the view's overlay; `read` in place. */
  readonly linux: "overlay" | "read";
  /** Every root it has, not the first alone (Go toolchains: read only, no variable), these among them. */
  readonly many?: () => Promise<readonly string[]>;
  /** What the root holds, any one of which makes a dir its root. */
  readonly markers: readonly string[];
  readonly name: VersionManagerName;
  /** The basenames its root goes by, for a PATH dir under it (`.pyenv`); none when found otherwise. */
  readonly names?: readonly string[];
  /** Its root from a PATH dir, for a shape {@link names} can't say. */
  readonly pathRoot?: (dir: string) => Promise<string | undefined>;
  /** The variables that pin the root inside. */
  readonly pins?: (pin: PinContext) => Record<string, string>;
  /** Its shims dir in the root, which goes ahead of its own install dirs on a command's PATH. */
  readonly shims?: string;
}

/** A process variable, when set and absolute. */
const variable = (name: string): string[] => {
  const value = process.env[name];
  return value && isAbsolute(value) ? [value] : [];
};

/** In the home dir. */
const home = (...parts: string[]): string => join(homedir(), ...parts);

/**
 * A manager whose root goes by one name and one variable, with shims (pyenv,
 * rbenv, nodenv, goenv, jenv): `<NAME>_ROOT`, default `~/.<name>`, asked with
 * `<name> root`. Their shims name the root they were made under, so macOS
 * reads it in place.
 */
const envRooted = (
  name: Extract<
    VersionManagerName,
    "pyenv" | "rbenv" | "nodenv" | "goenv" | "jenv"
  >,
  program: Extract<
    SystemProgram,
    "pyenv" | "rbenv" | "nodenv" | "goenv" | "jenv"
  >
): VersionManager => {
  const pinned = `${name.toUpperCase()}_ROOT`;
  return {
    name,
    names: [`.${name}`],
    markers: ["versions", "shims"],
    asked: { program, args: ["root"] },
    defaults: () => [...variable(pinned), home(`.${name}`)],
    linux: "overlay",
    darwin: "read",
    shims: "shims",
    pins: ({ at }) => ({ [pinned]: at }),
  };
};

/** The nearest dir at or above `dir`, under home, that holds `marker`. */
const holderAbove = async (
  dir: string,
  marker: string
): Promise<string | undefined> => {
  for (let at = dir; within(at, homedir()) && at !== homedir();) {
    if (await there(join(at, marker))) {
      return at;
    }
    at = dirname(at);
  }
};

/**
 * Every manager a workspace reaches, in the order a PATH dir is matched
 * against them. Sources of each one's rule are named beside it.
 */
const VERSION_MANAGERS: readonly VersionManager[] = [
  {
    // mise.jdx.dev/directories.html: data `$MISE_DATA_DIR`, default
    // `$XDG_DATA_HOME/mise`; `mise doctor --json` names it as `dirs.data`.
    name: "mise",
    names: ["mise"],
    markers: ["installs", "shims"],
    asked: {
      program: "mise",
      args: ["doctor", "--json"],
      // Its update check and version lookups stay off the network.
      env: { MISE_OFFLINE: "1" },
      pick: (printed) =>
        MiseDoctor.safeParse(parsedText(printed)).data?.dirs.data,
    },
    defaults: () => [...variable("MISE_DATA_DIR"), join(xdgDataHome(), "mise")],
    linux: "read",
    darwin: "read",
    shims: "shims",
    // mise.jdx.dev/configuration/settings.html `shared_install_dirs`: "Extra
    // read-only directories that mise searches for installed tool versions
    // … after its own installs directory and never installs into them on its
    // own". Its own data and state stay in the workspace's homes, where a
    // version the host lacks installs. The clone's config is trusted, as the
    // person trusts their own project's.
    pins: ({ at, clone }) => ({
      MISE_SHARED_INSTALL_DIRS: [
        join(at, "installs"),
        ...(process.env.MISE_SHARED_INSTALL_DIRS ?? "")
          .split(delimiter)
          .filter(isAbsolute),
      ].join(delimiter),
      MISE_TRUSTED_CONFIG_PATHS: clone,
    }),
  },
  {
    // mise.jdx.dev/configuration/settings.html `dotnet.dotnet_root`: "Shared
    // directory that every .NET SDK version installs into", default
    // `$DOTNET_ROOT`, else `~/.local/share/mise/dotnet-root`, outside
    // `installs/`; each version's install dir links into it. Without it mise
    // hands dotnet the workspace's own empty root.
    // Found beside the mise root found ({@link versionManagerStores}).
    name: "mise-dotnet",
    markers: ["sdk"],
    defaults: () => [
      ...variable("MISE_DOTNET_ROOT"),
      ...variable("DOTNET_ROOT"),
    ],
    linux: "overlay",
    darwin: "read",
    pins: ({ at }) => ({ MISE_DOTNET_ROOT: at }),
  },
  {
    // moonrepo.dev/docs/proto/install: `PROTO_HOME`, default `~/.proto`,
    // `$XDG_DATA_HOME/proto` when that is set.
    name: "proto",
    names: [".proto", "proto"],
    markers: ["tools", "shims"],
    defaults: () => [
      ...variable("PROTO_HOME"),
      home(".proto"),
      join(xdgDataHome(), "proto"),
    ],
    linux: "overlay",
    darwin: "clone",
    shims: "shims",
    pins: ({ at }) => ({ PROTO_HOME: at }),
  },
  {
    // aquaproj.github.io/docs/reference/config/env: `AQUA_ROOT_DIR`, default
    // `${XDG_DATA_HOME:-~/.local/share}/aquaproj-aqua`; its `bin` holds the
    // links to aqua-proxy, which finds the root by the variable.
    name: "aqua",
    names: ["aquaproj-aqua"],
    markers: ["pkgs", "bin"],
    defaults: () => [
      ...variable("AQUA_ROOT_DIR"),
      join(xdgDataHome(), "aquaproj-aqua"),
    ],
    linux: "overlay",
    darwin: "clone",
    shims: "bin",
    pins: ({ at }) => ({ AQUA_ROOT_DIR: at }),
  },
  {
    // asdf-vm.com/manage/configuration.html: `ASDF_DATA_DIR`, default
    // `~/.asdf`; its shims run `asdf exec`, which reads the variable.
    name: "asdf",
    names: [".asdf"],
    markers: ["installs", "shims"],
    asked: {
      program: "asdf",
      args: ["info"],
      pick: (printed) => ASDF_DATA_DIR_LINE.exec(printed)?.[1]?.trim(),
    },
    defaults: () => [...variable("ASDF_DATA_DIR"), home(".asdf")],
    linux: "overlay",
    darwin: "clone",
    shims: "shims",
    pins: ({ at }) => ({ ASDF_DATA_DIR: at }),
  },
  envRooted("pyenv", "pyenv"),
  envRooted("rbenv", "rbenv"),
  envRooted("nodenv", "nodenv"),
  envRooted("goenv", "goenv"),
  envRooted("jenv", "jenv"),
  {
    // sdkman.io/install: `SDKMAN_DIR`, default `~/.sdkman`; each candidate's
    // `current` a link its `sdk default` sets.
    name: "sdkman",
    names: [".sdkman"],
    markers: ["candidates"],
    defaults: () => [...variable("SDKMAN_DIR"), home(".sdkman")],
    linux: "overlay",
    darwin: "read",
    pins: ({ at }) => ({
      SDKMAN_DIR: at,
      SDKMAN_CANDIDATES_DIR: join(at, "candidates"),
    }),
  },
  {
    // docs.volta.sh/advanced/installers: `VOLTA_HOME`, default `~/.volta`;
    // its `bin` holds the shims, which read the variable.
    name: "volta",
    names: [".volta"],
    markers: ["tools", "bin"],
    defaults: () => [...variable("VOLTA_HOME"), home(".volta")],
    linux: "overlay",
    darwin: "clone",
    shims: "bin",
    pins: ({ at }) => ({ VOLTA_HOME: at }),
  },
  {
    // rust-lang.github.io/rustup/environment-variables.html: `RUSTUP_HOME`,
    // default `~/.rustup`; its proxies live in Cargo's `bin` (the `cargo`
    // store), so no PATH dir is its own.
    name: "rustup",
    markers: ["toolchains", "settings.toml"],
    asked: { program: "rustup", args: ["show", "home"] },
    defaults: () => [...variable("RUSTUP_HOME"), home(".rustup")],
    linux: "overlay",
    darwin: "clone",
    pins: ({ at }) => ({ RUSTUP_HOME: at }),
  },
  {
    // A conda install's base prefix holds `condabin/` and `conda-meta/`
    // (miniconda, anaconda, miniforge, mambaforge); `conda info --json` names
    // it as `root_prefix`. Its prefix is baked into its scripts.
    name: "conda",
    markers: ["condabin"],
    pathRoot: (dir) => holderAbove(dir, "condabin"),
    asked: {
      program: "conda",
      args: ["info", "--json"],
      pick: (printed) =>
        CondaInfo.safeParse(parsedText(printed)).data?.root_prefix,
    },
    defaults: () => [
      home("miniforge3"),
      home("miniconda3"),
      home("anaconda3"),
      home("mambaforge"),
    ],
    linux: "overlay",
    darwin: "read",
  },
  {
    // mamba.readthedocs.io, micromamba: `MAMBA_ROOT_PREFIX`, default
    // `~/micromamba` (`~/.local/share/mamba` from 2.0).
    name: "micromamba",
    names: ["micromamba", "mamba"],
    markers: ["envs", "pkgs"],
    defaults: () => [
      ...variable("MAMBA_ROOT_PREFIX"),
      home("micromamba"),
      join(xdgDataHome(), "mamba"),
    ],
    linux: "overlay",
    darwin: "read",
    pins: ({ at }) => ({ MAMBA_ROOT_PREFIX: at }),
  },
  {
    // pixi.sh/latest/reference/environment_variables: `PIXI_HOME`, default
    // `~/.pixi`; its global tools' trampolines in `bin` name their env's path.
    name: "pixi",
    names: [".pixi"],
    markers: ["bin", "envs"],
    defaults: () => [...variable("PIXI_HOME"), home(".pixi")],
    linux: "overlay",
    darwin: "read",
    shims: "bin",
    pins: ({ at }) => ({ PIXI_HOME: at }),
  },
  {
    // rye.astral.sh: `RYE_HOME`, default `~/.rye`; its shims are rye itself.
    name: "rye",
    names: [".rye"],
    markers: ["shims", "py"],
    defaults: () => [...variable("RYE_HOME"), home(".rye")],
    linux: "overlay",
    darwin: "clone",
    shims: "shims",
    pins: ({ at }) => ({ RYE_HOME: at }),
  },
  {
    // A Homebrew prefix under the home dir (docs.brew.sh/Installation,
    // "Untar anywhere"), known by its `Cellar`, where every formula is
    // poured; never by a `bin/brew` alone, which a link in `~/.local/bin`
    // would make of `~/.local`. Its prefix is baked into what it pours.
    name: "homebrew",
    markers: ["Cellar"],
    pathRoot: (dir) => holderAbove(dir, "Cellar"),
    asked: { program: "brew", args: ["--prefix"] },
    defaults: () => [],
    linux: "overlay",
    darwin: "read",
  },
  {
    // www.haskell.org/ghcup/guide: `GHCUP_INSTALL_BASE_PREFIX/.ghcup`,
    // default `~/.ghcup`; its `bin` links name each version's path.
    name: "ghcup",
    names: [".ghcup"],
    markers: ["bin", "ghc"],
    defaults: () => [
      join(process.env.GHCUP_INSTALL_BASE_PREFIX ?? homedir(), ".ghcup"),
    ],
    linux: "overlay",
    darwin: "read",
    pins: ({ at }): Record<string, string> =>
      basename(at) === ".ghcup"
        ? { GHCUP_INSTALL_BASE_PREFIX: dirname(at) }
        : {},
  },
  {
    // A Go toolchain under home (`~/.local/go`, golang.org/dl's
    // `~/sdk/go1.22.0`): `go` finds its GOROOT from where it runs, so it is
    // read in place, and a toolchain switch fetches into the module cache.
    name: "goroot",
    markers: [join("src", "runtime")],
    many: async () => {
      const sdk = home("sdk");
      const names = await readdir(sdk).catch(() => [] as string[]);
      return names
        .filter((name) => name.startsWith("go"))
        .map((name) => join(sdk, name));
    },
    pathRoot: async (dir) =>
      basename(dir) === "bin" && (await there(join(dir, "go")))
        ? dirname(dir)
        : undefined,
    defaults: () => [],
    linux: "read",
    darwin: "read",
  },
];

/** Whether a workspace on this OS reads `manager`'s root in place, never writing it. */
const readsInPlace = (manager: VersionManager): boolean =>
  process.platform === "darwin"
    ? manager.darwin === "read"
    : manager.linux === "read";

/** The manager named `name`, when it is one. */
const managerNamed = (name: StoreName): VersionManager | undefined =>
  VERSION_MANAGERS.find((manager) => manager.name === name);

/** `dir`'s real path when it is a dir under home holding one of `manager`'s markers. */
const rootAt = async (
  manager: VersionManager,
  dir: string | undefined
): Promise<string | undefined> => {
  if (!(dir && isAbsolute(dir))) {
    return;
  }
  const real = await realpath(dir).catch(() => undefined);
  if (!(real && within(real, homedir()) && real !== homedir())) {
    return;
  }
  const marked = await Promise.all(
    manager.markers.map((marker) => there(join(real, marker)))
  );
  return marked.some(Boolean) ? real : undefined;
};

/** The dir at or above `dir`, under home, that goes by one of `names`. */
const namedAbove = (
  dir: string,
  names: readonly string[]
): string | undefined => {
  for (let at = dir; within(at, homedir()) && at !== homedir();) {
    if (names.includes(basename(at))) {
      return at;
    }
    at = dirname(at);
  }
};

/** Each root of `manager` a dir of the agent's PATH names by its shape. */
const pathRoots = async (
  manager: VersionManager,
  dirs: readonly string[]
): Promise<string[]> => {
  const { names, pathRoot } = manager;
  const found = await Promise.all(
    dirs.map(async (dir) =>
      rootAt(
        manager,
        pathRoot ? await pathRoot(dir) : names && namedAbove(dir, names)
      )
    )
  );
  return found.filter((root): root is string => root !== undefined);
};

/** The root a manager names when `asked`; none when it is not asked or names none. */
const answerOf = async (
  asked: Asked | undefined
): Promise<string | undefined> => {
  if (!asked) {
    return;
  }
  const { args, env, pick, program } = asked;
  if (!pick) {
    return askedPath(program, args);
  }
  const printed = await askedText(program, args, env);
  return printed === undefined ? undefined : pick(printed);
};

/**
 * `manager`'s roots on this host: each a PATH dir's shape names, then, when
 * none does, the one the manager answers, then the first of its defaults
 * that is there; for a manager with {@link VersionManager.many}, every one
 * found these ways. `mise-dotnet` is found only beside a mise.
 */
const rootsOf = async (
  manager: VersionManager,
  dirs: readonly string[]
): Promise<string[]> => {
  const shaped = await pathRoots(manager, dirs);
  if (shaped.length > 0 && !manager.many) {
    return shaped.slice(0, 1);
  }
  const answered = await answerOf(manager.asked);
  const fromAnswer = await rootAt(manager, answered);
  if (fromAnswer && !manager.many) {
    return [fromAnswer];
  }
  const defaults = await Promise.all(
    [...manager.defaults(), ...((await manager.many?.()) ?? [])].map((path) =>
      rootAt(manager, path)
    )
  );
  const found = [
    ...shaped,
    ...(fromAnswer ? [fromAnswer] : []),
    ...defaults.filter((root): root is string => root !== undefined),
  ];
  return manager.many ? [...new Set(found)] : found.slice(0, 1);
};

/**
 * Every version manager's root this host has, as a store
 * (host-stores.ts `hostStores`): read in place, or written through the
 * workspace's overlay (Linux) or clone (macOS), as {@link VERSION_MANAGERS}
 * says for this OS.
 */
export const versionManagerStores = async (): Promise<HostStore[]> => {
  const dirs = startedPath()
    .split(delimiter)
    .filter((dir) => isAbsolute(dir));
  const found = await Promise.all(
    VERSION_MANAGERS.map(async (manager) => {
      const roots = await rootsOf(manager, dirs);
      return roots.map((host): HostStore => ({
        host,
        name: manager.name,
        readOnly: readsInPlace(manager),
      }));
    })
  );
  const stores = found.flat();
  // mise's .NET root counts only beside a mise, by default in its data dir.
  const mise = stores.find((store) => store.name === "mise");
  const dotnet = VERSION_MANAGERS.find(
    (manager) => manager.name === "mise-dotnet"
  );
  if (!(mise && dotnet)) {
    return stores.filter((store) => store.name !== "mise-dotnet");
  }
  if (stores.some((store) => store.name === "mise-dotnet")) {
    return stores;
  }
  const beside = await rootAt(dotnet, join(mise.host, "dotnet-root"));
  return beside
    ? [
        ...stores,
        { host: beside, name: "mise-dotnet", readOnly: readsInPlace(dotnet) },
      ]
    : stores;
};

/**
 * The variables every command of a workspace runs with for the version
 * managers it reaches (`stores`, its record's), each pinned to where the
 * workspace reaches its root; the first root of a name pins it.
 */
export const versionManagerEnv = (
  stores: readonly WorkspaceStore[],
  clone: string
): Record<string, string> => {
  const pinned: Record<string, string> = {};
  const done = new Set<StoreName>();
  for (const store of stores) {
    const manager = managerNamed(store.name);
    if (!manager?.pins || done.has(store.name)) {
      continue;
    }
    done.add(store.name);
    Object.assign(pinned, manager.pins({ at: store.at, clone }));
  }
  return pinned;
};

/** One manager's shims dir on a command's PATH, and what goes with it ({@link versionManagerPathRules}). */
export interface PathRule {
  /** A shims dir of the workspace's own, right after it: mise's, for what it installs there. */
  readonly own?: string;
  /** The manager's root on the host: a PATH dir under it before its shims dir is one of its frozen install dirs. */
  readonly root: string;
  readonly shims: string;
}

/**
 * How a command's PATH is ordered for the managers a workspace reaches
 * (agent boundary/exec.ts `execScript`): each manager's shims dir goes
 * ahead of the first of its own install dirs on the PATH (a dir `mise
 * activate` or an older install put there, frozen at the version of the day
 * the service was installed), so the shim resolves the clone's pin; mise's
 * shims dir of the workspace's own (`ownMiseShims`, in its data home), where
 * mise makes the shims of what it installs there, goes right after mise's.
 * Each shims dir is the host's: on macOS a clone is reached through the
 * variable the shim reads, never its path.
 */
export const versionManagerPathRules = (
  stores: readonly WorkspaceStore[],
  ownMiseShims: string
): PathRule[] =>
  stores.flatMap((store) => {
    const manager = managerNamed(store.name);
    return manager?.shims
      ? [
          {
            root: store.host,
            shims: join(store.host, manager.shims),
            ...(store.name === "mise" ? { own: ownMiseShims } : {}),
          },
        ]
      : [];
  });

/* ------------------------------------------------------------ */
/* mise's global config                                         */
/* ------------------------------------------------------------ */

/**
 * The tables of a mise config that say which tool versions resolve, and how
 * ({@link miseGlobalConfig}): `[tools]`, the aliases, the plugins' sources,
 * and `[settings]` (idiomatic version files, backends, `experimental`).
 * Never `[env]`, `[vars]`, `[tasks]`, `[hooks]` or what they could run: the
 * host's global `[env]` holds the person's tokens as often as not, and a
 * shim applies it to every command (a `GITHUB_TOKEN` from it reached a
 * shimmed command past every unset, 2026-12-11).
 */
const MISE_RESOLVING = ["tools", "alias", "tool_alias", "plugins", "settings"];

/** A setting naming a credential or what fetches one: never carried. */
const CREDENTIAL_SETTING = /credential|token|oauth|secret|netrc|age|sops/iu;

/** `value` without any key, at any depth, that names a credential ({@link CREDENTIAL_SETTING}). */
const withoutCredentials = (value: unknown): unknown => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !CREDENTIAL_SETTING.test(key))
      .map(([key, inner]) => [key, withoutCredentials(inner)])
  );
};

/** A mise config file's tables {@link MISE_RESOLVING} keeps; none when it does not parse. */
const resolvingOf = async (
  file: string
): Promise<Record<string, Record<string, unknown>> | undefined> => {
  const text = await readFile(file, "utf8").catch(() => undefined);
  if (text === undefined) {
    return;
  }
  const parsed = TomlTable.safeParse(parsedText(text, Bun.TOML.parse)).data;
  if (!parsed) {
    return;
  }
  return Object.fromEntries(
    MISE_RESOLVING.flatMap((table) => {
      const value = TomlTable.safeParse(parsed[table]).data;
      if (!value) {
        return [];
      }
      return [
        [
          table,
          table === "settings"
            ? TomlTable.parse(withoutCredentials(value))
            : value,
        ],
      ];
    })
  );
};

/**
 * The config files mise reads at the home dir, outside it as the person's
 * shell runs it, highest precedence first (`mise config ls --json` lists
 * them so: a project file over the global one, the global `config.toml` over
 * `conf.d`). Asked offline, in the home dir.
 */
const miseConfigFiles = async (): Promise<string[]> => {
  const printed = await askedText("mise", ["config", "ls", "--json"], {
    MISE_OFFLINE: "1",
  });
  return (
    MiseConfigList.safeParse(parsedText(printed ?? "[]")).data?.map(
      (entry) => entry.path
    ) ?? []
  );
};

/**
 * A workspace's global mise config: the tables that resolve tool versions
 * ({@link MISE_RESOLVING}) of every TOML config file mise reads under the
 * home dir on the host, merged as mise ranks them (a higher file's tool or
 * setting wins), so a shim inside resolves what the person's shell resolves
 * for the clone, its own config over these. Each file under home is one a
 * workspace cannot read; one outside it (`/etc/mise`) is read inside as it
 * is, and a `.tool-versions` holds versions alone, read where it lies
 * (core workspace-policy.ts `VERSION_FILES`). None when mise is not on the
 * agent's PATH or reads no such file.
 */
export const miseGlobalConfig = async (): Promise<string | undefined> => {
  const files = (await miseConfigFiles()).filter(
    (file) => within(file, homedir()) && file.endsWith(".toml")
  );
  const tables = await Promise.all(files.map(resolvingOf));
  const merged: Record<string, Record<string, unknown>> = {};
  for (const one of tables.reverse()) {
    for (const [table, values] of Object.entries(one ?? {})) {
      merged[table] = { ...merged[table], ...values };
    }
  }
  return Object.keys(merged).length > 0
    ? Bun.TOML.stringify(merged)
    : undefined;
};

/**
 * mise's plugins on the host (`<data>/plugins`, each a dir by its name):
 * a plugin-backed tool's shim runs its plugin's scripts to find its bin
 * dirs, and the workspace's own data home has none. Each is linked into the
 * workspace's plugins dir (boundary/package-managers.ts), read only, and a
 * plugin the workspace adds goes beside them.
 */
export const misePlugins = async (
  store: WorkspaceStore
): Promise<{ name: string; path: string }[]> => {
  const dir = join(store.host, "plugins");
  const names = await readdir(dir).catch(() => [] as string[]);
  return names
    .filter((name) => !name.startsWith("."))
    .map((name) => ({ name, path: join(dir, name) }));
};
