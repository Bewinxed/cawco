/**
 * Whether a passkey's answer made on the person's own computer is one to
 * the request a page made: held to it before the page hears a word. The
 * signature is the site's to check, and it alone can: it holds the key.
 */
import { createHash } from "node:crypto";
import type { PasskeyAnswer, PasskeyRequest } from "@cawco/core/browser";
import { z } from "zod";

/** The part of a `webauthn.get` clientDataJSON a relying party reads (WebAuthn §5.8.1). */
const ClientData = z.object({
  type: z.literal("webauthn.get"),
  challenge: z.string(),
  origin: z.string(),
  crossOrigin: z.literal(false).optional(),
  topOrigin: z.undefined().optional(),
});

/** Authenticator data (WebAuthn §6.1): the rpId's SHA-256, a byte of flags, a counter of four. */
const RP_ID_HASH_BYTES = 32;
const LEAST_BYTES = 37;
const USER_PRESENT = 0b1;
const USER_VERIFIED = 0b100;

const bytes = (base64url: string): Buffer =>
  Buffer.from(base64url, "base64url");

const clientDataOf = (
  answer: PasskeyAnswer
): z.infer<typeof ClientData> | undefined => {
  try {
    return ClientData.safeParse(
      JSON.parse(bytes(answer.response.clientDataJSON).toString("utf8"))
    ).data;
  } catch {
    // Not JSON: no browser made it.
  }
};

/** Why `answer` is none to `request`, made by the page at `origin`; undefined when it is one. */
export const answerFault = (
  request: PasskeyRequest & { rpId: string },
  origin: string,
  answer: PasskeyAnswer
): string | undefined => {
  const clientData = clientDataOf(answer);
  if (!clientData) {
    return "it was not made for a sign-in on the site's own page";
  }
  if (!bytes(clientData.challenge).equals(bytes(request.challenge))) {
    return "its challenge is another request's";
  }
  if (clientData.origin !== origin) {
    return `it was made on ${clientData.origin}`;
  }
  const data = bytes(answer.response.authenticatorData);
  const rpIdHash = createHash("sha256").update(request.rpId).digest();
  if (
    data.length < LEAST_BYTES ||
    !data.subarray(0, RP_ID_HASH_BYTES).equals(rpIdHash)
  ) {
    return `its passkey is not ${request.rpId}'s`;
  }
  const flags = data.readUInt8(RP_ID_HASH_BYTES);
  // biome-ignore lint/suspicious/noBitwiseOperators: authenticator data's flags are one byte's bits
  const has = (flag: number): boolean => (flags & flag) !== 0;
  if (!has(USER_PRESENT)) {
    return "nobody was there to approve it";
  }
  if (request.userVerification === "required" && !has(USER_VERIFIED)) {
    return "the site asks that the person be verified, and they were not";
  }
  const allowed = request.allowCredentials ?? [];
  if (
    allowed.length > 0 &&
    !allowed.some(({ id }) => bytes(id).equals(bytes(answer.id)))
  ) {
    return "its passkey is not one the site asked for";
  }
};
