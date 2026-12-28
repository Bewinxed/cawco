/**
 * What a page's passkey request asks, as the bridge (passkey-bridge.ts) runs
 * it: a sign-in (passkey-sign-in.ts) or a new passkey (passkey-creation.ts).
 * Either is answered by the person's phone or by a passkey on their own
 * computer, and either answer is held to the request before the page hears
 * a word. The signature is the site's to check, and it alone can: it holds
 * the key.
 */
import { createHash } from "node:crypto";
import type { PasskeyAnswer, PasskeyRequest } from "@cawco/core/browser";
import { z } from "zod";
import type { Phone } from "./cable-initiator";

/** A DOMException the extension hands the page in place of a credential. */
export interface CeremonyError {
  message: string;
  name:
    | "ConstraintError"
    | "InvalidStateError"
    | "NotAllowedError"
    | "NotSupportedError";
}

/** A request turned away, in the browser's own words for one the person refused, which say nothing of why (WebAuthn §14.5.1). */
export const REFUSED: CeremonyError = {
  name: "NotAllowedError",
  message: "The operation either timed out or was not allowed.",
};

/** How a ceremony ends for its page: with a credential, as `PublicKeyCredential.toJSON()` gives it, or an error. */
export type CeremonyEnd = { error: CeremonyError } | { responseJson: string };

/** One request, read: what the bridge shows of it, and how each way answers it. */
export interface PasskeyAct {
  /** The person's phone, met on its tunnel. Rejects when it did not answer. */
  byPhone: (phone: Phone) => Promise<CeremonyEnd>;
  /** The page that asked. */
  caller: Caller;
  /** It asks for a new passkey. */
  creates: boolean;
  /** A passkey on the person's own computer; `fault` says why `answer` is none to this request. */
  fromHere: (answer: PasskeyAnswer) => CeremonyEnd | { fault: string };
  /** The request as the person's own browser makes it again; undefined where only a phone can answer. */
  request: PasskeyRequest | undefined;
  /** How long the page gave it, ms. */
  timeout: number | undefined;
  /** For the log: "the sign-in to github.com". */
  what: string;
}

/**
 * The page that asked, which Chromium adds to every request it hands its
 * proxy (content authenticator_common_impl.cc).
 */
export const CallerExtension = z.object({
  remoteDesktopClientOverride: z.object({
    origin: z.string(),
    sameOriginWithAncestors: z.boolean(),
  }),
});
export type Caller = z.infer<
  typeof CallerExtension
>["remoteDesktopClientOverride"];

export const base64url = (data: Uint8Array): string =>
  Buffer.from(data).toString("base64url");
export const bytes = (text: string): Buffer => Buffer.from(text, "base64url");
export const sha256 = (data: Buffer | string): Buffer =>
  createHash("sha256").update(data).digest();

/**
 * Whether a passkey on the person's own computer may answer `caller` (core
 * `PasskeyRequest` says why): not for a frame of another site, nor for a page
 * not on https.
 */
export const canAskHere = ({
  origin,
  sameOriginWithAncestors,
}: Caller): boolean => sameOriginWithAncestors && origin.startsWith("https://");

type ClientDataType = "webauthn.create" | "webauthn.get";

/** The clientDataJSON a browser makes for `caller`, its keys in Chromium's order (components/webauthn client_data_json.cc). */
export const clientDataFor = (
  type: ClientDataType,
  challenge: string,
  { origin, sameOriginWithAncestors }: Caller
): Buffer =>
  Buffer.from(
    JSON.stringify({
      type,
      challenge,
      origin,
      crossOrigin: !sameOriginWithAncestors,
    })
  );

/** The part of a clientDataJSON a relying party reads (WebAuthn §5.8.1). */
const ClientData = z.object({
  type: z.string(),
  challenge: z.string(),
  origin: z.string(),
  crossOrigin: z.literal(false).optional(),
  topOrigin: z.undefined().optional(),
});

const clientDataIn = (
  clientDataJSON: string
): z.infer<typeof ClientData> | undefined => {
  try {
    return ClientData.safeParse(
      JSON.parse(bytes(clientDataJSON).toString("utf8"))
    ).data;
  } catch {
    // Not JSON: no browser made it.
  }
};

/** Why `clientDataJSON` was not made for this request; undefined when it was. */
export const clientDataFault = (
  clientDataJSON: string,
  type: ClientDataType,
  challenge: string,
  origin: string
): string | undefined => {
  const made = clientDataIn(clientDataJSON);
  if (made?.type !== type) {
    return "it was not made for this request on the site's own page";
  }
  if (!bytes(made.challenge).equals(bytes(challenge))) {
    return "its challenge is another request's";
  }
  if (made.origin !== origin) {
    return `it was made on ${made.origin}`;
  }
};

/** Authenticator data (WebAuthn §6.1): the rpId's SHA-256, a byte of flags, a counter of four. */
const RP_ID_HASH_BYTES = 32;
export const AUTHENTICATOR_DATA_BYTES = 37;
const USER_PRESENT = 0b1;
const USER_VERIFIED = 0b100;

/** Whether authenticator data `data` has one of its flags, a bit of their byte. */
export const hasFlag = (data: Buffer, flag: number): boolean =>
  // biome-ignore lint/suspicious/noBitwiseOperators: authenticator data's flags are one byte's bits
  (data.readUInt8(RP_ID_HASH_BYTES) & flag) !== 0;

/** Why authenticator data `data` is none to a request of `rpId`; undefined when it is one. */
export const authenticatorDataFault = (
  data: Buffer,
  rpId: string,
  userVerification: string | undefined
): string | undefined => {
  if (
    data.length < AUTHENTICATOR_DATA_BYTES ||
    !data.subarray(0, RP_ID_HASH_BYTES).equals(sha256(rpId))
  ) {
    return `its passkey is not ${rpId}'s`;
  }
  if (!hasFlag(data, USER_PRESENT)) {
    return "nobody was there to approve it";
  }
  if (userVerification === "required" && !hasFlag(data, USER_VERIFIED)) {
    return "the site asks that the person be verified, and they were not";
  }
};
