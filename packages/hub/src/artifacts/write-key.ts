/**
 * A page's write key (core page-writes.ts): what lets a doc socket write a
 * page's picks, a Send be taken, and a Send's carried writes keep a pick.
 * The key of artifact `id` is the HMAC-SHA256 of its id under a key derived
 * from the hub's secret (secret-box.ts), base64url: never stored, and made by
 * the hub and its preview server alone, which both read the hub's secret. A
 * paired browser's is of its dashboard page's key too ({@link WriteGrant}):
 * the preview pass, which every port of its host is sent, brings no page a
 * write key, and one a page holds ends with the page key it came by. A
 * trusted hub's, and the app's, is the same on every load. It is never on a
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

/** What a load's write key stands on. */
export interface WriteGrant {
  /** The one artifact it is for, where the hub named it; else whatever the load's origin shows. */
  artifact?: string;
  /** The sha256 of the dashboard's page key that asked for the load (hub-auth.ts); null where none is asked: a trusted hub's browser, the app. */
  page: string | null;
  /** It writes the person's comments and no pick: a page on plain http, whose own scripts a browser does not hold apart (core `vouchesNone`). */
  words: boolean;
}

/** Artifact `artifactId`'s write key on `grant`. */
const writeKeyOf = (
  artifactId: string,
  { page, words }: Pick<WriteGrant, "page" | "words">
): string =>
  createHmac("sha256", keyOf())
    .update(
      page === null
        ? artifactId
        : `${artifactId}.${page}.${words ? "words" : "all"}`
    )
    .digest("base64url");

/**
 * The page keys whose write keys a pass or a caller may write with: those of
 * the paired browser it is, as they stand now (db hub-auth.ts `pageKeys`),
 * and none (null) where its pass is from before its pages had keys, for the
 * pages that pass opened then ({@link keyringFor}); null for one that has
 * none, whose write key stands on no page key.
 */
export type WriteKeyring = readonly (string | null)[] | null;

/**
 * The keyring of a paired browser whose page keys are `pages`. A page it
 * opened before its pages had keys, still open since, holds a write key that
 * stands on none, and writes with it for as long as the pass that opened it
 * stands (`keyless`: the pass is from before every page key of its browser,
 * preview-server/store.ts `beforeKeys`). No load brings such a browser that
 * write key now (preview-server/serve.ts `personsLoad`).
 */
export const keyringFor = (
  pages: readonly string[],
  keyless: boolean
): WriteKeyring => (keyless ? [...pages, null] : pages);

/** The grants `keyring` may hold a write key on. */
const grantsOf = (
  keyring: WriteKeyring
): Pick<WriteGrant, "page" | "words">[] =>
  keyring === null
    ? [{ page: null, words: false }]
    : keyring.flatMap((page) => [
        { page, words: false },
        // One that stands on no page key was never of the comments alone.
        ...(page === null ? [] : [{ page, words: true }]),
      ]);

const same = (want: string, said: string): boolean => {
  const a = Buffer.from(want);
  const b = Buffer.from(said);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** What `said` writes as artifact `artifactId`'s write key on a page key of `keyring`: `all`, the person's comments alone (`words`), or nothing. */
export const writesWith = (
  artifactId: string,
  said: string | null | undefined,
  keyring: WriteKeyring
): "all" | "words" | null => {
  const held = said
    ? grantsOf(keyring).find((grant) =>
        same(writeKeyOf(artifactId, grant), said)
      )
    : undefined;
  if (!held) {
    return null;
  }
  return held.words ? "words" : "all";
};

/**
 * A Send's carried writes (core `SendBody.writes`) read: each page's
 * update's bytes, and whether it was sealed with artifact `artifactId`'s
 * write key on a page key of `keyring` (core `sealedWrites`), which only the
 * page's worker holds.
 */
export const sentWritesOf = (
  artifactId: string,
  writes: string,
  keyring: WriteKeyring
): { sealed: boolean; update: Uint8Array }[] =>
  writesOf(writes).map(({ update, seal }) => {
    const bytes = new Uint8Array(Buffer.from(update, "base64"));
    const sealed =
      seal !== null &&
      grantsOf(keyring).some(
        (grant) =>
          !grant.words &&
          same(
            createHmac("sha256", writeKeyOf(artifactId, grant))
              .update(bytes)
              .digest("base64url"),
            seal
          )
      );
    return { sealed, update: bytes };
  });

/** What a tab's own load sent round names: the address it goes back to, the origin (its key) that serves it, and when that runs out. */
const RoundSchema = z.object({ e: z.number(), k: z.string(), u: z.string() });

const roundMac = (body: string): string =>
  createHmac("sha256", keyOf()).update(`round.${body}`).digest("base64url");

/** `address`, on origin `key`, signed as where a tab sent round goes back to (preview-server/serve.ts `sentRound`), for {@link TICKET_MS}. */
export const roundTo = (address: string, key: string): string => {
  const body = Buffer.from(
    JSON.stringify({ u: address, k: key, e: Date.now() + TICKET_MS })
  ).toString("base64url");
  return `${body}.${roundMac(body)}`;
};

/** The address {@link roundTo} signed as `said`, and its origin's key; null for one that isn't the hub's, or has run out. */
export const roundOf = (
  said: string
): { address: string; key: string } | null => {
  const [body, mac] = said.split(".");
  if (!(body && mac && same(roundMac(body), mac))) {
    return null;
  }
  const read = RoundSchema.safeParse(
    JSON.parse(Buffer.from(body, "base64url").toString())
  );
  return read.success && read.data.e >= Date.now()
    ? { address: read.data.u, key: read.data.k }
    : null;
};

/**
 * How long a load's ticket stands, ms: the browser asks for its key script
 * as it parses the tag, in the load the ticket was served in. Our call: a
 * minute covers a slow link.
 */
const TICKET_MS = 60_000;

/** The tickets spent, by their one-time name, until they would have run out anyway. */
const spent = new Map<string, number>();

/** A write ticket's body ({@link writeTicketOf}). */
const WriteTicketSchema = z.object({
  a: z.string(),
  e: z.number(),
  n: z.string(),
  p: z.string().nullable(),
  w: z.boolean(),
});

const ticketMac = (body: string): string =>
  createHmac("sha256", keyOf()).update(`ticket.${body}`).digest("base64url");

/**
 * A one-time ticket for artifact `artifactId`'s write key on `grant`, for one
 * load a browser navigated to: its id, what the key stands on, a name of its
 * own and when it runs out, signed with the hub's key. None for a load that
 * is not the person's (`grant` null), or one granted for another artifact.
 */
export const writeTicketOf = (
  artifactId: string,
  grant: WriteGrant | null
): string | undefined => {
  if (!grant || (grant.artifact ?? artifactId) !== artifactId) {
    return;
  }
  const body = Buffer.from(
    JSON.stringify({
      a: artifactId,
      p: grant.page,
      w: grant.words,
      n: randomBytes(16).toString("base64url"),
      e: Date.now() + TICKET_MS,
    })
  ).toString("base64url");
  return `${body}.${ticketMac(body)}`;
};

/**
 * The write key a ticket is for, served now, its artifact, and the ticket spent;
 * null for a ticket that is not the hub's, has run out, or was spent
 * already: whoever asks with it first is the one served (the browser's own
 * load of its key script, which it asks for as it parses the tag).
 */
export const redeemTicket = (
  ticket: string
): { artifact: string; key: string } | null => {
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
  let read: z.infer<typeof WriteTicketSchema>;
  try {
    read = WriteTicketSchema.parse(
      JSON.parse(Buffer.from(body, "base64url").toString())
    );
  } catch {
    return null;
  }
  if (read.e < now || spent.has(read.n)) {
    return null;
  }
  spent.set(read.n, read.e);
  return {
    artifact: read.a,
    key: writeKeyOf(read.a, { page: read.p, words: read.w }),
  };
};
