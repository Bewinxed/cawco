/**
 * Fleet's Machines section (Component Story Format 3, live components), its
 * machines written into the stores the list reads: a Linux machine that
 * refuses to make a workspace's sandbox, and one that makes it.
 */
import {
  workspaceRefusalLine,
  workspaceViewWords,
} from "@cawco/core/words/workspace-needs";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import MachinesLive from "./machines-live.svelte";
import { machine } from "./sidebar-fixture";
import { boardState, holdMachines } from "./stores/board.svelte";

/** AppArmor's refusal on an Ubuntu 24.04 machine, as its agent reports it (agent boundary/host-needs.ts). */
const COMMAND =
  // biome-ignore lint/plugin/no-system-path: mock data, the command an agent reports for its own machine; nothing here runs it.
  "echo 'abi <abi/4.0>, profile bwrap /usr/bin/bwrap flags=(unconfined) { userns, }' | sudo tee /etc/apparmor.d/cawco-bwrap >/dev/null && sudo apparmor_parser -r /etc/apparmor.d/cawco-bwrap";
// biome-ignore lint/plugin/no-system-path: mock data, the same report's program.
const { why, wayOut } = workspaceViewWords.apparmor("/usr/bin/bwrap");

/** The fleet's two machines, `build-box` able to hold a workspace or refusing to. */
const stand = (refused: boolean): void => {
  const now = Date.now();
  holdMachines([
    machine("m-studio-mac", "studio-mac", "darwin", "online", now),
    {
      ...machine("m-build-box", "build-box", "linux", "online", now),
      machineCapabilities: {
        at: now,
        platform: "linux",
        items: [
          refused
            ? {
                id: "workspace",
                available: false,
                installCommand: COMMAND,
                blocked: {
                  why: workspaceRefusalLine("machine", why, wayOut),
                  said: "bwrap: setting up uid map: Permission denied",
                },
              }
            : { id: "workspace", available: true, installCommand: "" },
        ],
      },
    },
  ]);
  boardState.fleetRead = true;
  boardState.liveRead = true;
};

export default {
  title: "Fleet/Machines",
  component: MachinesLive,
  async beforeEach() {
    await standHub({});
  },
};

/** build-box can't make a delegate's workspace, and its row says how to allow it. */
export const Refused = { beforeEach: () => stand(true) };

/** Every machine can hold a workspace, so no row says anything. */
export const Well = { beforeEach: () => stand(false) };
