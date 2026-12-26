/** The words a stage says of the install its project needs before it serves (agent stage-install.ts). */
export const stageInstallWords = {
  /** `manager` exited 0 and left `where` without its packages, and the server then never came up. */
  nothingInstalled: (manager: string, where: string, command: string) =>
    `${manager} finished, but ${where} has no node_modules. Run \`${command}\` there to see why.`,
};
