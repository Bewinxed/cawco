/** A page's `navigator.credentials.get()`: a passkey the person has signs it in. */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { byteField, type CborMap, type Phone } from "./cable-initiator";
import {
  authenticatorDataFault,
  base64url,
  bytes,
  CallerExtension,
  canAskHere,
  clientDataFault,
  clientDataFor,
  type PasskeyAct,
  sha256,
} from "./passkey-act";

/** The options as Chromium hands them to the proxy (components/webauthn/json/value_conversions.cc `ToValue`), binary fields base64url. */
const SignInOptions = z.object({
  challenge: z.string(),
  rpId: z.string().optional(),
  allowCredentials: z
    .array(z.object({ type: z.string(), id: z.string() }))
    .optional(),
  timeout: z.number().optional(),
  userVerification: z.enum(["required", "preferred", "discouraged"]).optional(),
  extensions: CallerExtension,
});
type SignInOptions = z.infer<typeof SignInOptions>;

const CTAP_GET_ASSERTION = 0x02;

/** The CTAP2 `authenticatorGetAssertion` parameters (CTAP 2.2 §6.2.1). */
const assertionParams = (
  { allowCredentials, userVerification }: SignInOptions,
  rpId: string,
  clientDataJson: Buffer
): Map<number, unknown> => {
  const params = new Map<number, unknown>([
    [1, rpId],
    [2, sha256(clientDataJson)],
  ]);
  if (allowCredentials?.length) {
    params.set(
      3,
      allowCredentials.map(({ type, id }) => ({ type, id: bytes(id) }))
    );
  }
  params.set(5, { uv: userVerification !== "discouraged" });
  return params;
};

/** The credential the proxy reads back (value_conversions.cc `GetAssertionResponseFromValue`), of a CTAP2 response (CTAP 2.2 §6.2.2). */
const assertionJson = (
  made: CborMap,
  { allowCredentials }: SignInOptions,
  clientDataJson: Buffer
): string => {
  // The credential may be left out when the allow list held exactly one.
  const only =
    allowCredentials?.length === 1 ? allowCredentials[0]?.id : undefined;
  const credentialId = byteField(made.get(1), "id") ?? (only && bytes(only));
  const authenticatorData = byteField(made, 2);
  const signature = byteField(made, 3);
  if (!(credentialId && authenticatorData && signature)) {
    throw new Error(
      "caBLE: assertion missing its credential, data or signature"
    );
  }
  const userHandle = byteField(made.get(4), "id");
  const id = base64url(credentialId);
  return JSON.stringify({
    type: "public-key",
    id,
    rawId: id,
    authenticatorAttachment: "cross-platform",
    response: {
      clientDataJSON: base64url(clientDataJson),
      authenticatorData: base64url(authenticatorData),
      signature: base64url(signature),
      ...(userHandle ? { userHandle: base64url(userHandle) } : {}),
    },
    clientExtensionResults: {},
  });
};

/** The sign-in a page asked for with `details`, the options as the proxy gave them. */
export const signInOf = (details: unknown): PasskeyAct => {
  const options = SignInOptions.parse(details);
  const { allowCredentials, challenge, timeout, userVerification } = options;
  const caller = options.extensions.remoteDesktopClientOverride;
  const rpId = options.rpId ?? new URL(caller.origin).hostname;
  return {
    what: `the sign-in to ${rpId}`,
    caller,
    creates: false,
    timeout,
    request: canAskHere(caller)
      ? {
          type: "get",
          ceremony: randomUUID(),
          challenge,
          rpId,
          ...(allowCredentials ? { allowCredentials } : {}),
          ...(timeout === undefined ? {} : { timeout }),
          ...(userVerification ? { userVerification } : {}),
        }
      : undefined,
    byPhone: async (phone: Phone) => {
      const clientDataJson = clientDataFor("webauthn.get", challenge, caller);
      const made = await phone.ask(
        CTAP_GET_ASSERTION,
        assertionParams(options, rpId, clientDataJson)
      );
      return { responseJson: assertionJson(made, options, clientDataJson) };
    },
    fromHere: (answer) => {
      if (!("response" in answer && "signature" in answer.response)) {
        return { fault: "it signs nobody in" };
      }
      const { authenticatorAttachment, id, response } = answer;
      const allowed = allowCredentials ?? [];
      const fault =
        clientDataFault(
          response.clientDataJSON,
          "webauthn.get",
          challenge,
          caller.origin
        ) ??
        authenticatorDataFault(
          bytes(response.authenticatorData),
          rpId,
          userVerification
        ) ??
        (allowed.length > 0 &&
        !allowed.some((one) => bytes(one.id).equals(bytes(id)))
          ? "its passkey is not one the site asked for"
          : undefined);
      return fault
        ? { fault }
        : {
            responseJson: JSON.stringify({
              type: "public-key",
              id,
              rawId: id,
              ...(authenticatorAttachment ? { authenticatorAttachment } : {}),
              response,
              clientExtensionResults: {},
            }),
          };
    },
  };
};
