/**
 * A preview CawCo starts itself (agent preview-start.ts): the project's own
 * dev toolchain started by its own API from the project's own config, as
 * its own CLI starts it from the options the preview's command gave it
 * (./plan.ts), with one thing added in memory: Tune's stamp, every element
 * stamped with its own place (stage-host stamp-plugin.ts). Nothing is
 * written into the project. Unlike the stage host (stage-host/host.ts) it
 * serves no sheet: no route, environment variable or plugin of a stage's,
 * the toolchain's own caches, log, error overlay and restarts.
 *
 * - Vite: `createServer` with the options `vite [root]` passes it, and the
 *   stamp among its plugins.
 * - Astro: its programmatic `dev()` with the inline config `astro dev`
 *   makes of its flags, and the stamp among its Vite's plugins.
 * - Rsbuild: `createRsbuild` as `rsbuild dev` makes it (its config loaded
 *   by `loadConfig`, its `.env` files, its restart when the config moves),
 *   and a plugin adding the stamp's webpack loader (next-stamp/loader.ts)
 *   ahead of every other.
 * - Nuxt: its own CLI's `nuxt dev`, with every argument the command gave it
 *   and a layer of CAWCO's (`--extends`) whose config adds the stamp to its
 *   Vite: `nuxt dev`'s own restarts, `.env` and dev server stand, as
 *   Feega's launcher starts Nuxt.
 *
 * The daemon writes this file, bundled, into the workspace's read-only dir
 * beside the stamp it imports, the loader and the Nuxt layer (agent
 * preview-stamp.ts) and runs it on the runtime the command would have run
 * the toolchain on, with the plan in {@link PREVIEW_PLAN_ENV}. It listens
 * on the preview's port on the boundary's loopback, which the preview
 * bridge reaches; the daemon knows it serves once that port listens. A
 * start that fails ends it, its error its last words.
 */
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { reexportHotUpdate } from "@cawco/core/reexport-hot-update";
import { projectPackageFrom } from "../stage-host/project-package";
import { viteStamp } from "../stage-host/stamp-plugin";
import {
  type AstroPlan,
  type NuxtPlan,
  PREVIEW_PLAN_ENV,
  type PreviewPlan,
  type RsbuildPlan,
  type VitePlan,
} from "./plan";

/** Where the command would have run the toolchain from. */
const cwd = process.cwd();

/** The plan the daemon gave; undefined where this module is imported by a Nuxt layer's config outside a preview host. */
const given = process.env[PREVIEW_PLAN_ENV];
const plan: PreviewPlan | undefined = given ? JSON.parse(given) : undefined;

/** The project's own copy of `name`, as its toolchain loads it from where it runs. */
const projectPackage = (name: string, subpath = ".") =>
  projectPackageFrom(cwd, name, subpath);

/** Beside this file: the stamp's webpack loader, and the Nuxt layer whose config imports {@link cawcoStamp}. */
const LOADER = fileURLToPath(new URL("./loader.cjs", import.meta.url));
const NUXT_LAYER = fileURLToPath(new URL("./nuxt", import.meta.url));

/** The stamp's Vite plugin, for the stamp root the plan names. */
const stampOf = (stampRoot: string) =>
  viteStamp(stampRoot, projectPackage).plugin();

/**
 * @public The stamp's Vite plugin for a Nuxt preview's layer
 * (`nuxt/nuxt.config.mjs` beside this file, which imports it): its places
 * from the root the preview's plan names.
 */
export function cawcoStamp() {
  if (!plan) {
    throw new Error(
      `CawCo's Nuxt layer is loaded with no ${PREVIEW_PLAN_ENV}: it is a CawCo preview's alone.`
    );
  }
  return stampOf(plan.stampRoot);
}

/** What the project's Vite is to a preview host. */
interface Vite {
  createServer: (config: object) => Promise<{
    close: () => Promise<void>;
    listen: () => Promise<unknown>;
    printUrls: () => void;
  }>;
}

/** The project's Vite, by `createServer` with the options `vite [root]` gives it (vite/dist/node/cli.js) and the stamp. */
async function startVite(at: VitePlan & PreviewPlan): Promise<() => unknown> {
  const vite: Vite = await import(projectPackage("vite").href);
  const server = await vite.createServer({
    root: at.root,
    base: at.base,
    mode: at.mode,
    configFile: at.configFile,
    configLoader: at.configLoader,
    logLevel: at.logLevel,
    clearScreen: at.clearScreen,
    plugins: [stampOf(at.stampRoot), reexportHotUpdate()],
    server: {
      cors: at.cors,
      host: at.host,
      port: at.port,
      strictPort: true,
      open: false,
    },
    forceOptimizeDeps: at.force,
    ...(at.bundledDev ? { experimental: { bundledDev: true } } : {}),
  });
  await server.listen();
  server.printUrls();
  return () => server.close();
}

/** What the project's Astro is to a preview host: its programmatic `dev()` (docs.astro.build/en/reference/programmatic-reference/). */
interface Astro {
  dev: (config: object) => Promise<{ stop: () => Promise<void> }>;
}

/** The project's Astro, by `dev()` with the inline config `astro dev` makes of its flags (astro/dist/cli/flags.js) and the stamp. */
async function startAstro(at: AstroPlan & PreviewPlan): Promise<() => unknown> {
  const astro: Astro = await import(projectPackage("astro").href);
  const devServer = await astro.dev({
    root: at.root,
    configFile: at.configFile,
    mode: at.mode,
    logLevel: at.logLevel,
    force: at.force,
    site: at.site,
    base: at.base,
    server: {
      host: at.host,
      port: at.port,
      open: false,
      ...(at.allowedHosts ? { allowedHosts: at.allowedHosts } : {}),
    },
    vite: {
      plugins: [stampOf(at.stampRoot), reexportHotUpdate()],
      server: { strictPort: true },
    },
  });
  return () => devServer.stop();
}

/** What a preview host uses of an Rsbuild instance. */
interface RsbuildInstance {
  addPlugins: (plugins: object[]) => void;
  startDevServer: () => Promise<{ server: { close: () => Promise<void> } }>;
}

/** An Rspack config as the stamp's plugin adds its rule to it. */
interface RspackConfig {
  module?: { rules?: object[] };
}

/** What a preview host uses of the project's `@rsbuild/core`. */
interface Rsbuild {
  createRsbuild: (options: object) => Promise<RsbuildInstance>;
  loadConfig: (options: object) => Promise<{ content: RsbuildConfig }>;
}

const SCRIPT = /\.(?:jsx?|tsx)$/u;
const FOREIGN = /[\\/]node_modules[\\/]/u;

/** The stamp in Rsbuild: its webpack loader ahead of every other on the project's own script files, in development alone. */
const rsbuildStamp = (stampRoot: string) => ({
  name: "cawco:stamp",
  setup(api: {
    modifyRspackConfig: (
      modify: (config: RspackConfig, utils: { isDev: boolean }) => void
    ) => void;
  }) {
    api.modifyRspackConfig((config, { isDev }) => {
      if (!isDev) {
        return;
      }
      config.module ??= {};
      config.module.rules ??= [];
      config.module.rules.unshift({
        test: SCRIPT,
        exclude: FOREIGN,
        enforce: "pre",
        use: [{ loader: LOADER, options: { root: stampRoot } }],
      });
    });
  },
});

/** An Rsbuild config's sections, as the preview's options are set into them. */
type RsbuildConfig = Record<string, Record<string, unknown> | undefined> & {
  logLevel?: string;
  mode?: string;
  root?: string;
};

/** The config `rsbuild dev` makes of its options, over the project's own (@rsbuild/core dist `init`), and CawCo's port and host. */
function rsbuildOptionsSet(
  config: RsbuildConfig,
  at: RsbuildPlan & PreviewPlan,
  root: string
): void {
  config.dev ??= {};
  config.source ??= {};
  config.server ??= {};
  config.output ??= {};
  const { server, output } = config;
  if (at.base) {
    server.base = at.base;
  }
  if (at.root) {
    config.root = root;
  }
  if (at.mode) {
    config.mode = at.mode;
  }
  if (at.logLevel) {
    config.logLevel = at.logLevel;
  }
  Object.assign(server, {
    host: at.host,
    port: at.port,
    strictPort: true,
    open: false,
  });
  if (at.distPath !== undefined) {
    const { distPath } = output;
    output.distPath =
      distPath && typeof distPath === "object"
        ? { ...distPath, root: at.distPath }
        : { root: at.distPath };
  }
  if (at.sourceMap !== undefined) {
    output.sourceMap = at.sourceMap;
  }
}

/**
 * The project's Rsbuild, made as `rsbuild dev` makes it (@rsbuild/core
 * dist `init`): its config loaded by `loadConfig` with the CLI's options
 * set over it, its `.env` files loaded, and made again with the stamp when
 * its config moves (the `restart` the CLI gives it).
 */
async function startRsbuild(
  at: RsbuildPlan & PreviewPlan
): Promise<() => unknown> {
  const rsbuild: Rsbuild = await import(projectPackage("@rsbuild/core").href);
  process.env.NODE_ENV ||= "development";
  const root = at.root ? resolve(cwd, at.root) : cwd;
  let server: { close: () => Promise<void> } | undefined;
  const made = async (): Promise<RsbuildInstance> => {
    const instance = await rsbuild.createRsbuild({
      cwd: root,
      config: async () => {
        const result = await rsbuild.loadConfig({
          cwd: root,
          path: at.config,
          envMode: at.envMode,
          loader: at.configLoader,
          command: "dev",
        });
        rsbuildOptionsSet(result.content, at, root);
        return result;
      },
      environment: at.environment,
      loadEnv: at.env && {
        cwd: at.envDir ? resolve(root, at.envDir) : root,
        mode: at.envMode,
      },
      restart: async () => {
        ({ server } = await (await made()).startDevServer());
        return true;
      },
    });
    instance.addPlugins([rsbuildStamp(at.stampRoot)]);
    return instance;
  };
  ({ server } = await (await made()).startDevServer());
  return () => server?.close();
}

/**
 * The project's Nuxt, by its own CLI's `nuxt dev` (the bin the command
 * would have run) in this process, with the command's own arguments, the
 * preview's port and host, and CawCo's layer, whose config adds the stamp
 * (Nuxt's `--extends`). Nuxt's CLI ends itself on a signal.
 */
async function startNuxt(at: NuxtPlan & PreviewPlan): Promise<null> {
  process.argv = [
    process.execPath,
    at.bin,
    "dev",
    ...at.args,
    "--extends",
    NUXT_LAYER,
    "--port",
    String(at.port),
    "--host",
    at.host,
    "--strictPort",
  ];
  await import(pathToFileURL(at.bin).href);
  return null;
}

/** The toolchain the plan names, started: how it is ended, or null where it ends itself. */
function started(at: PreviewPlan): Promise<(() => unknown) | null> {
  switch (at.toolchain) {
    case "vite":
      return startVite(at);
    case "astro":
      return startAstro(at);
    case "rsbuild":
      return startRsbuild(at);
    case "nuxt":
      return startNuxt(at);
  }
}

if (plan && import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const close = await started(plan);
    if (close) {
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, () => {
          Promise.resolve(close()).finally(() => process.exit(0));
        });
      }
    }
  } catch (error) {
    console.error(
      `CawCo couldn't start the preview's ${plan.toolchain}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
    );
    process.exit(1);
  }
}
