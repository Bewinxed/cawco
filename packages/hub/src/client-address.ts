/**
 * Where a request or a socket came from: the one reading of it, for every
 * route. It names a device to the person and ties a browser to its machine
 * (notifications.ts `machineAt`); no right is granted by it.
 */
import { networkInterfaces } from "node:os";
import {
  CLIENT_ADDRESS_HEADER,
  DASHBOARD_RELAY_HEADER,
  dashboardRelayToken,
} from "@cawco/core/dashboard-relay";
import { isLoopbackHost } from "@cawco/core/hub-listens";
import { sameMac } from "@cawco/core/machine-key";
import { isPublicAddress, plainAddress } from "@cawco/core/public-address";
import { hubSecrets } from "./secret-box";
import { SSH_FORWARD_HEADER, viaSshForward } from "./ssh-door";

/** A header reader: a Request's, or a socket's plain record. */
export type HeaderReader = (name: string) => string | null | undefined;

/** The address a request's connection came from, as Bun's server read it. */
export const addressOf = (
  server: {
    requestIP: (request: Request) => { address: string } | null;
  } | null,
  request: Request
): string | null => server?.requestIP(request)?.address ?? null;

/** Whether `address` is the hub's own computer: its loopback, or an address one of its interfaces holds. */
export const isOwnAddress = (address: string): boolean => {
  const plain = plainAddress(address);
  return (
    isLoopbackHost(plain) ||
    Object.values(networkInterfaces()).some((faces) =>
      faces?.some((face) => plainAddress(face.address) === plain)
    )
  );
};

let relayToken: string | undefined;

/** Whether a request carries the dashboard's server's proof (core dashboard-relay.ts). */
const fromDashboard = (header: HeaderReader): boolean => {
  const said = header(DASHBOARD_RELAY_HEADER);
  if (!said) {
    return false;
  }
  relayToken ??= dashboardRelayToken(hubSecrets().derive);
  return sameMac(relayToken, said);
};

/**
 * What a proxy in front says the browser asked from: Cloudflare's word,
 * which is a public address and never this computer's, else the last
 * forwarded hop that is no loopback. Each proxy adds the address it was
 * reached from at the end, so what a client wrote there itself comes before
 * it, and a proxy handing on to another on one computer adds a loopback.
 */
const forwardedFrom = (header: HeaderReader): string | undefined => {
  const cloudflare = header("cf-connecting-ip")?.trim();
  if (cloudflare && isPublicAddress(cloudflare) && !isOwnAddress(cloudflare)) {
    return cloudflare;
  }
  return header("x-forwarded-for")
    ?.split(",")
    .map((hop) => hop.trim())
    .findLast((hop) => hop !== "" && !isLoopbackHost(hop));
};

/**
 * The address a request came from, in three steps:
 *
 * 1. `address`, the connection's own; on one from this computer that the
 *    dashboard's server or the SSH door proves it relayed, the one it names.
 * 2. What a proxy in front of that says ({@link forwardedFrom}). The hub's
 *    own HTTPS listener and SSH door are such proxies to the dashboard.
 * 3. A forwarded address of this computer's counts only on a connection from
 *    this computer. Anyone can write the header, so from any other address
 *    it is not believed, and the connection's own stands.
 */
export const clientAddressOf = (
  header: HeaderReader,
  address: string | null
): string | null => {
  let from = address;
  if (address !== null && isLoopbackHost(address)) {
    if (viaSshForward(header(SSH_FORWARD_HEADER))) {
      return header(CLIENT_ADDRESS_HEADER) ?? address;
    }
    if (fromDashboard(header)) {
      from = header(CLIENT_ADDRESS_HEADER) ?? address;
    }
  }
  const forwarded = forwardedFrom(header);
  const believed =
    forwarded !== undefined &&
    ((from !== null && isOwnAddress(from)) || !isOwnAddress(forwarded));
  const read = believed ? forwarded : from;
  return read === null ? null : plainAddress(read);
};

/** {@link clientAddressOf} of a request, on the server that took it. */
export const requestAddressOf = (
  server: Parameters<typeof addressOf>[0],
  request: Request
): string | null =>
  clientAddressOf(
    (name) => request.headers.get(name),
    addressOf(server, request)
  );
