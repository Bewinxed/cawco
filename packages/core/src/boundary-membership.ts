/** The names a macOS boundary answers to: written into its profile (agent boundary-policy.ts) and asked of the kernel. */

/**
 * THE NAMES A macOS BOUNDARY'S PROCESSES ARE KNOWN BY. macOS keeps no tree
 * of a sandbox's processes and no namespace around them, and withholds the
 * environment of every Apple platform binary (xnu kern_sysctl.c
 * `sysctl_procargsx` reads it only when the "target process is not
 * cs_restricted", SIP is off or the caller holds
 * `com.apple.private.read-environment-variables`), so a `setsid`,
 * double-forked `/bin/sleep` that launchd adopted carried no marker anyone
 * could read. What every process of a boundary does carry, through fork,
 * exec, `setsid`, a double fork and adoption by launchd, whatever its binary
 * and environment, is the Seatbelt profile its runner started under: the
 * kernel holds it with the process, and none inside can leave or replace it
 * ("sandbox-exec: sandbox_apply: Operation not permitted", measured inside
 * one). Each profile therefore lets its processes look up two Mach service
 * names nobody registers, its workspace's and its generation's, and refuses
 * every other name under {@link MEMBERSHIP_PREFIX}; the agent asks the
 * kernel which profile allows which (process-identity.ts
 * `seatbeltLetsLookUp`, Seatbelt's `sandbox_check`). A process answers to a
 * boundary's name when its profile allows that name and refuses the bare
 * prefix: an unsandboxed process and a permissive foreign sandbox allow the
 * prefix, any other foreign sandbox refuses the name. Measured on the Mac
 * (2026-10-20): each sandbox's escaped `/bin/sleep`, its parent launchd and
 * its environment unreadable, answered to its own name alone; a second
 * sandbox with a byte-identical profile answered to the same name; of 380
 * other sandboxed processes of the user, the only ones that answered were
 * those two sandboxes' own runners and the `sleep` each was polling with.
 * It reads all 803 processes of the Mac in 3.6 ms.
 */
export const MEMBERSHIP_PREFIX = "dev.cawco.boundary.";

/** The name workspace `id`'s boundaries answer to, or, given `gen`, that generation's alone ({@link MEMBERSHIP_PREFIX}). */
export const membershipName = (id: string, gen?: string): string =>
  gen === undefined
    ? `${MEMBERSHIP_PREFIX}${id}`
    : `${MEMBERSHIP_PREFIX}${id}/${gen}`;
