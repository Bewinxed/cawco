/**
 * The line a Linux workspace's view is made by: the distro's bwrap over the
 * whole host, running `command` in the namespaces it makes (layer.ts, the
 * view). A workspace's own start runs it, and so does whatever asks whether
 * this machine can make one, so the two are one line.
 */
import { systemProgram } from "@cawco/core/workspace-needs";

export const viewLaunch = (command: readonly string[]): string[] => [
  systemProgram("bwrap"),
  "--dev-bind",
  "/",
  "/",
  "--",
  ...command,
];
