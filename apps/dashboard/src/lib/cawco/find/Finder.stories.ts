/**
 * Jump's finder (FinderCard) as its card holds it, on a hub where most of
 * the machines gave no answer (Component Story Format 3, live components).
 */
import { HttpResponse, http } from "msw";
import { standHub } from "../hub/hub-fixture";
import FinderCard from "./FinderCard.svelte";
import type { FindAnswer } from "./find-client";

const machine = (name: string, answered: boolean) => ({
  answered,
  indexAgeMs: answered ? 0 : null,
  indexedThrough: null,
  indexing: false,
  machineId: `m-${name}`,
  name,
  reason: answered ? null : "it is offline",
  tookMs: answered ? 40 : null,
  unreadTranscripts: 0,
});

/** One machine of five answered. */
const MOSTLY_AWAY: FindAnswer = {
  coverage: {
    asked: true,
    machines: [
      machine("obelisk", true),
      ...["obsidian", "lumen", "quarry", "marlin"].map((name) =>
        machine(name, false)
      ),
    ],
  },
  leftOut: [],
  next: null,
  query: "reminder",
  results: [
    {
      children: { count: 0 },
      cwd: "/srv/cockpit",
      dir: "cockpit",
      handle: "cockpit#f3a91c2e",
      harness: "claude",
      id: "f3a91c2e-7b40-4d1e-9a52-0c6e8d417b93",
      instanceId: "f3a91c2e-7b40-4d1e-9a52-0c6e8d417b93",
      kind: "conversation",
      lastActivity: null,
      lastReport: null,
      machine: { id: "m-obelisk", name: "obelisk" },
      matched: ["title"],
      moments: [],
      parent: null,
      project: null,
      purpose: null,
      role: "session",
      score: 1,
      sessionId: null,
      state: "sleeping",
      task: null,
      title: "Send the overdue reminder",
    },
  ],
  timing: { namesMs: 4, transcriptsMs: 1500 },
};

/** What the canvas hands a play, as much of it as typing takes. */
interface Play {
  canvas: { querySelectorAll: (selector: string) => Element[] };
  userEvent: {
    type: (element: Element, text: string) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

/** The word typed, and the machines' answer in. */
const typed = async ({ canvas, userEvent }: Play): Promise<void> => {
  const [field] = canvas.querySelectorAll('input[role="combobox"]');
  if (!field) {
    throw new Error("no field on the page");
  }
  await userEvent.type(field, "reminder");
  await userEvent.wait(1500);
};

export default {
  title: "Find/Finder",
  component: FinderCard,
  args: { onclose: () => undefined },
  parameters: { viewport: 1440 },
  async beforeEach() {
    await standHub({
      http: [http.get("*/api/find", () => HttpResponse.json(MOSTLY_AWAY))],
    });
  },
};

/** Four machines of five gave no answer: named, with Retry. */
export const MachinesAway = { play: typed };

/** The same on a phone, where the names take lines of their own. */
export const MachinesAwayPhone = {
  args: { phone: true },
  play: typed,
  parameters: { viewport: 390 },
};
