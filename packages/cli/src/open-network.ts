/**
 * `cawco open-network`: the step the hub runs, from its own build, once the
 * person opens it to their networks (hub open-network.ts, which checks who
 * asked). Every part of CawCo binds what the hub's record says as it starts
 * (core hub-listens.ts), so this moves the record and starts them again:
 *
 * 1. the dashboard's sockets, which the service manager holds, are moved to
 *    every address. This is the one step that can be refused (another
 *    program on the port), so it is first: refused, they go back to this
 *    computer alone and nothing else has changed;
 * 2. the record is written. A stop before it leaves the hub answering here
 *    alone, and the next unit refresh puts the sockets back with it;
 * 3. the preview server, then the hub, are restarted. Sessions run in the
 *    machine's session keeper, which is not touched.
 *
 * The hub's restart ends this command with it, being a child of the hub: the
 * service manager carries the restart out, whoever asked.
 */
import {
  HERE_HOST,
  keepListens,
  keptListens,
  NETWORK_HOST,
} from "@cawco/core/hub-listens";
import { listensWords } from "@cawco/core/words/listens";
import type { ServiceOptions } from "./service";
import { service, servicePid } from "./service";

export const openToNetwork = async (
  binaryLayout: ServiceOptions["binaryLayout"]
): Promise<void> => {
  if ((await servicePid("hub")) !== process.ppid) {
    throw new Error(listensWords.notAService);
  }
  if (keptListens() === undefined) {
    throw new Error(
      "this hub keeps no record of where it answers, so it answers its networks already."
    );
  }
  const options = {
    follow: false,
    force: false,
    mode: "prod" as const,
    note: (line: string) => console.log(line),
    whenIdle: false,
    ...(binaryLayout ? { binaryLayout } : {}),
  };
  const moveDashboard = async (host: string): Promise<void> => {
    process.env.HOST = host;
    await service("install", { ...options, ids: ["dashboard"] });
  };
  try {
    await moveDashboard(NETWORK_HOST);
  } catch (error) {
    await moveDashboard(HERE_HOST);
    throw error;
  }
  keepListens("network");
  await service("restart", { ...options, ids: ["preview", "hub"] });
};
