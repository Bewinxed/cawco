import type { HarnessTool } from "./harness/kinds";

/** Optional machine tools. Reporting never installs or impersonates a tool. */
export interface MachineCapability {
  /** `public-address` only: the machine's global unicast addresses, outside private, link-local and CGNAT ranges. */
  addresses?: string[];
  available: boolean;
  /**
   * `workspace` only, on a machine with every program that still can't make a
   * workspace's view (agent boundary/host-needs.ts): `why`, the plain
   * sentence a refusal and the machine's row both say, and `said`, what the
   * refused program printed. `installCommand` holds the command that fixes
   * it, empty when there is none.
   */
  blocked?: { said: string; why: string };
  id:
    | "git"
    | HarnessTool
    | "node"
    | "browser"
    | "office-tools"
    | "container-runtime"
    | "passkey-relay"
    | "public-address"
    | "service-manager"
    | "workspace";
  /**
   * What installs it here. Empty when nothing may: a copy came some way
   * CawCo has no method for, and another would be a second copy (`reason`
   * says so).
   */
  installCommand: string;
  /** `container-runtime` only: what the runtime forwards to the browser's media port. Short of `udp+tcp`, `reason` says how to get both. */
  media?: MediaPath;
  /**
   * `workspace` only: each tool a delegate's workspace needs that the
   * machine lacks (core workspace-needs.ts). While it is not empty the
   * machine refuses every delegate before anything starts, in `reason`'s
   * words, and `installCommand` installs them all.
   */
  missing?: WorkspaceTool[];
  /**
   * `public-address` only, on a machine with none of its own: the public
   * address its router maps it to, as a STUN binding answered it, and its
   * address on the router's network (core stream-relay.ts `STUN_SERVER`).
   */
  nat?: { address: string; lan: string };
  path?: string;
  reason?: string;
  version?: string;
}
/** A tool a delegate's workspace needs, as a machine that lacks it reports it. */
export interface WorkspaceTool {
  /** The command it is looked for by. */
  command: string;
  /** Every folder it was looked for in that is there, each once, in the order searched, `:`-joined as a PATH is. */
  lookedIn: string;
  /** What needs it: the walls every workspace runs in, or the git checkout a workspace is. */
  need: "walls" | "checkout";
  /** The package that ships it, as the install command names it. */
  package: string;
}
/**
 * What a container runtime forwards from the host to a browser's media
 * port: UDP and TCP, TCP alone, or nothing (a screen then reaches the
 * browser only through a stream relay).
 */
export type MediaPath = "udp+tcp" | "tcp" | "none";
/**
 * A {@link MachineCapabilities} in its machine's own words: each item's id,
 * its media path and its missing tools' needs the string the machine sent,
 * which may be one this build does not know (a newer agent's). What a
 * machine's report beat carries; the hub keeps it as
 * {@link KeptMachineCapabilities}.
 */
export interface NamedMachineCapabilities {
  at: number;
  /** The machine's processor cores; absent from an agent that does not say. */
  cores?: number;
  items: (Omit<MachineCapability, "id" | "media" | "missing"> & {
    id: string;
    media?: string;
    missing?: (Omit<WorkspaceTool, "need"> & { need: string })[];
  })[];
  /** The machine's memory in GiB, rounded; absent from an agent that does not say. */
  memoryGib?: number;
  platform: string;
}

/**
 * What the hub keeps of a machine's report (`agents.machine_capabilities`):
 * a {@link NamedMachineCapabilities} without its `platform`, which is the
 * first part of the machine's `os` (fleet.ts `machinePlatform`). Read into a
 * {@link MachineCapabilities} (hub db machines.ts `capabilitiesOf`): an
 * item, a media path or a missing tool this build does not know is left out.
 */
export type KeptMachineCapabilities = Omit<
  NamedMachineCapabilities,
  "platform"
>;

export interface MachineCapabilities {
  at: number;
  /** Its processor cores, which work that wants a powerful machine is placed by. */
  cores?: number;
  items: MachineCapability[];
  /** Its memory in GiB, rounded. */
  memoryGib?: number;
  platform: string;
}

/** What the machine can run, probed now (agent capabilities.ts `probeCapabilities`): no args, answers its {@link MachineCapabilities}. Machine-scoped. */
export const PROBE_CAPABILITIES = "probeCapabilities";
