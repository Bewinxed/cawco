/**
 * The stream relay's name and its zone at a DNS host, read by the Public
 * Suffix List (registrable-domain.ts). Apart from stream-relay.ts, whose
 * ports, steps and words every page that shows the relay's row reads: the
 * list is the size of a library, and only the relay's own journey reads a
 * zone.
 */
import { registrableDomain } from "./registrable-domain";

/**
 * The registrable domain of a name (its zone at a DNS host), by the Public
 * Suffix List: `example.com` for outpost.example.com, `northwind.co.uk`
 * for relay.northwind.co.uk. Null for an address or a name under no public
 * suffix (localhost, a .local name), which no DNS host serves.
 */
export const zoneOf = registrableDomain;

/** "turn.example.com" from "outpost.example.com": the name suggested under the domain the person came in by; null when it has no zone. */
export const suggestedName = (domain: string): string | null => {
  const zone = zoneOf(domain);
  return zone ? `turn.${zone}` : null;
};
