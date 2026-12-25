/**
 * The installer's wait for its machine to join (binary-install.ts
 * `setupBinary`, `rejoinBinary`): the hub asked, as this machine, until it
 * lists the machine online. Its own module, importing nothing of service.ts
 * (it reads where it runs from as it loads), so whatever runs the wait, a
 * probe's stand-in for an install included, runs this very code.
 */
import { hostname } from "node:os";
import { machineFetch } from "@cawco/agent/machine-fetch";
import { agentEndsWatch } from "@cawco/agent/service-manager/agent-ends";
import { type Bounded, readWithin } from "@cawco/core/bounded";
import {
  INSTALL_CODE_ENV,
  INSTALL_CODE_HEADER,
  INSTALL_LIST_LIMIT_MS,
} from "@cawco/core/install";
import { INSTALL_STEP_PREFIX, JOIN_WAIT_STEP } from "@cawco/core/join";
import { machineId } from "@cawco/core/machine-id";
import {
  machineKeyPath,
  readMachineKey,
  refusalSince,
} from "@cawco/core/machine-key";
import type { AgentRow } from "@cawco/core/protocol";
import { unhandled } from "@cawco/core/unhandled";
import { connectWords } from "@cawco/core/words/connect";
import { dataOf, HubNotAnswering, hubClient, reached } from "@cawco/hub/client";

// @limit measured: the install list's own limit (INSTALL_LIST_LIMIT_MS)
const JOIN_TIMEOUT_MS = INSTALL_LIST_LIMIT_MS;
const LOCAL_NETWORK_URL =
  /^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/u;

/**
 * This machine's own row, as this machine (core machine-key.ts): a hub that
 * requires paired devices answers it to the admitted machine, and tells one
 * it has not admitted yet that it must pair. Within 5 s, body and all.
 * An install by a command names its one-time code on every read (the
 * installer hands it over in {@link INSTALL_CODE_ENV}): the hub ties this
 * machine to that install, and admits it, the command being the person's
 * say-so.
 */
const readOwnRow = (
  hubUrl: string,
  id: string
): Promise<Bounded<{ pairing: string | null; row?: AgentRow }>> =>
  readWithin(5000, async (signal) => {
    const code = process.env[INSTALL_CODE_ENV];
    const answer = reached(
      await hubClient(hubUrl, (url, init) =>
        machineFetch(url, {
          ...init,
          signal,
          ...(code
            ? { headers: { ...init.headers, [INSTALL_CODE_HEADER]: code } }
            : {}),
        })
      )
        .api.agents({ machineId: id })
        .get()
    );
    const pairing = answer.response.headers.get("x-cawco-pairing");
    if (answer.error) {
      return { pairing };
    }
    try {
      return { pairing, row: dataOf(answer) };
    } catch (error) {
      if (error instanceof HubNotAnswering) {
        return { pairing };
      }
      throw error;
    }
  });

/** Throws what ends the wait before the hub lists this machine: the hub's refusal of it since `since`, or its own agent that doesn't stay up. */
const endsTheWait = async (
  hubUrl: string,
  since: number,
  agentEnds: ReturnType<typeof agentEndsWatch>
): Promise<void> => {
  const refused = refusalSince(since);
  if (refused) {
    throw new Error(
      `The agent started, and ${hubUrl} answered: ${refused} Nothing joined.`
    );
  }
  const ends = await agentEnds();
  if (ends) {
    throw new Error(
      connectWords.agentKeepsEnding({
        ...ends,
        // On a Mac an install that failed takes its agent's log with it.
        ...(process.platform === "linux"
          ? { read: "journalctl --user -u cawco-agent -n 50" }
          : {}),
      })
    );
  }
};

/**
 * Until the hub lists this machine online. A hub that holds it for the
 * person (it requires paired devices, and this machine holds no key it
 * admitted) is waited on for as long as the person takes: the wait says so
 * once, and ends when they admit the machine (it comes online) or refuse it
 * (the agent keeps the hub's words, core machine-key.ts `refusalSince`), or
 * when the hub holds this computer as a machine whose key this CawCo has not,
 * or when this machine's own agent keeps ending (agent
 * service-manager/agent-ends.ts), which the hub never hears from: nobody is
 * shown an Admit for either. A machine that holds a key (an SSH add wrote it one) is no machine admission
 * applies to: a hub that will not take its key is said as that, after the
 * join's own deadline, never as a wait for an Admit nobody is shown.
 */
export async function awaitJoined(hubUrl: string): Promise<void> {
  const id = await machineId();
  // Its own step, so an add that fails here names this wait, never the
  // service step before it (hub installs.ts reads the last step).
  console.log(`${INSTALL_STEP_PREFIX}${JOIN_WAIT_STEP}`);
  const since = Date.now();
  const agentEnds = agentEndsWatch();
  const deadline = since + JOIN_TIMEOUT_MS;
  let waiting = false;
  let keyNotTaken = false;
  while (waiting || Date.now() < deadline) {
    const answer = await readOwnRow(hubUrl, id).catch(() => undefined);
    // Neither an unanswered read nor a refused one ends the wait: the poll asks again.
    switch (answer?.kind) {
      case undefined:
      case "unanswered":
        break;
      case "answered":
        if (answer.value.pairing === "required" && readMachineKey()) {
          keyNotTaken = true;
        } else if (answer.value.pairing === "required" && !waiting) {
          waiting = true;
          console.log(
            `${INSTALL_STEP_PREFIX}waiting to be admitted: this hub requires paired devices. Admit ${hostname()} on the dashboard's Machines list.`
          );
        }
        if (answer.value.row?.status === "online") {
          return;
        }
        break;
      default:
        unhandled("read", answer);
    }
    await endsTheWait(hubUrl, since, agentEnds);
    await Bun.sleep(1000);
  }
  if (keyNotTaken) {
    throw new Error(
      `The agent started, but ${hubUrl} did not take this machine's key (${machineKeyPath()}) and has not listed it online after ${JOIN_TIMEOUT_MS / 1000}s. Add the machine again from the hub's dashboard.`
    );
  }
  const lan = process.platform === "darwin" && LOCAL_NETWORK_URL.test(hubUrl);
  throw new Error(
    `The agent started, but ${hubUrl} has not listed this machine online after ${JOIN_TIMEOUT_MS / 1000}s.` +
      (lan
        ? " macOS does not let a background service reach local-network addresses (10.x, 172.16-31.x, 192.168.x). Join with the hub's Tailscale address instead."
        : "")
  );
}
