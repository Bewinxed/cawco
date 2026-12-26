/**
 * The JavaScript package managers and lockfiles a checkout installs with: a
 * place's stage clone installs by its project's own manager (agent
 * stage-install.ts). A workspace's cut installs nothing: its delegate runs
 * its project's install.
 */

/** The JavaScript package managers a checkout installs with, each named by its lockfile ({@link LOCKFILES}) or its `packageManager`. */
export const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

/** The lockfiles a checkout installs from, most specific first. */
export const LOCKFILES = [
  "bun.lock",
  "bun.lockb",
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
] as const;

/**
 * The settings each manager's install reads from the folder it installs in,
 * beside the lockfile and the manifests: which packages it links and how it
 * lays them out, which no lockfile says. pnpm's `.pnpmfile` is none of them:
 * it is code, and `pnpm-lock.yaml` holds its checksum.
 */
export const INSTALL_SETTINGS: Readonly<
  Record<PackageManager, readonly string[]>
> = {
  npm: [".npmrc"],
  pnpm: ["pnpm-workspace.yaml", ".npmrc"],
  yarn: [".yarnrc.yml", ".yarnrc", ".npmrc"],
  bun: ["bunfig.toml", ".npmrc"],
};
