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
  ownUnstamped: (why: string) =>
    `It runs its own command, with no stamp: ${why} Tune places its elements at run time.`,

  // Why CawCo runs a command as written (`ownUnstamped`'s `why`).
  /** A Next with no dev hook the stamp goes in by. */
  nextWithoutHook: (major: number) =>
    `Next ${major} has no dev-server hook CawCo adds the stamp through (Next 15 and later have).`,
  /** The command uses the shell beyond words (an operator, an expansion, a redirect). */
  shell: (what: string, command: string) =>
    `\`${command}\` uses the shell's ${what}, so it may run more than its dev toolchain, and CawCo starting the toolchain alone would lose the rest.`,
  /** A script run that also runs its `pre`/`post` scripts. */
  lifecycle: (script: string, others: string) =>
    `Running \`${script}\` also runs ${others}, which CawCo starting its dev toolchain alone would lose.`,
  /** A script the command names that the package has none of. */
  noScript: (script: string, manifest: string) =>
    `${manifest} has no \`${script}\` script.`,
  /** A package manager's option that runs the script elsewhere (another package, a filter). */
  elsewhere: (option: string, command: string) =>
    `\`${command}\` runs it with ${option}, in another package or several, which CawCo doesn't follow.`,
  /** A command CawCo can't read as a script run or a dev toolchain's own. */
  notToolchain: (bin: string) =>
    `\`${bin}\` is not a dev toolchain CawCo starts (Vite, Astro, Nuxt or Rsbuild), so whatever else it runs would be lost.`,
  /** A command naming no program. */
  empty: "It names no program.",
  /** A bin the command runs that isn't installed. */
  notInstalled: (bin: string, dir: string) =>
    `\`${bin}\` isn't installed in ${dir} or above it.`,
  /** A toolchain command that starts no dev server. */
  notDev: (command: string) => `\`${command}\` starts no dev server.`,
  /** One of the toolchain's own options CawCo doesn't pass on. */
  option: (toolchain: string, option: string) =>
    `CawCo doesn't pass ${toolchain}'s \`${option}\` on.`,
  /** A positional argument the toolchain's dev command takes none of. */
  argument: (toolchain: string, argument: string) =>
    `${toolchain}'s dev command takes no argument \`${argument}\`.`,
  /** Scripts that call each other past the depth CawCo follows. */
  tooDeep: (depth: number) =>
    `Its scripts run one another more than ${depth} deep.`,
  /** A toolchain at a major whose API CawCo starts it by was not read. */
  version: (toolchain: string, read: string, installed: string) =>
    `CawCo starts ${toolchain} by its own API as read for ${read}, and this project runs ${toolchain} ${installed}.`,
  /** No runtime to run the toolchain on. */
  noRuntime:
    "Neither node nor bun is on the machine's PATH to run its dev toolchain on.",
};
