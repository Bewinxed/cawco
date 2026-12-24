/**
 * Opening the hub to its networks: the one move it makes (core
 * hub-listens.ts), and the person's own act, from a browser that stays let in.
 *
 * What listens is three processes' (the dashboard's sockets are the service
 * manager's, the previews' the preview server's, the hub's its own), and
 * each binds what the record says as it starts. So the hub hands the move to
 * a command of its own build (`cawco open-network`, cli open-network.ts),
 * which moves the dashboard's sockets, writes the record, and restarts the
 * preview server and this hub. Sessions run in the machine's session keeper
 * and are taken up by the hub that comes back, as at every update.
 *
 * A hub that answers on this computer alone requires paired devices already,
 * so whatever finds it on the network meets the pairing screen, and only a
 * paired device's own request opens it.
 */
import { join } from "node:path";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { detach } from "@cawco/core/detach";
import type { HubListens } from "@cawco/core/hub-auth";
import { NETWORK_HOST } from "@cawco/core/hub-listens";
import type { JoinAddress } from "@cawco/core/join";
import { runCaptured } from "@cawco/core/run-captured";
import { standalone } from "@cawco/core/runtime";
import { listensWords } from "@cawco/core/words/listens";
import { Elysia, problem } from "elysia";
import { addressOf } from "./client-address";
import {
  DASHBOARD_PORT,
  HUB_ALWAYS_PAIRS,
  HUB_LISTENS,
  HUB_PORT,
} from "./config";
import type { HubAuthShape } from "./hub-auth";
import { joinAddresses } from "./join";

/** What `GET /api/listens` answers. */
export interface ListensRead {
  /** The dashboard on each network this computer is on: where other devices open it, or would once it is opened. */
  addresses: JoinAddress[];
  /** A hub made with a record of where it answers, which always pairs (config.ts `HUB_ALWAYS_PAIRS`); one from before, whose `network` is wherever its HOST put it, does not. */
  alwaysPairs: boolean;
  listens: HubListens;
  /** It is being opened now. */
  opening: boolean;
  /** Why the last opening did not happen; null when none failed. */
  problem: string | null;
}

/** This build's `cawco`: the binary itself, or the checkout's entry under this Bun. */
const cawco = (): string[] =>
  standalone
    ? [process.execPath]
    : [process.execPath, join(import.meta.dir, "../../cli/src/cli.ts")];

/** What a failed command said last on stderr, as the CLI words a failure (cli.ts `failure`). */
const FAILURE_PREFIX = /^cawco: /u;

export const openNetworkRoutes = (hubAuth: Pick<HubAuthShape, "callerOf">) => {
  const listens: HubListens = HUB_LISTENS ?? "network";
  let opening = false;
  let said: string | null = null;

  /** The move, run by a command that ends this hub as its last step: one that comes back here failed, and says why. */
  const open = async (): Promise<void> => {
    try {
      const ran = await runCaptured([...cawco(), "open-network"], {
        env: {
          ...process.env,
          HOST: NETWORK_HOST,
          [CAWCO_ENV.hubPort]: String(HUB_PORT),
        },
      });
      if (ran.code !== 0) {
        said =
          ran.stderr
            .trim()
            .split("\n")
            .find((line) => FAILURE_PREFIX.test(line))
            ?.replace(FAILURE_PREFIX, "") ??
          `cawco open-network ended with ${ran.code}`;
        console.error(`[listens] not opened to the network: ${ran.stderr}`);
      }
    } finally {
      opening = false;
    }
  };

  return new Elysia()
    .get("/api/listens", async (): Promise<ListensRead> => ({
      addresses: await joinAddresses(DASHBOARD_PORT),
      alwaysPairs: HUB_ALWAYS_PAIRS,
      opening,
      problem: said,
      listens,
    }))
    .post("/api/listens/open", ({ request, server }) => {
      if (listens === "network") {
        return HUB_LISTENS === null && process.env.HOST !== undefined
          ? problem(409, {
              code: "listens-set-by-host",
              detail: listensWords.fixedByHost,
            })
          : { opening: false };
      }
      const caller = hubAuth.callerOf(request, addressOf(server, request));
      if (!opening) {
        opening = true;
        said = null;
        console.log(
          `[listens] "${caller.kind === "owner" ? caller.device?.name : caller.kind}" opens this hub to its networks`
        );
        detach(open(), "open the hub to its networks");
      }
      return { opening: true };
    });
};
