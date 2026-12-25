/**
 * A machine's key and the proofs made with it (hub-auth.ts says who calls
 * the hub). The key is 32 random bytes the hub minted when the person
 * admitted the machine, sent once over that machine's socket and kept in
 * `machine-key` beside its `config.json` (0600), a credential store every
 * workspace boundary hides (core workspace-policy.ts `credentialStores`).
 * After that it never crosses the wire: the machine answers a nonce the hub
 * sent on its socket ({@link socketProof}) and signs what it asks over HTTP
 * ({@link httpProof}).
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { MACHINE_PROOF_HEADER } from "./hub-auth";
import { cawcoConfigDir } from "./paths/roots";
import {
  readTextRecordSync,
  writeStateFile,
  writeStateFileSync,
} from "./state-file";

/** Where a machine keeps its key. */
export const machineKeyPath = (): string =>
  join(cawcoConfigDir(), "machine-key");

/** Readable by its owner and nobody else. */
const KEY_MODE = 0o600;

/**
 * Where the agent keeps the hub's last refusal of this machine, the person's
 * (hub hub-auth.ts `refuse`) or a key it did not prove (hub server.ts
 * `registerProven`): the install's wait for its admission reads it, the
 * agent being the one on the hub's socket.
 */
export const machineRefusalPath = (): string =>
  join(cawcoConfigDir(), "admission-refused.json");

/** This machine was refused, in the hub's words: kept for the install that waits on the answer. */
export const writeMachineRefusal = (
  message: string,
  path = machineRefusalPath()
): Promise<void> =>
  writeStateFile(path, `${JSON.stringify({ at: Date.now(), message })}\n`, {
    mode: KEY_MODE,
  });

/** The hub's words for its refusal of this machine at `since` or later; undefined when none came since. */
export const refusalSince = (
  since: number,
  path = machineRefusalPath()
): string | undefined => {
  const text = readTextRecordSync(path);
  if (!text) {
    return;
  }
  const said = z
    .object({ at: z.number(), message: z.string() })
    .safeParse(JSON.parse(text));
  return said.success && said.data.at >= since ? said.data.message : undefined;
};

/** This machine's key, or undefined before it was admitted. */
export const readMachineKey = (path = machineKeyPath()): string | undefined =>
  readTextRecordSync(path)?.trim() || undefined;

/** Keeps the key the hub handed this machine when the person admitted it. */
export const writeMachineKey = (
  key: string,
  path = machineKeyPath()
): Promise<void> => writeStateFile(path, `${key}\n`, { mode: KEY_MODE });

/**
 * {@link writeMachineKey}, done before it returns: the agent keeps the key
 * the person's Admit hands it before it reads anything more off the socket,
 * and the hub closes that socket next (agent daemon.ts `admission`).
 */
export const writeMachineKeySync = (
  key: string,
  path = machineKeyPath()
): void => writeStateFileSync(path, `${key}\n`, { mode: KEY_MODE });

const mac = (key: string, text: string): string =>
  createHmac("sha256", Buffer.from(key, "base64url"))
    .update(text)
    .digest("base64url");

/** Whether two macs are the same, in constant time. */
export const sameMac = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * The answer to the nonce the hub sent on a machine's socket:
 * `HMAC(machineKey, nonce ‖ hubId ‖ machineId)`. A hub that did not send the
 * nonce learns nothing it can replay.
 */
export const socketProof = (
  key: string,
  nonce: string,
  hubId: string,
  machineId: string
): string => mac(key, `cawco-socket\n${nonce}\n${hubId}\n${machineId}`);

/**
 * A machine's proof of one HTTP request: its time, a nonce of its own, its
 * method and path, to one hub. The hub takes each proof once, within
 * MACHINE_PROOF_SKEW_MS of its time.
 */
export const httpProof = (
  key: string,
  request: {
    at: number;
    hubId: string;
    machineId: string;
    method: string;
    nonce: string;
    path: string;
  }
): string =>
  mac(
    key,
    `cawco-http\n${request.at}\n${request.nonce}\n${request.method.toUpperCase()}\n${request.path}\n${request.hubId}\n${request.machineId}`
  );

/**
 * The header that proves this machine to the hub `hubId` for one request
 * (`<machineId> <unix ms> <nonce> <mac>`), or none before the machine was
 * admitted. A hub in trusted mode takes the request without it.
 */
export const machineProofHeaders = (
  machineId: string,
  hubId: string | undefined,
  method: string,
  url: string
): Record<string, string> => {
  const key = readMachineKey();
  if (!(key && hubId)) {
    return {};
  }
  const at = Date.now();
  const nonce = randomBytes(12).toString("base64url");
  const path = new URL(url).pathname;
  return {
    [MACHINE_PROOF_HEADER]: `${machineId} ${at} ${nonce} ${httpProof(key, { at, hubId, machineId, method, nonce, path })}`,
  };
};
