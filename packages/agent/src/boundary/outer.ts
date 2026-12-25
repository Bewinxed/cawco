/**
 * What holds this daemon's boundaries: walls it puts up itself, or, for a
 * daemon that runs inside a workspace's boundary, the walls around it.
 */

import { nestedSeatbeltRefusal } from "@cawco/core/boundary-nesting";
import { outerWorkspace } from "@cawco/core/outer-workspace";

/**
 * What a boundary's runner runs within: a sandbox bwrap makes for it (Linux),
 * a Seatbelt profile (macOS), or, `outer`, nothing of its own, as this daemon
 * is itself in a workspace's boundary, which holds everything it starts
 * (core outer-workspace.ts, where it is proven; a daemon on a host never is).
 * An `outer` boundary's workspaces are not kept apart from each other or from
 * the daemon, and their servers listen on the one loopback they share.
 */
type Walls = "bwrap" | "outer" | "seatbelt";

let stood: Walls | undefined;

/** THE ONE READING of it: whatever makes, enters, reads or ends a boundary asks here, never the platform. */
export const walls = (): Walls => {
  if (!stood) {
    const outer = outerWorkspace();
    if (outer) {
      console.info(
        `[boundary] this daemon runs inside workspace ${outer}'s boundary, where no other can be made: what its own workspaces run is held by that one, with no walls between them`
      );
    }
    const own = process.platform === "darwin" ? "seatbelt" : "bwrap";
    stood = outer ? "outer" : own;
  }
  return stood;
};

/**
 * macOS: why this process can start no boundary of its own, asked once: a
 * process under a Seatbelt profile stays under it for its whole life, and
 * one under none never gains one. Asked before anything of a boundary is
 * made, so the person reads why, not the EPERM the profile it runs under
 * answers a write into the socket root with (`linkWorkspaceTmp`).
 */
let seatbeltNested: { reason: string | undefined } | undefined;

export const nestedSeatbelt = (): string | undefined => {
  seatbeltNested ??= { reason: nestedSeatbeltRefusal() };
  return seatbeltNested.reason;
};
