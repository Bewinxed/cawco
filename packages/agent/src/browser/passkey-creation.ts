/**
 * A page's `navigator.credentials.create()`: a new passkey, made and kept by
 * the person's phone or their own computer. What a phone is asked, and what
 * of its answer the page gets, follows Chromium's own client
 * (device/fido make_credential_request_handler.cc `SpecializeRequestForAuthenticator`,
 * content authenticator_common_impl.cc `OnRegisterResponse`), which phones are
 * built to meet; its errors are the ones WebAuthn §5.1.3.1 names.
 *
 * Neither way carries what a passkey's `prf` or `largeBlob` would keep for
 * the site (core `PasskeyCreation`), so the page is told that the new passkey
 * has neither, and one that must have a large blob is refused at once.
 */
import { randomUUID } from "node:crypto";
import type { PasskeyCreation, PasskeyRegistration } from "@cawco/core/browser";
import { encode } from "cborg";
import { z } from "zod";
import {
  byteField,
  type CborMap,
  CtapRefusal,
  type Phone,
} from "./cable-initiator";
import {
  authenticatorDataFault,
  base64url,
  bytes,
  CallerExtension,
  type CeremonyEnd,
  type CeremonyError,
  canAskHere,
  clientDataFault,
  clientDataFor,
  type PasskeyAct,
  REFUSED,
  sha256,
} from "./passkey-act";
import { attestedOf } from "./passkey-attestation";

const Need = z.enum(["required", "preferred", "discouraged"]);

/** CTAP's credProtect levels by the names WebAuthn gives them (CTAP 2.2 §12.1). */
const PROTECTION = {
  userVerificationOptional: 1,
  userVerificationOptionalWithCredentialIDList: 2,
  userVerificationRequired: 3,
} as const;

/** The options as Chromium hands them to the proxy (components/webauthn/json/value_conversions.cc `ToValue`), binary fields base64url. */
const CreationOptions = z.object({
  attestation: z.enum(["none", "indirect", "direct", "enterprise"]).optional(),
  authenticatorSelection: z
    .object({
      authenticatorAttachment: z
        .enum(["platform", "cross-platform"])
        .optional(),
      residentKey: Need.optional(),
      userVerification: Need.optional(),
    })
    .optional(),
  challenge: z.string(),
  excludeCredentials: z
    .array(
      z.object({
        id: z.string(),
        transports: z.array(z.string()).optional(),
        type: z.string(),
      })
    )
    .optional(),
  extensions: CallerExtension.extend({
    // Chromium writes the U2F one with a capital I, where the page's own is `appidExclude`.
    appIdExclude: z.string().optional(),
    credBlob: z.string().optional(),
    credentialProtectionPolicy: z
      .enum([
        "userVerificationOptional",
        "userVerificationOptionalWithCredentialIDList",
        "userVerificationRequired",
      ])
      .optional(),
    credProps: z.boolean().optional(),
    enforceCredentialProtectionPolicy: z.boolean().optional(),
    hmacCreateSecret: z.boolean().optional(),
    largeBlob: z.object({ support: z.string() }).optional(),
    minPinLength: z.boolean().optional(),
    prf: z.unknown().optional(),
  }),
  pubKeyCredParams: z.array(
    z.object({ alg: z.number(), type: z.literal("public-key") })
  ),
  rp: z.object({ id: z.string(), name: z.string() }),
  timeout: z.number().optional(),
  user: z.object({
    displayName: z.string(),
    id: z.string(),
    name: z.string(),
  }),
});
type CreationOptions = z.infer<typeof CreationOptions>;

/** Each error in the words Chromium gives a page for it (blink authentication_credentials_container.cc). */
const EXCLUDED: CeremonyError = {
  name: "InvalidStateError",
  message:
    "The user attempted to register an authenticator that contains one of the credentials already registered with the relying party.",
};
const NO_ALGORITHM: CeremonyError = {
  name: "NotSupportedError",
  message:
    "None of the algorithms specified in `pubKeyCredParams` are supported by this device.",
};
const NOT_KEPT: CeremonyError = {
  name: "ConstraintError",
  message:
    "The specified `residentKey` requirement cannot be fulfilled by this device.",
};
const NOT_VERIFIED: CeremonyError = {
  name: "ConstraintError",
  message:
    "The specified `userVerification` requirement cannot be fulfilled by this device unless the device is secured with a screen lock.",
};

const CTAP_MAKE_CREDENTIAL = 0x01;

/** CTAP2 statuses a page is told apart from a plain no (CTAP 2.2 §8.2). */
const CREDENTIAL_EXCLUDED = 0x19;
const UNSUPPORTED_ALGORITHM = 0x26;
const KEY_STORE_FULL = 0x28;
const REFUSALS = new Map([
  [CREDENTIAL_EXCLUDED, EXCLUDED],
  [UNSUPPORTED_ALGORITHM, NO_ALGORITHM],
]);

/** What a phone says it can do (CTAP 2.2 §6.4 `authenticatorGetInfo`). */
interface PhoneCan {
  /** The algorithms it names; undefined where it names none. */
  algorithms: number[] | undefined;
  /** An enterprise's attestation, set up on it. */
  enterprise: boolean;
  /** Keeping a passkey itself (`rk`), so a sign-in needs no name first. */
  keep: boolean;
  /** Whether it says at which level a passkey is guarded (`credProtect`). */
  protect: boolean;
  /** How else the passkey it makes can be reached. */
  transports: string[];
  /** Whether it is of CTAP 2.1 or later, which keeps a passkey only when asked to. */
  v21: boolean;
  /** Its screen lock or Face ID, set up. */
  verify: boolean;
  /** Whether it makes a passkey the person is not verified for. */
  verifyOptional: boolean;
}

const listAt = (map: CborMap, key: number): unknown[] => {
  const value = map.get(key);
  return Array.isArray(value) ? value : [];
};

/** The transports a phone names, `cable` being hybrid's first name; the two every phone has when it names none (authenticator_common_impl.cc `CreateMakeCredentialResponse`). */
const transportsIn = (info: CborMap): string[] => {
  const named = listAt(info, 9).map((one) =>
    one === "cable" ? "hybrid" : String(one)
  );
  return [
    ...new Set(["hybrid", ...(named.length > 0 ? named : ["internal"])]),
  ].toSorted();
};

const phoneCan = (info: CborMap): PhoneCan => {
  const options = info.get(4);
  const has = (name: string): boolean =>
    options instanceof Map && options.get(name) === true;
  const algorithms = listAt(info, 10).flatMap((one) => {
    const alg: unknown = one instanceof Map ? one.get("alg") : undefined;
    return typeof alg === "number" ? [alg] : [];
  });
  return {
    algorithms: info.has(10) ? algorithms : undefined,
    enterprise: has("ep"),
    keep: has("rk"),
    protect: listAt(info, 2).includes("credProtect"),
    transports: transportsIn(info),
    v21: listAt(info, 1).some(
      (version) =>
        String(version).startsWith("FIDO_2_") && version !== "FIDO_2_0"
    ),
    verify: has("uv"),
    verifyOptional: has("makeCredUvNotRqd"),
  };
};

/** Why the phone can't do what the page says it must; undefined when it can. */
const lacked = (
  { authenticatorSelection, extensions, pubKeyCredParams }: CreationOptions,
  can: PhoneCan
): CeremonyError | undefined => {
  if (authenticatorSelection?.residentKey === "required" && !can.keep) {
    return NOT_KEPT;
  }
  if (authenticatorSelection?.userVerification === "required" && !can.verify) {
    return NOT_VERIFIED;
  }
  if (
    can.algorithms &&
    !pubKeyCredParams.some(({ alg }) => can.algorithms?.includes(alg))
  ) {
    return NO_ALGORITHM;
  }
  if (extensions.enforceCredentialProtectionPolicy && !can.protect) {
    return REFUSED;
  }
};

/** The credProtect level asked for: the page's own, else Chromium's for a passkey the phone keeps (content/browser/webauth/cred_protect.md). */
const protectionOf = ({
  authenticatorSelection,
  extensions: { credentialProtectionPolicy },
}: CreationOptions): number | undefined => {
  const { residentKey, userVerification } = authenticatorSelection ?? {};
  if (credentialProtectionPolicy) {
    return PROTECTION[credentialProtectionPolicy];
  }
  if (residentKey === "required" && userVerification === "preferred") {
    return PROTECTION.userVerificationRequired;
  }
  return residentKey === "required" || residentKey === "preferred"
    ? PROTECTION.userVerificationOptionalWithCredentialIDList
    : undefined;
};

/** The CTAP2 `authenticatorMakeCredential` parameters (CTAP 2.2 §6.1.1); `keep` asks for a passkey the phone keeps itself. */
const creationParams = (
  options: CreationOptions,
  clientDataJson: Buffer,
  can: PhoneCan,
  keep: boolean
): Map<number, unknown> => {
  const { attestation, excludeCredentials, pubKeyCredParams, rp, user } =
    options;
  // Verified wherever it can be, but for a page that asks not to and a phone that lets it.
  const verify =
    can.verify &&
    (keep ||
      !can.verifyOptional ||
      options.authenticatorSelection?.userVerification !== "discouraged");
  const protection = can.protect ? protectionOf(options) : undefined;
  return new Map<number, unknown>([
    [1, sha256(clientDataJson)],
    [2, rp],
    // An iPhone makes no passkey without a display name, empty as it may be (fido_device_authenticator.cc `MakeCredentialInternal`).
    [3, { ...user, id: bytes(user.id) }],
    [4, pubKeyCredParams],
    ...(excludeCredentials?.length
      ? ([
          [
            5,
            // Some authenticators refuse one that names its transports (public_key_credential_descriptor.cc).
            excludeCredentials.map(({ id, type }) => ({ id: bytes(id), type })),
          ],
        ] as const)
      : []),
    ...(protection ? ([[6, { credProtect: protection }]] as const) : []),
    ...(keep || verify
      ? ([
          [
            7,
            { ...(keep ? { rk: true } : {}), ...(verify ? { uv: true } : {}) },
          ],
        ] as const)
      : []),
    ...(attestation === "enterprise" && can.enterprise
      ? ([[10, 1]] as const)
      : []),
  ]);
};

/** Whether `statement` is signed with the new passkey itself, which tells nothing of the phone (WebAuthn §6.5.3 "Self Attestation"). */
const isSelfSigned = (format: unknown, statement: CborMap): boolean =>
  format === "packed" && !statement.has("x5c");

const AAGUID = [37, 53] as const;

/** The attestation object of the phone's answer (CTAP 2.2 §6.1.2), its statement left out unless the page asked for one (WebAuthn §5.1.3, `attestation`'s "none"). */
const attestationObjectOf = (made: CborMap, asked: boolean): Buffer => {
  const authData = byteField(made, 2);
  const statement = made.get(3);
  if (!(authData && statement instanceof Map)) {
    throw new Error("caBLE: a new passkey missing its data or statement");
  }
  const anonymous = authData.subarray(...AAGUID).every((byte) => byte === 0);
  const kept = asked || (anonymous && isSelfSigned(made.get(1), statement));
  return Buffer.from(
    encode(
      new Map<string, unknown>([
        ["fmt", kept ? made.get(1) : "none"],
        ["attStmt", kept ? statement : new Map()],
        ["authData", authData],
      ])
    )
  );
};

/**
 * What the page hears of the extensions it asked for. The ones no way here
 * carries are said to be missing, as Chromium says it of an authenticator
 * without them.
 */
const extensionResults = (
  { extensions }: CreationOptions,
  { credProps }: PasskeyRegistration
): Record<string, unknown> => ({
  ...(extensions.credProps ? { credProps: credProps ?? {} } : {}),
  ...(extensions.credBlob === undefined ? {} : { credBlob: false }),
  ...(extensions.hmacCreateSecret ? { hmacCreateSecret: false } : {}),
  ...(extensions.largeBlob ? { largeBlob: { supported: false } } : {}),
  ...(extensions.prf === undefined ? {} : { prf: { enabled: false } }),
});

/** `answer` as the credential the proxy reads back (value_conversions.cc `MakeCredentialResponseFromValue`), or why it is no answer to `options`. */
const registered = (
  options: CreationOptions,
  answer: PasskeyRegistration
): { fault: string } | { responseJson: string } => {
  const { authenticatorAttachment, id, response } = answer;
  const {
    authenticatorSelection,
    challenge,
    extensions,
    pubKeyCredParams,
    rp,
  } = options;
  const made = attestedOf(bytes(response.attestationObject));
  if ("fault" in made) {
    return made;
  }
  const fault =
    clientDataFault(
      response.clientDataJSON,
      "webauthn.create",
      challenge,
      extensions.remoteDesktopClientOverride.origin
    ) ??
    authenticatorDataFault(
      made.authenticatorData,
      rp.id,
      authenticatorSelection?.userVerification
    );
  if (fault) {
    return { fault };
  }
  if (!made.credentialId.equals(bytes(id))) {
    return { fault: "it names another passkey than the one it holds" };
  }
  if (!pubKeyCredParams.some(({ alg }) => alg === made.algorithm)) {
    return { fault: "its key is of a kind the site didn't ask for" };
  }
  return {
    responseJson: JSON.stringify({
      type: "public-key",
      id,
      rawId: id,
      ...(authenticatorAttachment ? { authenticatorAttachment } : {}),
      response: {
        attestationObject: response.attestationObject,
        authenticatorData: base64url(made.authenticatorData),
        clientDataJSON: response.clientDataJSON,
        ...(made.publicKey ? { publicKey: base64url(made.publicKey) } : {}),
        publicKeyAlgorithm: made.algorithm,
        transports: response.transports,
      },
      clientExtensionResults: extensionResults(options, answer),
    }),
  };
};

/** Whether the new passkey is one its phone keeps, as far as that is known (make_credential_task.cc `ConvertCTAPResponse`). */
const keptBy = (can: PhoneCan, keep: boolean): { rk?: boolean } => {
  if (keep) {
    return { rk: true };
  }
  return !can.keep || can.v21 ? { rk: false } : {};
};

/** What the phone made, and whether it was asked to keep it: a passkey it was only preferred to is asked for again without, where it has no room (make_credential_request_handler.cc `HandleResponse`). */
const askedToMake = async (
  ask: Phone["ask"],
  options: CreationOptions,
  clientDataJson: Buffer,
  can: PhoneCan
): Promise<{ kept: boolean; made: CborMap }> => {
  const make = (keep: boolean): Promise<CborMap> =>
    ask(
      CTAP_MAKE_CREDENTIAL,
      creationParams(options, clientDataJson, can, keep)
    );
  const residentKey = options.authenticatorSelection?.residentKey;
  if (residentKey !== "preferred") {
    const kept = residentKey === "required";
    return { kept, made: await make(kept) };
  }
  if (can.keep && can.verify) {
    try {
      return { kept: true, made: await make(true) };
    } catch (refusal) {
      if (!(
        refusal instanceof CtapRefusal && refusal.status === KEY_STORE_FULL
      )) {
        throw refusal;
      }
    }
  }
  return { kept: false, made: await make(false) };
};

const makeOnPhone = async (
  options: CreationOptions,
  phone: Phone
): Promise<CeremonyEnd> => {
  const can = phoneCan(phone.info);
  const error = lacked(options, can);
  if (error) {
    return { error };
  }
  const { attestation, challenge, extensions } = options;
  const clientDataJson = clientDataFor(
    "webauthn.create",
    challenge,
    extensions.remoteDesktopClientOverride
  );
  const { kept, made } = await askedToMake(
    phone.ask,
    options,
    clientDataJson,
    can
  );
  const asked =
    attestation === "direct" ||
    attestation === "indirect" ||
    (attestation === "enterprise" && can.enterprise);
  const attestationObject = attestationObjectOf(made, asked);
  const attested = attestedOf(attestationObject);
  const answer =
    "fault" in attested
      ? attested
      : registered(options, {
          authenticatorAttachment: "cross-platform",
          credProps: keptBy(can, kept),
          id: base64url(attested.credentialId),
          response: {
            attestationObject: base64url(attestationObject),
            clientDataJSON: base64url(clientDataJson),
            transports: can.transports,
          },
        });
  if ("fault" in answer) {
    throw new Error(`caBLE: the phone's answer was not taken: ${answer.fault}`);
  }
  return answer;
};

/** The page's request as the person's own browser makes it again (core `PasskeyCreation`). */
const requestOf = (options: CreationOptions): PasskeyCreation => {
  const { extensions } = options;
  const {
    appIdExclude,
    credentialProtectionPolicy,
    credProps,
    enforceCredentialProtectionPolicy,
    minPinLength,
  } = extensions;
  const { attestation, authenticatorSelection, excludeCredentials, timeout } =
    options;
  return {
    type: "create",
    ceremony: randomUUID(),
    challenge: options.challenge,
    extensions: {
      ...(appIdExclude ? { appidExclude: appIdExclude } : {}),
      ...(credentialProtectionPolicy ? { credentialProtectionPolicy } : {}),
      ...(credProps ? { credProps } : {}),
      ...(enforceCredentialProtectionPolicy
        ? { enforceCredentialProtectionPolicy }
        : {}),
      ...(minPinLength ? { minPinLength } : {}),
    },
    pubKeyCredParams: options.pubKeyCredParams,
    rp: options.rp,
    user: options.user,
    ...(attestation ? { attestation } : {}),
    ...(authenticatorSelection ? { authenticatorSelection } : {}),
    ...(excludeCredentials ? { excludeCredentials } : {}),
    ...(timeout === undefined ? {} : { timeout }),
  };
};

/** The new passkey a page asked for with `details`, the options as the proxy gave them; the error the page gets at once where neither way could make it. */
export const creationOf = (
  details: unknown
): PasskeyAct | { error: CeremonyError } => {
  const options = CreationOptions.parse(details);
  const { extensions, rp, timeout } = options;
  if (extensions.largeBlob?.support === "required") {
    return { error: REFUSED };
  }
  const caller = extensions.remoteDesktopClientOverride;
  const what = `the new passkey for ${rp.id}`;
  return {
    what,
    caller,
    creates: true,
    timeout,
    request: canAskHere(caller) ? requestOf(options) : undefined,
    byPhone: (phone) =>
      makeOnPhone(options, phone).catch((refusal: unknown) => {
        if (!(refusal instanceof CtapRefusal)) {
          throw refusal;
        }
        console.info(`[passkey] ${what}: ${refusal.message}`);
        return { error: REFUSALS.get(refusal.status) ?? REFUSED };
      }),
    fromHere: (answer) => {
      if ("excluded" in answer) {
        return { error: EXCLUDED };
      }
      return "attestationObject" in answer.response
        ? registered(options, { ...answer, response: answer.response })
        : { fault: "it holds no new passkey" };
    },
  };
};
