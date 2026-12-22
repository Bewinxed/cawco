/**
 * A page's write key (core page-writes.ts): what lets a doc socket write a
 * page's picks, a Send be taken, and a Send's carried writes keep a pick.
 * The key of artifact `id` is the HMAC-SHA256 of its id under a key derived
 * from the hub's secret (secret-box.ts), base64url: the same on every start
 * and on every load of the page, never stored, and made by the hub and its
 * preview server alone, which both read the hub's secret. It is never on a
 * page's document: the preview server gives a load a one-time ticket for it
 * ({@link writeTicketOf}), and serves the key once against that ticket, as
 * a script whose text no script of the page's can read, which hands it to
 * the overlay's witness (preview-server/serve.ts); the overlay's worker,
 * which no script of the page's reaches, holds it from then on.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { writesOf } from "@cawco/core/page-writes";
import { z } from "zod";
import { hubSecrets } from "../secret-box";

const KEY_LABEL = "cawco page write key v1";

let macKey: Buffer | undefined;
const keyOf = (): Buffer => {
  macKey ??= hubSecrets().derive(KEY_LABEL);
  return macKey;
};

/** Artifact `artifactId`'s write key. */
export const writeKeyOf = (artifactId: string): string =>
  createHmac("sha256", keyOf()).update(artifactId).digest("base64url");

const same = (want: string, said: string): boolean => {
  const a = Buffer.from(want);
  const b = Buffer.from(said);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Whether `said` is artifact `artifactId`'s write key. */
export const isWriteKey = (
  artifactId: string,
  said: string | null | undefined
): boolean => !!said && same(writeKeyOf(artifactId), said);

/**
 * A Send's carried writes (core `SendBody.writes`) read: each page's
 * update's bytes, and whether it was sealed with artifact `artifactId`'s
 * write key (core `sealedWrites`), which only the page's worker holds.
 */
export const sentWritesOf = (
  artifactId: string,
  writes: string
): { sealed: boolean; update: Uint8Array }[] =>
  writesOf(writes).map(({ update, seal }) => {
    const bytes = new Uint8Array(Buffer.from(update, "base64"));
    const sealed =
      seal !== null &&
      same(
        createHmac("sha256", writeKeyOf(artifactId))
          .update(bytes)
          .digest("base64url"),
        seal
      );
    return { sealed, update: bytes };
  });

/** What a tab's own load sent round names: the address it goes back to, and when that runs out. */
const RoundSchema = z.object({ e: z.number(), u: z.string() });

const roundMac = (body: string): string =>
  createHmac("sha256", keyOf()).update(`round.${body}`).digest("base64url");

/** `address` signed as where a tab sent round goes back to (preview-server/serve.ts `sentRound`), for {@link TICKET_MS}. */
export const roundTo = (address: string): string => {
  const body = Buffer.from(
    JSON.stringify({ u: address, e: Date.now() + TICKET_MS })
  ).toString("base64url");
  return `${body}.${roundMac(body)}`;
};

/** The address {@link roundTo} signed as `said`; null for one that isn't the hub's, or has run out. */
export const roundOf = (said: string): string | null => {
  const [body, mac] = said.split(".");
  if (!(body && mac && same(roundMac(body), mac))) {
    return null;
  }
  const read = RoundSchema.safeParse(
    JSON.parse(Buffer.from(body, "base64url").toString())
  );
  return read.success && read.data.e >= Date.now() ? read.data.u : null;
};

/**
 * How long a load's ticket stands, ms: the browser asks for its key script
 * as it parses the tag, in the load the ticket was served in. Our call: a
 * minute covers a slow link.
 */
const TICKET_MS = 60_000;

/** The tickets spent, by their one-time name, until they would have run out anyway. */
const spent = new Map<string, number>();

const ticketMac = (body: string): string =>
  createHmac("sha256", keyOf()).update(`ticket.${body}`).digest("base64url");

/**
 * A one-time ticket for artifact `artifactId`'s write key, for one load a
 * browser navigated to: its id, a name of its own and when it runs out,
 * signed with the hub's key.
 */
export const writeTicketOf = (artifactId: string): string => {
  const body = Buffer.from(
    JSON.stringify({
      a: artifactId,
      n: randomBytes(16).toString("base64url"),
      e: Date.now() + TICKET_MS,
    })
  ).toString("base64url");
  return `${body}.${ticketMac(body)}`;
};

/**
 * The artifact a ticket is for, its key served now and the ticket spent;
 * null for a ticket that is not the hub's, has run out, or was spent
 * already: whoever asks with it first is the one served (the browser's own
 * load of its key script, which it asks for as it parses the tag).
 */
export const redeemTicket = (ticket: string): string | null => {
  const now = Date.now();
  for (const [name, until] of spent) {
    if (until < now) {
      spent.delete(name);
    }
  }
  const [body, mac] = ticket.split(".");
  if (!(body && mac && same(ticketMac(body), mac))) {
    return null;
  }
  let read: unknown;
  try {
    read = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    return null;
  }
  if (
    typeof read !== "object" ||
    read === null ||
    !("a" in read && "n" in read && "e" in read) ||
    typeof read.a !== "string" ||
    typeof read.n !== "string" ||
    typeof read.e !== "number" ||
    read.e < now ||
    spent.has(read.n)
  ) {
    return null;
  }
  spent.set(read.n, read.e);
  return read.a;
};
