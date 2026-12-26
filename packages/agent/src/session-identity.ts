import { hubClient, refusalText, unwrap } from "@cawco/hub/client";
import { delegationHubUrl } from "./delegation";
import { HubUnanswered, hubAnswer } from "./hub-away";

/**
 * The hub refused the credential an ACK carried (HTTP 401): it does not know
 * it, so nothing the session's CawCo tools send reaches the hub.
 */
export class CredentialUnknown extends Error {}

const NOT_ACKNOWLEDGED = "Session credential installation was not acknowledged";

/**
 * ACK only after the harness has verified its live config or installed tool
 * closures. A failure is never sent here: it is authenticated by the very
 * credential that failed, so it is the spawn's failure, reported on the
 * agent's own socket. A credential the hub does not know is refused with
 * {@link CredentialUnknown}; any other answer of the hub's is thrown as it
 * said it. The hub away (a restart) and the hub's own failure (a 500: its
 * record of the ACK failed, not the credential) are waited through
 * ({@link hubAnswer}):
 * the ACK is idempotent at the hub, which answers `installed` for one it
 * holds, so a try the hub took but whose answer was lost is the same ACK.
 */
export const acknowledgeSessionCredential = async (
  credential: string
): Promise<void> => {
  const answer = await hubClient(delegationHubUrl(), (url, init) =>
    hubAnswer(
      url,
      {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${credential}` },
      },
      15_000,
      NOT_ACKNOWLEDGED
    )
  ).api["session-identities"].ack.post({});
  unwrap(answer, (refusal) => {
    const said = `${NOT_ACKNOWLEDGED}: ${refusalText(refusal)}`;
    return refusal.status === 401
      ? new CredentialUnknown(said)
      : new Error(said);
  });
};

/**
 * {@link acknowledgeSessionCredential} for the credential a running session is
 * given in place of the one it has: refused by the hub, it throws, and the
 * session goes on with the old one. With no answer from the hub in all that
 * time the session goes on with the new one, which the hub takes whichever
 * came of the ACK: it knows a credential from its minting (hub
 * session-identity.ts `resolve`), and one it took the ACK of has revoked the
 * old. The hub sees by its own record whether the ACK came, and mints the
 * next when it didn't (hub server.ts `installSessionIdentity`).
 */
export const acknowledgeReplacement = async (
  credential: string
): Promise<void> => {
  try {
    await acknowledgeSessionCredential(credential);
  } catch (error) {
    if (!(error instanceof HubUnanswered)) {
      throw error;
    }
    console.warn(
      `[agent] ${error.message} The session goes on with the new credential.`
    );
  }
};
