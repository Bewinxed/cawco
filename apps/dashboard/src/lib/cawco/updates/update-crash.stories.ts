/**
 * A build that keeps crashing after its update was kept (Component Story
 * Format 3): what the person is told, in Caw's panel among what stands there
 * on a normal day, and on the machine's row. The fleet and the stores it
 * stands in are each story's own (update-crash-fixture.ts).
 */
import UpdateCrashLive from "./update-crash-live.svelte";

type Situation = Parameters<
  typeof import("./update-crash-fixture").standCrash
>[0];

const standing = (situation: Situation) => async () => {
  await import("#lib/cawco/bar-glass.svelte.js");
  const { standCrash } = await import("./update-crash-fixture.js");
  await standCrash(situation);
};

export default {
  title: "Updates/A build that keeps crashing",
  component: UpdateCrashLive,
  parameters: { viewport: 1440 },
};

/** It went back by itself, and nothing is lost. */
export const WentBack = { beforeEach: standing({ part: "agent" }) };

/** The same on the only machine I have. */
export const WentBackAlone = {
  beforeEach: standing({ part: "agent", alone: true }),
};

/** It stays, for the update changed my data, and the next version installs by itself. */
export const Stays = {
  beforeEach: standing({ part: "hub", stays: "database" }),
};

/** The same, where I install updates myself. */
export const StaysUntilIInstall = {
  beforeEach: standing({ part: "hub", stays: "database", autoUpdate: false }),
};

/** My sessions stop each time. */
export const SessionsStop = {
  beforeEach: standing({ part: "keeper", stays: "fleet" }),
};

/** The machines on Configure › Updates, once it went back. */
export const MachinesWentBack = {
  args: { shows: "machines" },
  beforeEach: standing({ part: "agent" }),
};

/** The same, where it stays. */
export const MachinesStays = {
  args: { shows: "machines" },
  beforeEach: standing({ part: "hub", stays: "database" }),
};

interface Play {
  canvas: { getByRole: (role: string, by: { name: string }) => Element };
  userEvent: { click: (element: Element) => Promise<void> };
}

const readTheError = async ({ canvas, userEvent }: Play): Promise<void> => {
  await userEvent.click(canvas.getByRole("button", { name: "Read the error" }));
};

/** I read why it went back. */
export const WhyItWentBack = {
  args: { shows: "machines" },
  beforeEach: standing({ part: "agent" }),
  from: "MachinesWentBack",
  play: readTheError,
};

/** I read what keeps crashing. */
export const WhyItKeepsCrashing = {
  args: { shows: "machines" },
  beforeEach: standing({ part: "hub", stays: "database" }),
  from: "MachinesStays",
  play: readTheError,
};
