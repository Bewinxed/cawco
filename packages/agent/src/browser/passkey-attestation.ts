/**
 * The new passkey an attestation object holds (WebAuthn §6.5): its id and its
 * public key, read as Chromium reads them (device/fido attested_credential_data.cc,
 * public_key.cc), which compares what the proxy answers with its own reading
 * and leaves the page waiting where the two differ.
 */
import { createPublicKey, type webcrypto } from "node:crypto";
import { decode, decodeFirst } from "cborg";
import { byteField, type CborMap } from "./cable-initiator";
import { AUTHENTICATOR_DATA_BYTES, base64url, hasFlag } from "./passkey-act";

interface Attested {
  /** The COSE algorithm its key signs with. */
  algorithm: number;
  authenticatorData: Buffer;
  credentialId: Buffer;
  /** Its key as DER SubjectPublicKeyInfo; undefined for a kind this doesn't read, which a page is told as null (WebAuthn §5.2.1.1). */
  publicKey: Buffer | undefined;
}

const HAS_CREDENTIAL = 0b100_0000;
const HAS_EXTENSIONS = 0b1000_0000;
const AAGUID_BYTES = 16;

/** COSE key types (RFC 9053 §7) and the labels their parts stand at. */
const KEY = { okp: 1, ec2: 2, rsa: 3 } as const;
const LABEL = { kty: 1, alg: 3, crv: -1, x: -2, y: -3, n: -1, e: -2 };
const EC_CURVES = new Map<unknown, string>([
  [1, "P-256"],
  [2, "P-384"],
]);
const ED25519 = 6;

/** Algorithms Chromium takes no answer for without its key's DER (value_conversions.cc). */
const NEEDS_DER = new Set([-7, -8]);

const jwkOf = (cose: CborMap): webcrypto.JsonWebKey | undefined => {
  const part = (label: number): string =>
    base64url(byteField(cose, label) ?? Buffer.alloc(0));
  const crv = cose.get(LABEL.crv);
  switch (cose.get(LABEL.kty)) {
    case KEY.ec2: {
      const curve = EC_CURVES.get(crv);
      return curve
        ? { kty: "EC", crv: curve, x: part(LABEL.x), y: part(LABEL.y) }
        : undefined;
    }
    case KEY.okp:
      return crv === ED25519
        ? { kty: "OKP", crv: "Ed25519", x: part(LABEL.x) }
        : undefined;
    case KEY.rsa:
      return { kty: "RSA", n: part(LABEL.n), e: part(LABEL.e) };
    default:
      return;
  }
};

const mapFirst = (data: Buffer): [CborMap, Buffer] => {
  const [value, rest]: [unknown, Uint8Array] = decodeFirst(data, {
    useMaps: true,
  });
  if (!(value instanceof Map)) {
    throw new Error("it holds something else where a map belongs");
  }
  return [value, Buffer.from(rest)];
};

/** The passkey in authenticator data `data`. Throws, saying what is wrong, for data that holds none a browser reads. */
const attestedIn = (data: Buffer): Attested => {
  const idAt = AUTHENTICATOR_DATA_BYTES + AAGUID_BYTES + 2;
  if (data.length < idAt || !hasFlag(data, HAS_CREDENTIAL)) {
    throw new Error("it holds no new passkey");
  }
  const keyAt = idAt + data.readUInt16BE(idAt - 2);
  const [cose, rest] = mapFirst(data.subarray(keyAt));
  const after = hasFlag(data, HAS_EXTENSIONS) ? mapFirst(rest)[1] : rest;
  const algorithm = cose.get(LABEL.alg);
  if (typeof algorithm !== "number" || after.length > 0) {
    throw new Error("its new passkey can't be read");
  }
  const jwk = jwkOf(cose);
  if (!jwk && NEEDS_DER.has(algorithm)) {
    throw new Error("its new passkey's key is not its algorithm's");
  }
  return {
    algorithm,
    authenticatorData: data,
    credentialId: data.subarray(idAt, keyAt),
    publicKey:
      jwk &&
      createPublicKey({ key: jwk, format: "jwk" }).export({
        type: "spki",
        format: "der",
      }),
  };
};

/** The new passkey in `attestationObject`, or why there is none to read. */
export const attestedOf = (
  attestationObject: Buffer
): Attested | { fault: string } => {
  try {
    const object: unknown = decode(attestationObject, { useMaps: true });
    return attestedIn(byteField(object, "authData") ?? Buffer.alloc(0));
  } catch (error) {
    return { fault: error instanceof Error ? error.message : String(error) };
  }
};
