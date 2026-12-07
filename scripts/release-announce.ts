/**
 * The last step of a published release, shared by release.ts and
 * republish.ts: the hub on this host told the release is up. When it fails
 * the build is already published, and `ship.sh --republish` refuses a
 * published version: once the hub answers, run {@link announce} alone with
 * that version's release.json.
 */

import { machineFetch } from "../packages/agent/src/machine-fetch";
import { readInstallation } from "../packages/core/src/binary-installation";
import { readWithin } from "../packages/core/src/bounded";
import type { ReleaseManifest } from "../packages/core/src/release-manifest";
import { hubClient, refusalText, unwrap } from "../packages/hub/src/client";

/** How long the hub has to look at its release host and answer, each ask. */
const ANNOUNCE_MS = 30_000;
/** How long the hub has to find the published build before announce fails. */
const ANNOUNCE_FOUND_MS = 60_000;
/** The first wait before asking again; each next one doubles, to {@link ANNOUNCE_WAIT_MAX_MS}. */
const ANNOUNCE_WAIT_MS = 2000;
const ANNOUNCE_WAIT_MAX_MS = 15_000;
/**
 * The hub on this host told to look at its release host now (`POST
 * /api/binary-updates/check`, as this machine), so every machine sees the
 * release at once rather than when the hub's cached release ages out (hub
 * binary-updates.ts `RELEASE_TTL_MS`). Done only when the hub names the build
 * just published: an older one is asked again, each wait longer, until
 * {@link ANNOUNCE_FOUND_MS} has passed, then the step fails naming both. A
 * hub that follows the other channel is told and says so. A host with no
 * installation names no hub, and says so.
 */
export async function announce(published: ReleaseManifest): Promise<void> {
  const installation = await readInstallation();
  if (!installation?.hubUrl) {
    console.log(
      "This host has no CawCo installation naming a hub: no hub was told of the release"
    );
    return;
  }
  const { hubUrl } = installation;
  const ask = () =>
    readWithin(ANNOUNCE_MS, (signal) =>
      hubClient(hubUrl, (url, init) =>
        machineFetch(url, { ...init, signal })
      ).api["binary-updates"].check.post()
    );
  /**
   * The hub's answer, or null while it can't answer: a hub on this host
   * takes the release and restarts into it, so a check that goes unanswered
   * or finds no hub listening is asked again, as an older version is.
   */
  const check = async (): Promise<{
    channel: string;
    version: string;
  } | null> => {
    let asked: Awaited<ReturnType<typeof ask>>;
    try {
      asked = await ask();
    } catch (error) {
      console.log(
        `The hub at ${hubUrl} could not be reached (${error instanceof Error ? error.message : String(error)})`
      );
      return null;
    }
    if (asked.kind === "unanswered") {
      console.log(
        `The hub at ${hubUrl} did not answer the release check within ${ANNOUNCE_MS / 1000} s`
      );
      return null;
    }
    return unwrap(
      asked.value,
      (refusal) =>
        new Error(
          `The hub at ${hubUrl} answered the release check ${refusal.status}: ${refusalText(refusal)}`
        )
    );
  };
  const started = Date.now();
  let wait = ANNOUNCE_WAIT_MS;
  for (;;) {
    const answer = await check();
    const found = answer?.version ?? "no answer";
    if (answer && answer.channel !== published.channel) {
      const follows = answer.channel;
      console.log(
        `The hub at ${hubUrl} follows ${follows}, not ${published.channel}: it found ${found}`
      );
      return;
    }
    if (answer && found === published.version) {
      console.log(`The hub at ${hubUrl} found ${found}`);
      return;
    }
    const left = ANNOUNCE_FOUND_MS - (Date.now() - started);
    if (left <= 0) {
      throw new Error(
        `The hub at ${hubUrl} still found ${found} ${Math.round((Date.now() - started) / 1000)} s after ${published.version} was published`
      );
    }
    console.log(
      `The hub at ${hubUrl} found ${found}, not ${published.version} yet: asking again in ${Math.round(Math.min(wait, left) / 1000)} s`
    );
    await Bun.sleep(Math.min(wait, left));
    wait = Math.min(wait * 2, ANNOUNCE_WAIT_MAX_MS);
  }
}
