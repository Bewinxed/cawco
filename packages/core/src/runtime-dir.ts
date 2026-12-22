/**
 * `XDG_RUNTIME_DIR` settled once for this process and every process it
 * starts, imported right after `no-huge-pages` by each of CawCo's own entry
 * points (the CLI's, the agent's, the hub's, sessiond's).
 *
 * Why: every socket CawCo keeps on Linux (the preview server's, sessiond's,
 * the hub's credential socket, the ssh tunnels') lives under
 * `$XDG_RUNTIME_DIR/cawco` when the variable is set and under `~/.cawco`
 * when it is not. systemd sets `XDG_RUNTIME_DIR=/run/user/<uid>` for every
 * service the user's own systemd instance runs (systemd.exec(5),
 * Environment Variables in Spawned Processes), so the services always put
 * them there. A shell reached through `su`, `sudo -u`, cron or a container's
 * `exec` has no login session and so no variable (pam_systemd(8) sets it),
 * and a `cawco` run from it looked in `~/.cawco` for sockets the services
 * had made under `/run/user/<uid>`: the installer waited out its whole
 * timeout for a preview server that was up.
 *
 * The directory is logind's, made when the user manager starts (lingering
 * keeps it), and is only taken when it exists and is this user's: with no
 * user manager running there is no service to agree with, and `~/.cawco`
 * stays the answer for a CawCo run by hand.
 */
import { statSync } from "node:fs";

if (
  process.platform === "linux" &&
  !process.env.XDG_RUNTIME_DIR &&
  process.getuid
) {
  const uid = process.getuid();
  const dir = `/run/user/${uid}`;
  const found = statSync(dir, { throwIfNoEntry: false });
  if (found?.isDirectory() && found.uid === uid) {
    process.env.XDG_RUNTIME_DIR = dir;
  }
}
