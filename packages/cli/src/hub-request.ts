/**
 * What this machine's user asks the hub running here for, through the folder
 * beside its database (core paths/hub.ts `hubRequestsDir`, hub
 * hub-requests.ts). Only that user, and the hub, read or write it: that is
 * the whole of the proof, and it is one no request over the network can
 * give, loopback's included (another machine's agent, an SSH forward and a
 * tunnel all arrive on it).
 *
 * That user can already open the database (hub-auth audit §3.4): this adds
 * no reach a session on the hub's machine does not have, and a workspace
 * boundary hides the database's folder from every boundaried session.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { databaseHolder } from "@cawco/core/db-lock";
import {
  type HubRequestAnswer,
  type HubRequestKind,
  hubAnswerPath,
  hubRequestPath,
  hubRequestsDir,
} from "@cawco/core/paths/hub";
import { HubRequestAnswerSchema } from "@cawco/core/stored-shapes";

/** Thrown when the hub here did not do it: a sentence for the person. */
export class HubRequestError extends Error {}

/** How long the running hub has to answer: it answers in milliseconds, so past this it is stuck. */
const ANSWER_WITHIN_MS = 30_000;
/** How often the answer, and the hub's life, are looked at. */
const LOOK_EVERY_MS = 100;

/**
 * The hub that holds the database at `path` asked for `kind`, and its
 * answer; `gone` when it ended before it answered (the request taken back).
 * An answer of failure, or none in time, throws.
 */
export const askHub = async (
  path: string,
  kind: HubRequestKind
): Promise<Extract<HubRequestAnswer, { ok: true }> | "gone"> => {
  const id = crypto.randomUUID();
  const request = hubRequestPath(path, kind, id);
  const answer = hubAnswerPath(path, id);
  await mkdir(hubRequestsDir(path), { recursive: true, mode: 0o700 });
  await writeFile(request, "", { mode: 0o600, flag: "wx" });
  const end = Date.now() + ANSWER_WITHIN_MS;
  try {
    for (;;) {
      const said = await readFile(answer, "utf8").catch(() => undefined);
      if (said !== undefined) {
        await rm(answer, { force: true });
        const answered = HubRequestAnswerSchema.parse(JSON.parse(said));
        if ("error" in answered) {
          throw new HubRequestError(
            `the hub on this machine could not do that: ${answered.error}`
          );
        }
        return answered;
      }
      if ((await databaseHolder(path)) === undefined) {
        return "gone";
      }
      if (Date.now() > end) {
        throw new HubRequestError(
          `the hub on this machine did not answer within ${ANSWER_WITHIN_MS / 1000}s: restart it with \`cawco service restart hub\` and run this again.`
        );
      }
      await Bun.sleep(LOOK_EVERY_MS);
    }
  } finally {
    await rm(request, { force: true });
  }
};
