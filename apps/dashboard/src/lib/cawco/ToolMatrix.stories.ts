/**
 * Configure › Command-line tools' ledgers (Component Story Format 3, live):
 * the whole catalog over a fleet, ToolMatrix drawn from the machines'
 * statuses as the hub publishes them. The Antigravity CLI has its own
 * Google sign-in (core `ToolSpec.signin`), so its ledger carries a Sign-in
 * column. A sign-in under way, refused or lapsed lives in the tab, not in
 * a status: the bench at `/motion/tool-signin` draws those, and runs one.
 */
import { TOOL_CATALOG, TOOL_UPDATES_DEFAULT } from "@cawco/core/tools";
import ToolMatrix from "./ToolMatrix.svelte";
import {
  AGY_UNREAD,
  agyMissing,
  agyStatus,
  fleetMachine,
  signinFleet,
} from "./tool-signin-fixtures";

export default {
  component: ToolMatrix,
  args: {
    catalog: TOOL_CATALOG,
    policies: [],
    machines: signinFleet(),
    releases: {},
    updates: TOOL_UPDATES_DEFAULT,
  },
};

/** Eight machines, each a different sign-in state: missing, out, in, unknown, offline. */
export const EveryState = { args: {} };

/** Signed in everywhere it is installed: the quiet column, its count on the head. */
export const AllSignedIn = {
  args: {
    machines: [
      fleetMachine("m-build-box", "build-box", "linux", agyStatus("signed-in")),
      fleetMachine("m-studio", "studio-mac", "darwin", agyStatus("signed-in")),
      fleetMachine("m-cloud", "cloud-runner", "linux", agyStatus("signed-in")),
    ],
  },
};

/** Installed nowhere: the column stands empty and the head counts no sign-in. */
export const NotInstalled = {
  args: {
    machines: [
      fleetMachine("m-media", "media-box", "linux", agyMissing),
      fleetMachine("m-cloud", "cloud-runner", "linux", agyMissing),
    ],
  },
};

/** agy couldn't say: the Unknown badge, whose popover holds its words. */
export const Unknown = {
  args: {
    machines: [
      fleetMachine(
        "m-cloud",
        "cloud-runner",
        "linux",
        agyStatus("unknown", AGY_UNREAD)
      ),
      fleetMachine("m-build-box", "build-box", "linux", agyStatus("unknown")),
    ],
  },
};

/** Every machine offline: states stand without their act. */
export const Offline = {
  args: {
    machines: [
      fleetMachine(
        "m-hangar",
        "hangar",
        "linux",
        agyStatus("signed-out"),
        false
      ),
      fleetMachine(
        "m-studio",
        "studio-mac",
        "darwin",
        agyStatus("signed-in"),
        false
      ),
      fleetMachine(
        "m-cloud",
        "cloud-runner",
        "linux",
        agyStatus("unknown", AGY_UNREAD),
        false
      ),
    ],
  },
};

/** One machine, its name the longest a fleet holds. */
export const OneMachine = {
  args: {
    machines: [
      fleetMachine(
        "m-ledger",
        "ledger-build-runner-eu-west-3.internal",
        "linux",
        agyStatus("signed-out")
      ),
    ],
  },
};

/** Every harness the machines report is one this hub runs, so nothing is said under the ledgers. */
export const NoUnknownHarness = {
  args: {
    machines: [
      fleetMachine("m-build-box", "build-box", "linux", agyStatus("signed-in")),
      fleetMachine("m-cloud", "cloud-runner", "linux", agyStatus("signed-out")),
    ],
  },
};

/** build-box reports goose, which this hub can't run. */
export const OneUnknownHarness = {
  args: {
    machines: [
      {
        ...fleetMachine(
          "m-build-box",
          "build-box",
          "linux",
          agyStatus("signed-in")
        ),
        unknownHarnesses: ["goose"],
      },
      fleetMachine("m-cloud", "cloud-runner", "linux", agyStatus("signed-out")),
    ],
  },
};

/** Two machines report harnesses this hub can't run, one of them three with long names. */
export const ManyUnknownHarnesses = {
  args: {
    machines: [
      {
        ...fleetMachine(
          "m-ledger",
          "ledger-build-runner-eu-west-3.internal",
          "linux",
          agyStatus("signed-in")
        ),
        unknownHarnesses: [
          "cursor-agent-headless-preview",
          "gemini-cli-enterprise-workspace",
          "amazon-q-developer-terminal",
        ],
      },
      {
        ...fleetMachine(
          "m-studio",
          "studio-mac",
          "darwin",
          agyStatus("signed-out")
        ),
        unknownHarnesses: ["goose"],
      },
    ],
  },
};
