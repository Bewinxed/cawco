import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { basename, join } from "node:path";
/**
 * The network links another device can reach this machine on: the only ones
 * whose addresses this machine offers anyone. The hub's Connect a machine
 * list and its `.local` name (hub join.ts, lan-interfaces.ts), the address
 * `cawco open` prints, and the addresses a remote browser's screen is told
 * to reach (agent media-forwarding.ts), all start from these. Read from what
 * the OS reports about each link, never from its name.
 *
 * On Linux the kernel's own report (sysfs-class-net(5), `/sys/class/net`,
 * and proc_net(5)'s route tables), which every Linux has and no package
 * needs to be installed for. A link is kept by what leaves the machine:
 *
 * - Loopback is out.
 * - A port of a bridge, or a member of a bond, is out: its frames are its
 *   master's, and so are the addresses that answer for them.
 * - A link a default route leaves by is in: it is how this machine reaches
 *   anyone, and so how anyone reaches it. A machine that is itself a
 *   container (LXC, Podman, Docker) reaches its network by one end of a
 *   veth, with no hardware behind it.
 * - A bridge is in when one of its ports leaves through hardware (libvirt's
 *   `br0` over the NIC), and out when every port leads to a guest on this
 *   machine or it has none: Podman's and Docker's networks, libvirt's
 *   `virbr0` (Docker: "Bridge networks apply to containers running on the
 *   same Docker daemon host",
 *   https://docs.docker.com/engine/network/drivers/bridge/).
 * - A link that carries no Ethernet frames (a tun, WireGuard, PPP, an IP
 *   tunnel) is in: a VPN, and other devices on the tailnet reach the
 *   machine on it.
 * - Any other Ethernet link is in when its frames leave through hardware:
 *   a device sits behind it (a PCI or USB NIC, Wi-Fi, a VM's virtio or
 *   Hyper-V adapter), it is a bond with such a member, or a VLAN or macvlan
 *   over such a link. The host's end of a container's veth, a VM's tap and
 *   a dummy have none.
 *
 * On macOS the same rule reads the bridge's `member:` lines against the
 * Mac's hardware ports (`networksetup -listallhardwareports`): the
 * Thunderbolt Bridge has some, a VM's `bridge100` has none.
 */

/** A link, with its flags as the OS reports them (`MULTICAST`, `POINTOPOINT`). */
export interface ReachableLink {
  flags: string[];
  name: string;
}

/** macOS: a link as `ifconfig -a` reports it. */
interface DarwinLink extends ReachableLink {
  /** `bridge` for a bridge. */
  kind?: string;
  /** The bridge this link is a member of. */
  master?: string;
}

/** A link's flags (`<linux/if.h>`), by the names the callers read. */
const IFF: readonly (readonly [string, number])[] = [
  ["UP", 0x1],
  ["BROADCAST", 0x2],
  ["LOOPBACK", 0x8],
  ["POINTOPOINT", 0x10],
  ["MULTICAST", 0x10_00],
];
/** `ARPHRD_ETHER` (`<linux/if_arp.h>`): a link that carries Ethernet frames (a NIC, Wi-Fi, a veth, a tap, a bridge, a bond). */
const ARPHRD_ETHER = 1;
/** Links that carry another link's frames, which leave the machine when that link's do. */
const OVER_A_LINK = new Set(["vlan", "macvlan", "ipvlan"]);
/** `RTF_UP` and `RTF_REJECT` (`<linux/route.h>`). */
const RTF_UP = 0x1;
const RTF_REJECT = 0x2_00;

/** Where the kernel shows each link (sysfs-class-net(5)). */
const NET = "/sys/class/net";
const DEVTYPE = /^DEVTYPE=(.+)$/mu;
const SPACE = /\s+/u;
const ANY_V6 = /^0{32}$/u;

/** Whether `bit` is set in `set`: a bit set as the kernel prints it. */
// biome-ignore lint/suspicious/noBitwiseOperators: the kernel prints a link's and a route's flags as one bit set
const holds = (set: number, bit: number): boolean => (set & bit) !== 0;

/** A link as sysfs shows it. */
interface SysLink extends ReachableLink {
  /** Its uevent's DEVTYPE: bridge, bond, vlan, wlan… */
  devtype?: string;
  /** A device (a PCI, USB, virtio or VMBus NIC) sits behind it. */
  hardware: boolean;
  ifindex: number;
  /** The link whose frames it carries (a VLAN's, a macvlan's): its `iflink`. */
  lower?: number;
  /** The bridge or bond it is a port of. */
  master?: string;
  /** A port of a bridge, or a member of a bond. */
  port: boolean;
  /** Its `ARPHRD_*` type. */
  type: number;
}

/** A sysfs or procfs file's text, or nothing where the kernel has none. */
const read = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    // A file this link has none of (a master, a device), or a kernel with no such table.
    return undefined;
  }
};

/** The link a symlink names: its last segment, or nothing with no link. */
const linked = (path: string): string | undefined => {
  try {
    return basename(readlinkSync(path));
  } catch {
    // No such link: a link with no master.
    return undefined;
  }
};

const sysLink = (name: string): SysLink => {
  const at = (file: string) => join(NET, name, file);
  const flags = Number.parseInt(read(at("flags")) ?? "0", 16);
  const devtype = DEVTYPE.exec(read(at("uevent")) ?? "")?.[1];
  return {
    name,
    flags: IFF.filter(([, bit]) => holds(flags, bit)).map(([flag]) => flag),
    type: Number(read(at("type"))),
    hardware: existsSync(at("device")),
    devtype,
    port: existsSync(at("brport")) || existsSync(at("bonding_slave")),
    master: linked(at("master")),
    lower:
      devtype && OVER_A_LINK.has(devtype)
        ? Number(read(at("iflink")))
        : undefined,
    ifindex: Number(read(at("ifindex"))),
  };
};

/** `/proc/net/route`'s default routes: each leaving link and its metric. */
const defaultRoutesV4 = (): { dev: string; metric: number }[] =>
  (read("/proc/net/route") ?? "")
    .split("\n")
    .slice(1)
    .flatMap((line) => {
      const [dev, destination, , flags, , , metric, mask] = line.split(SPACE);
      return dev &&
        destination === "00000000" &&
        mask === "00000000" &&
        holds(Number.parseInt(flags ?? "0", 16), RTF_UP)
        ? [{ dev, metric: Number(metric) }]
        : [];
    });

/** `/proc/net/ipv6_route`'s default routes; a rejecting one (`unreachable default` on lo) leaves by nothing. */
const defaultRoutesV6 = (): { dev: string; metric: number }[] =>
  (read("/proc/net/ipv6_route") ?? "").split("\n").flatMap((line) => {
    const [destination, prefix, , , , metric, , , flags, dev] =
      line.split(SPACE);
    const set = Number.parseInt(flags ?? "0", 16);
    return dev &&
      ANY_V6.test(destination ?? "") &&
      prefix === "00" &&
      holds(set, RTF_UP) &&
      !holds(set, RTF_REJECT)
      ? [{ dev, metric: Number.parseInt(metric ?? "0", 16) }]
      : [];
  });

/**
 * Linux: the links the default routes leave by, IPv4's before IPv6's, each
 * by its lowest metric: the kernel's own route tables (proc_net(5)).
 */
export const defaultRouteLinks = (): string[] => {
  const byMetric = (
    routes: { dev: string; metric: number }[]
  ): { dev: string; metric: number }[] =>
    routes.toSorted((a, b) => a.metric - b.metric);
  return [
    ...new Set(
      [...byMetric(defaultRoutesV4()), ...byMetric(defaultRoutesV6())].map(
        (route) => route.dev
      )
    ),
  ];
};

/** Whether `link`'s frames leave this machine through hardware. */
const leaves = (
  link: SysLink,
  links: readonly SysLink[],
  seen: ReadonlySet<string> = new Set()
): boolean => {
  if (link.hardware) {
    return true;
  }
  if (seen.has(link.name)) {
    return false;
  }
  const next = new Set([...seen, link.name]);
  if (link.devtype === "bond") {
    return links.some(
      (member) =>
        member.master === link.name &&
        member.port &&
        leaves(member, links, next)
    );
  }
  const lower =
    link.lower === undefined
      ? undefined
      : links.find((other) => other.ifindex === link.lower);
  return lower !== undefined && leaves(lower, links, next);
};

/** Linux: every link in this network namespace, kept by the rule above. */
const linuxLinks = (): ReachableLink[] => {
  const links = readdirSync(NET).map(sysLink);
  const routed = new Set(defaultRouteLinks());
  return links
    .filter((link) => {
      if (link.flags.includes("LOOPBACK") || link.port) {
        return false;
      }
      if (routed.has(link.name)) {
        return true;
      }
      if (link.devtype === "bridge") {
        return links.some(
          (port) =>
            port.master === link.name && port.port && leaves(port, links)
        );
      }
      return link.type !== ARPHRD_ETHER || leaves(link, links);
    })
    .map(({ name, flags }) => ({ name, flags }));
};

/** `argv`'s output; a failure names the command and what it said, where Bun's own says only its exit code. */
const report = async (argv: string[]): Promise<string> => {
  const ran = await Bun.$`${argv}`.quiet().nothrow();
  if (ran.exitCode !== 0) {
    throw new Error(
      `\`${argv.join(" ")}\` failed: ${ran.stderr.toString().trim() || `exit ${ran.exitCode}`}`
    );
  }
  return ran.stdout.toString();
};

/** `networksetup -listallhardwareports`: a hardware port's interface. */
const HARDWARE_PORT = /^Device: (\S+)$/gmu;
/** `ifconfig -a`: an interface's first line, its name and flags. */
const IFCONFIG_HEAD = /^(\S+): flags=\w+<([^>]*)>/u;
/** `ifconfig -a`: a bridge's member. */
const IFCONFIG_MEMBER = /^\s+member: (\S+)/u;

/** macOS: `ifconfig -a`'s flags and bridge members, and the Mac's hardware ports. */
const darwinLinks = async (): Promise<ReachableLink[]> => {
  const [ifconfig, ports] = await Promise.all([
    report(["ifconfig", "-a"]),
    report(["networksetup", "-listallhardwareports"]),
  ]);
  const hardware = new Set(
    [...ports.matchAll(HARDWARE_PORT)].map((match) => match[1])
  );
  const links: DarwinLink[] = [];
  let block: DarwinLink | undefined;
  for (const line of ifconfig.split("\n")) {
    const head = IFCONFIG_HEAD.exec(line);
    if (head?.[1]) {
      block = { name: head[1], flags: (head[2] ?? "").split(",") };
      links.push(block);
      continue;
    }
    const member = IFCONFIG_MEMBER.exec(line);
    const bridge = block;
    if (member?.[1] && bridge) {
      bridge.kind = "bridge";
      links.push({ name: member[1], flags: [], master: bridge.name });
    }
  }
  // A member's own block comes before or after its bridge's: merge by name.
  const byName = new Map<string, DarwinLink>();
  for (const link of links) {
    const known = byName.get(link.name);
    byName.set(link.name, {
      name: link.name,
      flags: link.flags.length > 0 ? link.flags : (known?.flags ?? []),
      master: link.master ?? known?.master,
      kind: link.kind ?? known?.kind,
    });
  }
  const merged = [...byName.values()];
  return merged
    .filter((link) => {
      if (link.flags.includes("LOOPBACK") || link.master) {
        return false;
      }
      return (
        link.kind !== "bridge" ||
        merged.some(
          (port) => port.master === link.name && hardware.has(port.name)
        )
      );
    })
    .map(({ name, flags }) => ({ name, flags }));
};

/**
 * The links another device can reach this machine on. Throws when the OS's
 * report can't be read, and on a platform there is no reader for.
 */
export const reachableLinks = (): Promise<ReachableLink[]> => {
  if (process.platform === "linux") {
    return Promise.try(linuxLinks);
  }
  if (process.platform === "darwin") {
    return darwinLinks();
  }
  return Promise.reject(
    new Error(`no reader for ${process.platform}'s network interfaces`)
  );
};
