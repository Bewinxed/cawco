/**
 * Whether the person is at this computer's own screen, and opening a page on
 * it. `localhost` is of use to them only there: over SSH, or on a machine
 * with no screen, the browser they have is on another computer.
 */
import { isIP } from "node:net";
import { platform } from "node:os";
import { isLoopbackHost } from "@cawco/core/hub-listens";
import { plainAddress } from "@cawco/core/public-address";

/** Whether this command runs in an SSH session: sshd sets all three (sshd(8), ENVIRONMENT of ssh(1)). */
const overSsh = (): boolean =>
  Boolean(
    process.env.SSH_CONNECTION ?? process.env.SSH_CLIENT ?? process.env.SSH_TTY
  );

/** Whether this command runs where a browser opens in front of the person: a desktop session of this computer's, never one over SSH, X forwarding included. */
export const hasScreen = (): boolean =>
  !overSsh() &&
  (platform() === "darwin" ||
    Boolean(process.env.WAYLAND_DISPLAY ?? process.env.DISPLAY));

/**
 * The address the person's SSH reached this machine at: the one they can
 * reach it at again (ssh(1): SSH_CONNECTION "contains four space-separated
 * values: client IP address, client port number, server IP address, and
 * server port number"). Undefined with none, over IPv6, which the dashboard
 * does not listen on, and through a forward that ends on loopback.
 */
export const sshAddress = (): string | undefined => {
  const server = process.env.SSH_CONNECTION?.split(" ")[2];
  const address = server ? plainAddress(server) : "";
  return isIP(address) === 4 && !isLoopbackHost(address) ? address : undefined;
};

/**
 * Opens `url` in the person's browser: whether its opener started. It is let
 * go in a session of its own, since on some desktops the opener is the
 * browser itself, which would end with this terminal.
 */
export const openPage = (url: string): boolean => {
  const opener = Bun.which(platform() === "darwin" ? "open" : "xdg-open");
  if (!opener) {
    return false;
  }
  try {
    Bun.spawn([opener, url], {
      detached: true,
      env: process.env,
      stdio: ["ignore", "ignore", "ignore"],
    }).unref();
    return true;
  } catch {
    return false;
  }
};
