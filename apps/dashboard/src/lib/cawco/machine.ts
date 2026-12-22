/** How a machine names itself vs. how the rail should say it out loud. */

import type { HarnessKind } from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { machineLabel } from "@cawco/core/machine-names";
import type { AgentRow } from "@cawco/core/protocol";
import { configurePage } from "@cawco/core/words/configure";
import { machineWords } from "@cawco/core/words/machine";

/**
 * Splits the daemon's `platform-arch` fingerprint into something readable.
 * The platform is Node's `process.platform`, so it is a fixed vocabulary.
 * Words only — the mark for the same fingerprint is `OsMark`, and one machine
 * is named the same way everywhere.
 */
export function machineOs(os: string) {
  const [platform = "", arch = ""] = os.trim().toLowerCase().split("-");

  switch (platform) {
    case "darwin":
      return { label: "macOS", arch };
    case "linux":
      return { label: "Linux", arch };
    case "win32":
    case "windows":
      return { label: "Windows", arch };
    default:
      return { label: "Unknown", arch };
  }
}

/**
 * Why a machine cannot start a session, in the words the person looking at the
 * rail needs — which is the remedy, on which machine, and for the macOS case why
 * its existing login does not reach its agent. pi's and OpenCode's are their
 * reports' own words (`authReason`): pi's sign-in check failed, OpenCode's server refusing
 * to start; then OpenCode's own sign-ins their providers refused, each with
 * its fix (`signInFaults`, core `opencodeSignInFaultWords`). Claude's report
 * says its own words when it is installed and too old to start a session on
 * (the agent's version floor), ahead of its sign-in. Undefined when there is
 * nothing to say.
 */
export function signInWarning(
  machine: Pick<AgentRow, "auth" | "harnesses" | "hostname">,
  harness: HarnessKind = "claude"
): string | undefined {
  const report = machine.harnesses?.find((one) => one.harness === harness);
  if (traitsOf(harness).accountDir && report?.installed && report.authReason) {
    return report.authReason;
  }
  if (!traitsOf(harness).accountDir) {
    const said = [
      report?.authReason,
      ...(report?.signInFaults ?? []).map((fault) => fault.words),
    ].filter(Boolean);
    return said.length > 0 ? said.join(" ") : undefined;
  }
  switch (machine.auth) {
    case "unreadable-credentials":
      return `${machineLabel(machine.hostname)} has Claude Code credentials it cannot read: they are in the login keychain, and its agent is running outside the desktop session. On that machine, run \`cawco service install\` (a LaunchAgent can read the keychain), or use ${machineWords.unlockKeychain} in its menu.`;
    case "unauthenticated":
      return `No Claude account is signed in on ${machineLabel(machine.hostname)}, so sessions there will answer "Not logged in". Add one in ${configurePage("accounts")} and sign it in there.`;
    case "authenticated":
    case "unknown":
      return undefined;
  }
}
