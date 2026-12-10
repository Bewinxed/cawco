/** The socket a presented artifact follows its session on, outside that session's panel. */

/**
 * The socket a presented artifact in a task's review (the dashboard's
 * tasks/stage/ArtifactStage.svelte) follows the session that made it on,
 * `<path><artifactId>`: the hub finds that session itself and names it in
 * each frame, so the stage opens it at once, with no read before it. It
 * also carries the stage's `fs` envelopes (a page's place picker browsing a
 * machine's folders), answered on it as on the dashboard's socket.
 */
export const ARTIFACT_SESSION_PATH = "/ws/artifact-session/";

/**
 * The codes the hub closes a presented artifact's socket with when it
 * refuses it, the close's reason being the sentence the stage shows. It
 * opens no socket again after one: what refused it stays true until the
 * person acts.
 */
export const ARTIFACT_SESSION_REFUSED = {
  /** The device is not paired, or its pairing was removed. */
  unpaired: 4401,
  /** The artifact was deleted, or the session that made it was. */
  gone: 4404,
} as const;

/**
 * The tab's answer to a question an agent asked on its artifact's elements
 * (core element-asks.ts): the person's picks, by each question's text, sent
 * on this socket as the dashboard's socket sends any answer of his. The hub
 * takes it from the person's own tab alone, for a question on that tab's
 * artifact.
 */
export const ARTIFACT_ANSWER = "artifact.answer";
export interface ArtifactAnswer {
  answers: Record<string, string>;
  requestId: string;
  type: typeof ARTIFACT_ANSWER;
}
