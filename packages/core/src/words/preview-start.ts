import { tuneUnstampedWords as tune } from "./tune";

/** Why a preview's server runs with no stamp: `told` to the agent that made the preview, `shown` to the person in Tune's panel (words/tune.ts `unstamped`). */
export interface Unstamped {
  shown: string;
  told: string;
}

/**
 * How a preview's server was started, for Tune's stamp (agent
 * preview-start.ts): said with its state to the agent that made the preview
 * (`artifact_create`, `artifact_read`), and so to the person it tells.
 * `toolchain` is a toolchain's own name (Vite, Astro, Nuxt, Rsbuild, Next).
 */
export const previewStartWords = {
  /** CawCo started the toolchain itself, by its own API, with the stamp added in memory. */
  startedByCawco: (toolchain: string, command: string) =>
    `CawCo started its ${toolchain} itself, as \`${command}\` starts it, with Tune's stamp on every element.`,
  /** Its own command, stamped through Next's own hook in its environment. */
  ownStampedByNext: (major: number, hook: string) =>
    `It runs its own command; Next ${major} stamps every element through ${hook}.`,
  /** Its own command; Svelte's compiler places every element itself. */
  ownSvelte:
    "It runs its own command; Svelte places every element itself, so it needs no stamp.",
  /** Its own command, with no stamp: why CawCo did not start it. Tune places its elements at run time. */
  ownUnstamped: (why: Unstamped) =>
    `It runs its own command, with no stamp: ${why.told} Tune places its elements at run time.`,

  // Why CawCo runs a command as written (`ownUnstamped`'s `why`).
  /** A Next with no dev hook the stamp goes in by. */
  nextWithoutHook: (major: number): Unstamped => ({
    told: `Next ${major} has no dev-server hook CawCo adds the stamp through (Next 15 and later have).`,
    shown: tune.nextWithoutHook(major),
  }),
  /** The command uses the shell beyond words (an operator, an expansion, a redirect). */
  shell: (what: string, command: string): Unstamped => ({
    told: `\`${command}\` uses the shell's ${what}, so it may run more than its dev toolchain, and CawCo starting the toolchain alone would lose the rest.`,
    shown: tune.moreThanServer(command),
  }),
  /** A script run that also runs its `pre`/`post` scripts. */
  lifecycle: (script: string, others: string): Unstamped => ({
    told: `Running \`${script}\` also runs ${others}, which CawCo starting its dev toolchain alone would lose.`,
    shown: tune.lifecycle(script, others),
  }),
  /** A script the command names that the package has none of. */
  noScript: (script: string, manifest: string): Unstamped => ({
    told: `${manifest} has no \`${script}\` script.`,
    shown: tune.noScript(script, manifest),
  }),
  /** A package manager's option that runs the script elsewhere (another package, a filter). */
  elsewhere: (option: string, command: string): Unstamped => ({
    told: `\`${command}\` runs it with ${option}, in another package or several, which CawCo doesn't follow.`,
    shown: tune.elsewhere(command),
  }),
  /** A command CawCo can't read as a script run or a dev toolchain's own. */
  notToolchain: (bin: string): Unstamped => ({
    told: `\`${bin}\` is not a dev toolchain CawCo starts (Vite, Astro, Nuxt or Rsbuild), so whatever else it runs would be lost.`,
    shown: tune.moreThanServer(bin),
  }),
  /** A command naming no program. */
  empty: {
    told: "It names no program.",
    shown: tune.noCommand,
  } satisfies Unstamped,
  /** A bin the command runs that isn't installed. */
  notInstalled: (bin: string, dir: string): Unstamped => ({
    told: `\`${bin}\` isn't installed in ${dir} or above it.`,
    shown: tune.notInstalled(bin),
  }),
  /** A toolchain command that starts no dev server. */
  notDev: (command: string): Unstamped => ({
    told: `\`${command}\` starts no dev server.`,
    shown: tune.notDev(command),
  }),
  /** One of the toolchain's own options CawCo doesn't pass on. */
  option: (toolchain: string, option: string): Unstamped => ({
    told: `CawCo doesn't pass ${toolchain}'s \`${option}\` on.`,
    shown: tune.option(toolchain, option),
  }),
  /** A positional argument the toolchain's dev command takes none of. */
  argument: (toolchain: string, argument: string): Unstamped => ({
    told: `${toolchain}'s dev command takes no argument \`${argument}\`.`,
    shown: tune.argument(toolchain, argument),
  }),
  /** Scripts that call each other past the depth CawCo follows. */
  tooDeep: (depth: number): Unstamped => ({
    told: `Its scripts run one another more than ${depth} deep.`,
    shown: tune.tooDeep,
  }),
  /** A toolchain at a major whose API CawCo starts it by was not read. */
  version: (toolchain: string, read: string, installed: string): Unstamped => ({
    told: `CawCo starts ${toolchain} by its own API as read for ${read}, and this project runs ${toolchain} ${installed}.`,
    shown: tune.version(toolchain, read, installed),
  }),
  /** No runtime to run the toolchain on. */
  noRuntime: {
    told: "Neither node nor bun is on the machine's PATH to run its dev toolchain on.",
    shown: tune.noRuntime,
  } satisfies Unstamped,
  /** The command's files couldn't be read: the error's own words. */
  unread: (error: string): Unstamped => ({
    told: error,
    shown: tune.unread(error),
  }),
};
