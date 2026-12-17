/**
 * A project's board while Caw sets it up (Component Story Format 3, live
 * components): his draft as the board it becomes, and his open setup
 * questions over its stages, the starting set he proposes among them,
 * each answered where it stands.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { PlaceAskDraft } from "./place-ask.svelte";
import SetupBoard from "./SetupBoard.svelte";
import {
  PR_AIM,
  PR_ASKS,
  PR_DELEGATES,
  PR_DRAFT,
  PR_NAME,
  PR_SET_ASK,
} from "./setup.fixtures";
import SetupPlaceFrame from "./setup-place-frame.svelte";

const noop = () => undefined;

export default {
  title: "Onboarding/Setup board",
  component: SetupBoard,
  args: {
    name: PR_NAME,
    aim: PR_AIM,
    stages: PR_DRAFT,
    delegates: PR_DELEGATES,
    coming: 0,
    asks: [PR_ASKS[1], PR_SET_ASK],
    onBoard: true,
    sending: false,
    problem: null,
    onaim: noop,
    onstages: noop,
    onanswercaw: noop,
    onsetup: noop,
  },
  parameters: { viewport: 1440 },
  // The hub reached (hub/hub-fixture.ts): the page's socket met at the
  // network's edge, its board sent.
  async beforeEach() {
    await standHub({});
  },
};

/** Caw has drafted the stages and asks two things: which accounts it posts from, and the skills and servers its sessions start with. */
export const QuestionAndStartingSet = {};

/** Only the starting set is left to answer. */
export const StartingSetAlone = { args: { asks: [PR_SET_ASK] } };

/** The project has no folder yet: the board asks where its work runs, under his question. */
export const WhereItsWorkRuns = {
  component: SetupPlaceFrame,
  args: {
    asks: [PR_ASKS[1]],
    ask: {
      machines: [
        {
          id: "m-atlas",
          name: "atlas",
          online: true,
          os: "linux-x64",
          home: "/home/mara",
        },
        {
          id: "m-kestrel",
          name: "kestrel",
          online: false,
          os: "darwin-arm64",
          home: "/Users/mara",
        },
      ],
      draft: new PlaceAskDraft(
        {
          connect: () => Promise.resolve(),
          make: () => Promise.resolve(),
          previewExisting: () => Promise.reject(new Error("No folder there.")),
          previewNew: () =>
            Promise.resolve({
              approved: null,
              forecast: { state: "ready", lines: ["A new, empty folder."] },
            }),
        },
        PR_NAME,
        { machineId: "m-atlas", path: null }
      ),
    },
  },
};
