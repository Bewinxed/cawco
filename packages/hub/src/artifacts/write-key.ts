/**
 * A page's write key (core page-writes.ts): what lets a doc socket write a
 * page's picks, a Send be taken, and a Send's carried writes keep a pick.
 * The key of artifact `id` is the HMAC-SHA256 of its id under a key derived
 * from the hub's secret (secret-box.ts), base64url: the same on every start
 * and on every load of the page, never stored, and made by the hub and its
 * preview server alone, which both read the hub's secret. The preview
 * server puts it on the overlay's tag of a document a browser navigated to
 * (preview-server/serve.ts); the overlay's worker, which no script of the
 * page's reaches, holds it from then on.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { writesOf } from "@cawco/core/page-writes";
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
