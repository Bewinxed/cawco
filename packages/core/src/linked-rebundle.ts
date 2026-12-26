import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { installRoot, patchFiles } from "@cawco/core/dependency-patches";

/**
 * Package `name`'s real folder, found from `from` up as Node finds it, when
 * it is linked: its real path lies under no `node_modules` (a workspace's
 * own package, `workspace:*`), where an installed one's, bun's shared
 * store's included, lies under one. Null for an installed one or none.
 */
export function linkedFolder(from: string, name: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, "node_modules", name);
    if (existsSync(at)) {
      const real = realpathSync(at);
      return real.split(sep).includes("node_modules") ? null : real;
    }
    if (dirname(dir) === dir) {
      return null;
    }
  }
}

/** A package's name from an import of it or of its subpath: `@cawco/icons/marks` is `@cawco/icons`. */
const packageName = (specifier: string): string =>
  specifier
    .split("/")
    // @limit external: an npm package name is one segment, or two when scoped (@scope/name) (docs.npmjs.com/cli/configuring-npm/package-json#name)
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

/** The linked folders of the packages a Vite config forces into its pre-bundle, found from its root. */
export const forcedFolders = (
  root: string,
  include: string[] | undefined
): string[] => [
  ...new Set(
    (include ?? [])
      .filter((entry) => !entry.includes(">"))
      .map((entry) => linkedFolder(root, packageName(entry)))
      .filter((dir): dir is string => dir !== null)
  ),
];

/** A linked package's own files, absolute, in order: all under `dir` but its `node_modules`. */
export const packageFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !file.split(sep).includes("node_modules"))
    .sort();

/**
 * The files of `folders` as they stand, in a few characters: each file's
 * path, size and last write, its own `node_modules` aside (a write that
 * leaves a file as it was changes it too, and only bundles it again); and
 * `patches`, each by its content.
 */
const filesDigest = (
  folders: readonly string[],
  patches: readonly string[]
): string => {
  const hash = createHash("sha256");
  for (const patch of patches) {
    hash.update(`${patch}\0`).update(readFileSync(patch));
  }
  for (const dir of [...folders].sort()) {
    for (const file of packageFiles(dir)) {
      // One gone since the listing (a formatter's own temporary file) is no file of it: thrown, it failed the whole restart.
      const stat = statSync(file, { throwIfNoEntry: false });
      if (stat) {
        hash.update(
          `${dir}\0${relative(dir, file)}\0${stat.size}\0${stat.mtimeMs}\n`
        );
      }
    }
  }
  // @limit measured: 16 hex characters are 64 bits of SHA-256; one fingerprint per rebuild of the linked folders on a machine, so two collide after about 2^32 names
  return hash.digest("hex").slice(0, 16);
};

/** What the plugin uses of a Vite config, once resolved (vite.dev/guide/api-plugin#configresolved). */
interface RebundledConfig {
  optimizeDeps: { include?: string[] };
  root: string;
}

/** What the plugin uses of a Vite dev server (vite.dev/guide/api-javascript). */
interface RebundledServer {
  config: {
    root: string;
    plugins: readonly { name: string }[];
    logger: { error: (message: string) => void };
  };
  environments: {
    client: { config: { optimizeDeps: { include?: string[] } } };
  };
  /** Vite's own restart: "force the optimizer to re-bundle, same as --force cli flag". */
  restart: (forceOptimize?: boolean) => Promise<void>;
  watcher: {
    add: (paths: string[]) => unknown;
    on: (
      event: "add" | "change" | "unlink",
      listener: (file: string) => void
    ) => unknown;
    /** Its first look at every folder it was given is done (chokidar's `ready`): it hears each change from here on. */
    once: (event: "ready", listener: () => void) => unknown;
  };
}

const NAME = "cawco:linked-rebundle";

/** How long a forced package's writes settle before its pre-bundle is built again: a merge or a checkout writes many files at once. */
const SETTLE_MS = 300;

/**
 * A linked workspace package a project's config forces into Vite's
 * pre-bundle ("Use this option to force a linked package to be
 * pre-bundled", vite.dev/config/dep-optimization-options) stays
 * pre-bundled, and is bundled again whenever a file of it changes. Every
 * other linked package is served as source, as Vite serves one by itself
 * ("Vite automatically detects dependencies that are not resolved from
 * `node_modules` and treats the linked dep as source code",
 * vite.dev/guide/dep-pre-bundling).
 *
 * The dashboard forces `@cawco/icons`: a canvas of a component drawing its
 * icons opened cold in 663 requests with it, 1,097 with the barrel served
 * from source (its icons one module each). Vite keeps a pre-bundle while
 * "Package manager lockfile content … Relevant fields in your
 * `vite.config.js` … `NODE_ENV` value" stay the same (same page), so an
 * icon added to the package never reached a running dev server ("does not
 * provide an export named 'IconTodoDone'") until its deps cache was
 * deleted; the same page: "When making changes to the linked dep, restart
 * the dev server with the `--force` command line option". This plugin does
 * that with Vite's own `restart(forceOptimize)`, on its watcher, given each
 * forced package's folder: Vite watches its root and the modules it serves,
 * and a pre-bundled package's source is neither. A page open on the server
 * has its socket closed by the restart, and Vite's client waits for the
 * server and reloads (`vite:ws:disconnect`: "Polling for restart...",
 * `location.reload()`), asking for the new bundle.
 *
 * A write while a restart runs leads to one more after it, however many
 * there are: Vite joins each restart asked meanwhile into one that follows
 * (from 8.3.4, github.com/vitejs/vite/issues/23392). One that lands as the
 * old server's watcher has closed and the new one's still takes its first
 * look is heard by neither, so the new server compares the files with what
 * they were as its config was read, once its watcher surely hears.
 *
 * One rule for every Vite server: the dashboard's config names it, and a
 * CawCo stage adds it to whatever project it runs (agent stage-host
 * host.ts). Where both have, the first in the resolved plugins acts and the
 * other stands down, so one change restarts the server once.
 */
export const linkedRebundle = () => {
  /**
   * The forced packages' files and the project's dependency patches, named:
   * a patch changes what an installed package holds and leaves the lockfile
   * as it was, which Vite's key reads (from Vite 8 the patch's last write
   * too). The install that applies it is its package manager's, and a
   * stage's own look at its install starts it again (agent
   * stage-install.ts). The watcher below hears only what
   * changes while the server runs: a package changed while it was down (a
   * stage asleep, a server restarted) kept the bundle made before, and a
   * page asked it for an export it lacked ("does not provide an export
   * named 'IconHubFolder'", 2026-11-21). Vite bundles again whenever its
   * config's hash differs from the one its cache was made under, and that
   * hash reads every plugin's name (Vite 8.3.5 `getConfigHash`: `plugins:
   * config.plugins.map((p) => p.name)`); so this plugin of no hooks carries
   * the files' digest in its name, given once the config is resolved, and
   * any start after a change bundles again by Vite's own check. The plugin
   * that acts keeps its own name, which an older stage's copy of it looks
   * for to stand down.
   */
  const fingerprint = { name: `${NAME}:files` };
  /** The digest its name carries, of the files as the config was read, and that of the files now. */
  let read = "";
  let digestNow = (): string => read;
  const plugin = {
    name: NAME,
    configResolved(config: RebundledConfig) {
      digestNow = () => {
        const installed = installRoot(config.root);
        return filesDigest(
          forcedFolders(config.root, config.optimizeDeps.include),
          installed ? patchFiles(installed) : []
        );
      };
      read = digestNow();
      fingerprint.name = `${NAME}:files:${read}`;
    },
    configureServer(server: RebundledServer) {
      if (server.config.plugins.find((one) => one.name === NAME) !== plugin) {
        return;
      }
      const folders = forcedFolders(
        server.config.root,
        server.environments.client.config.optimizeDeps.include
      );
      if (folders.length === 0) {
        return;
      }
      server.watcher.add(folders);
      let timer: ReturnType<typeof setTimeout> | undefined;
      /** The server started again once the writes settle, for `what`, the file or folder written. */
      const rebundle = (what: string) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          server.restart(true).catch((error: unknown) => {
            server.config.logger.error(
              `[cawco] could not bundle ${what}'s package again: ${error instanceof Error ? error.message : String(error)}`
            );
          });
        }, SETTLE_MS);
      };
      const changed = (file: string) => {
        if (
          !file.includes(`${sep}node_modules${sep}`) &&
          folders.some((dir) => file.startsWith(`${dir}${sep}`))
        ) {
          rebundle(file);
        }
      };
      for (const event of ["add", "change", "unlink"] as const) {
        server.watcher.on(event, changed);
      }
      // What was written since the config was read, and heard by no watcher. Under Bun a watch starts a few milliseconds after `ready` says it has, so the files are compared once that has passed; a write heard meanwhile starts the server again itself.
      server.watcher.once("ready", () => {
        timer ??= setTimeout(() => {
          if (digestNow() !== read) {
            rebundle(folders.join(", "));
          }
        }, SETTLE_MS);
      });
    },
  };
  return [plugin, fingerprint];
};
