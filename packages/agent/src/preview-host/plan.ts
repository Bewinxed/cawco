/**
 * What a CawCo-started preview starts (preview-host/host.ts), as the daemon
 * read it from the preview's command (agent preview-start.ts): the
 * toolchain its command ends in, with each of the command's own options as
 * that toolchain's CLI would have passed them to its own API. The port and
 * host are CawCo's: the preview's port, on the boundary's loopback.
 */

/** The environment variable a preview host reads its plan from, as JSON. */
export const PREVIEW_PLAN_ENV = "CAWCO_PREVIEW_PLAN";

/** Vite's own `vite [root]` (`dev`, `serve`) options, as its CLI passes them to `createServer` (vite/dist/node/cli.js). */
export interface VitePlan {
  base?: string;
  bundledDev?: boolean;
  clearScreen?: boolean;
  configFile?: string;
  configLoader?: string;
  cors?: boolean;
  force?: boolean;
  logLevel?: string;
  mode?: string;
  root?: string;
  toolchain: "vite";
}

/** Astro's own `astro dev` options, as its CLI makes them an inline config (astro/dist/cli/flags.js `flagsToAstroInlineConfig`). */
export interface AstroPlan {
  allowedHosts?: string[] | true;
  base?: string;
  configFile?: string;
  force?: boolean;
  logLevel?: "debug" | "silent";
  mode?: string;
  root?: string;
  site?: string;
  toolchain: "astro";
}

/** Rsbuild's own `rsbuild dev` options, as its CLI reads them (@rsbuild/core dist `init`). */
export interface RsbuildPlan {
  base?: string;
  config?: string;
  configLoader?: string;
  distPath?: string;
  /** False for `--no-env`: no `.env` file loaded. */
  env: boolean;
  envDir?: string;
  environment: string[];
  envMode?: string;
  logLevel?: string;
  mode?: string;
  root?: string;
  sourceMap?: boolean;
  toolchain: "rsbuild";
}

/** Nuxt's own `nuxt dev`, run by its own CLI with the arguments the command gave it, the port and host taken out. */
export interface NuxtPlan {
  args: string[];
  /** Its CLI's bin, absolute: what the command would have run. */
  bin: string;
  toolchain: "nuxt";
}

/** What a preview host starts, and where. */
export type PreviewPlan = (VitePlan | AstroPlan | RsbuildPlan | NuxtPlan) & {
  /** The loopback address it listens on. */
  host: string;
  port: number;
  /** The root each stamp's place is from: the root Tune's stage names places from (agent stage.ts `servedFiles`). */
  stampRoot: string;
};
