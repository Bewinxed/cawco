/**
 * The session a command of this CLI runs in, and its credential: read from the
 * file the session's environment names (agent session-credential.ts) each
 * time it is needed, so one replaced while the session runs is the one sent.
 */
import { readFileSync } from "node:fs";
import { isGone } from "@cawco/core/absent";
import { CAWCO_ENV, readEnv } from "@cawco/core/cawco-env";

/** The session's credential can't be read, in words for whoever ran the command. */
class SessionCredentialUnread extends Error {}

/** This session's credential; none outside a session. */
export const sessionCredential = (): string | undefined => {
  const file = readEnv(CAWCO_ENV.sessionCredentialFile);
  if (!file) {
    // A session a build up to 0.1.21 started, or one started while such a
    // build may come back. Goes in 0.1.23.
    return readEnv(CAWCO_ENV.sessionCredential)?.trim() || undefined;
  }
  let held: string;
  try {
    held = readFileSync(file, "utf8").trim();
  } catch (error) {
    throw new SessionCredentialUnread(
      isGone(error)
        ? "the session this command was started in has ended or was started again, so its credential is gone; run it from a session that runs now"
        : `this session's credential could not be read: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  return held || undefined;
};

/** Whether this command runs in a session, whose transcript holds what passes through it. */
export const inSession = (): boolean =>
  [
    CAWCO_ENV.instanceId,
    CAWCO_ENV.sessionCredentialFile,
    CAWCO_ENV.sessionCredential,
  ].some((name) => Boolean(readEnv(name)));
