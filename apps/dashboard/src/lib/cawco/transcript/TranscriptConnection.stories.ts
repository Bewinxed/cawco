/**
 * What a conversation shows as its connection comes and goes: every state it
 * can stand in, each the real pane in the app's shell on a hub of its own
 * (connection-hub-fixture.ts), and every way from one to the next, played by what
 * makes it happen (a hub that drops, a machine that goes, a phone picked up
 * again). `from` and `play` are the move into a state; its `beforeEach`
 * stands the page there, for the state read at rest.
 */
import { detach } from "@cawco/core/detach";
import type { UserQuestion } from "@cawco/core/session-messages";
import { MINUTE_MS } from "@cawco/core/time";
import ConnectionLive from "./connection-live.svelte";
import { TYPED } from "./connection-words";

export default {
  title: "Conversation/Connection",
  component: ConnectionLive,
};

type Hub = import("./connection-hub-fixture").ConversationHub;

interface Play {
  canvas: {
    getByRole: (role: string, options?: { name: RegExp }) => Element;
    querySelector: (selector: string) => Element | null;
  };
  loaded: { hub: Hub };
  userEvent: {
    click: (element: Element) => Promise<void>;
    keyboard: (key: string) => Promise<void>;
    type: (element: Element, text: string) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

/** The tab of another conversation, and this one's, by their titles. */
const OTHER_TAB = /Move the sidebar/u;
const THIS_TAB = /usage row/u;

/** The page stood on a hub of the story's own, then taken through `acts`. */
const stands =
  (acts: (hub: Hub) => unknown = (hub) => hub.read(), up = true) =>
  async ({ loaded }: { loaded: Record<string, unknown> }) => {
    const { ConversationHub } = await import("./connection-hub-fixture");
    const hub = new ConversationHub();
    loaded.hub = hub;
    await hub.stand(up);
    await acts(hub);
    return () => hub.leave();
  };

/** Longer than the wave takes out and the row to fold, the move read whole. */
const SETTLED_MS = 2600;

/** The move into a state: what happens, on the hub the state before stands on. */
const by =
  (happens: (hub: Hub, play: Play) => unknown, settle = SETTLED_MS) =>
  async (play: Play): Promise<void> => {
    await happens(play.loaded.hub, play);
    await play.userEvent.wait(settle);
  };

const QUESTION: UserQuestion = {
  question:
    "Two sessions have turns a restart cut off. What should their partial rows become?",
  header: "Partial turns",
  multiSelect: false,
  options: [
    {
      label: "One row each, marked partial",
      recommended: true,
      description:
        "Their tokens stay in every total, and the export shows which turns never ended.",
    },
    {
      label: "Leave them as they are",
      description:
        "Their token rows stay, 312 of them, and the reader skips the fold.",
    },
  ],
};

/** The conversation as it is lost, held in the page: read, then the hub gone. */
const lost = async (hub: Hub) => {
  await hub.read();
  await hub.drops();
};

/** The hub back from its update before the machine it hears the conversation from. */
const machineLate = async (hub: Hub) => {
  await hub.read();
  await hub.updates();
  await hub.restarted({ until: Date.now() + MINUTE_MS });
};

/* --- Opening it --------------------------------------------------------- */

/** I opened the conversation, and it is on its way. */
export const Opening = {
  beforeEach: stands((hub) => hub.holdsReads()),
};

/** It is open: the agent is running a command, and I can write. */
export const Open = {
  beforeEach: stands(),
  from: "Opening",
  play: by((hub) => hub.answersReads()),
};

/** I opened it just after its machine dropped, and the machine is on its way back. */
export const OpenedMachineReturning = {
  beforeEach: stands((hub) => hub.machineGoes(MINUTE_MS)),
  from: "Opening",
  play: by(async (hub) => {
    await hub.machineGoes(MINUTE_MS);
    hub.answersReads();
  }),
};

/** I opened it, and its machine is off. */
export const OpenedMachineOff = {
  beforeEach: stands((hub) => hub.machineGoes()),
  from: "OpenedMachineReturning",
  play: by((hub) => hub.machineGoes()),
};

/** I opened it, and the hub could not read it. */
export const CouldNotBeRead = {
  beforeEach: stands((hub) =>
    hub.refusesReads(502, "The file closed before it was read")
  ),
  from: "Opening",
  play: by((hub) =>
    hub.refusesReads(502, "The file closed before it was read")
  ),
};

/** I opened it while its machine updates Claude Code, which reads it. */
export const WaitsForClaudeCode = {
  beforeEach: stands((hub) =>
    hub.refusesReads(
      423,
      "Claude Code is updating on build-box",
      "harness-updating"
    )
  ),
  from: "Opening",
  play: by((hub) =>
    hub.refusesReads(
      423,
      "Claude Code is updating on build-box",
      "harness-updating"
    )
  ),
};

/** I opened it, and the hub went before it was read. */
export const OpenedWhileLost = {
  beforeEach: stands((hub) => hub.drops()),
  from: "Opening",
  play: by((hub) => hub.drops()),
};

/** I opened the page, and the hub is not running. */
export const HubNeverReached = {
  beforeEach: stands(() => undefined, false),
};

/* --- The hub goes ------------------------------------------------------- */

/** The connection dropped and was back at once: nothing says so. */
export const Blinked = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.blinks();
  }),
  from: "Open",
  play: by((hub) => hub.blinks()),
};

/** The hub stopped answering: the turn I was following stands still. */
export const Lost = {
  beforeEach: stands(lost),
  from: "Open",
  play: by((hub) => hub.drops()),
};

/** I wrote while it was lost: my message waits. */
export const SentWhileLost = {
  beforeEach: stands(async (hub) => {
    await lost(hub);
    hub.sends(TYPED);
  }),
  from: "Lost",
  play: by(async (_hub, { canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("combobox"), TYPED);
    await userEvent.keyboard("Enter");
  }, 1200),
};

/** The hub is back: what the agent said meanwhile is here. */
export const Returned = {
  beforeEach: stands(async (hub) => {
    await lost(hub);
    await hub.folds();
    await hub.returns();
  }),
  from: "Lost",
  play: by(async (hub) => {
    await hub.folds();
    await hub.returns();
  }, 2400),
};

/** The hub is back: my message went, and the agent answered it. */
export const SentOnReturn = {
  beforeEach: stands(async (hub) => {
    await lost(hub);
    hub.sends(TYPED);
    await hub.folds();
    await hub.returns();
  }),
  from: "SentWhileLost",
  play: by(async (hub) => {
    await hub.folds();
    await hub.returns();
  }, 2400),
};

/* --- It restarts for an update ------------------------------------------ */

/** The hub restarts for an update, and will be back in a moment. */
export const Updating = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.updates();
  }),
  from: "Open",
  play: by((hub) => hub.updates()),
};

/** The hub is back from its update, and the machine is still on its way. */
export const MachineReturning = {
  beforeEach: stands((hub) => machineLate(hub)),
  from: "Updating",
  play: by((hub) => hub.restarted({ until: Date.now() + MINUTE_MS })),
};

/** The hub is back, but could not read what came after what I have. */
export const NotCaughtUp = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.updates();
    hub.refusesReads(502, "The file closed before it was read");
    await hub.restarted();
  }),
  from: "Updating",
  play: by(async (hub) => {
    hub.refusesReads(502, "The file closed before it was read");
    await hub.restarted();
  }),
};

/** The hub is back on a build this page is too old for. */
export const PageTooOld = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.updates();
    await hub.outgrowsPage();
  }),
  from: "Updating",
  play: by((hub) => hub.outgrowsPage()),
};

/** I scrolled up to where it starts, and its first lines stand clear of what the page says. */
export const PageTooOldAtTheStart = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.updates();
    await hub.outgrowsPage();
    // Once the story is drawn, which this comes before.
    detach(hub.scrollsToStart(), "the person scrolls to the start");
  }),
  from: "PageTooOld",
  play: by((hub) => hub.scrollsToStart(), 1200),
};

/* --- Its machine goes, the hub still there ------------------------------- */

/** The machine it runs on went off: nothing I send reaches it. */
export const MachineOff = {
  beforeEach: stands(async (hub) => {
    await machineLate(hub);
    await hub.machineGoes();
  }),
  from: "MachineReturning",
  play: by((hub) => hub.machineGoes()),
};

/* --- It waits on me ------------------------------------------------------ */

/** The agent asks me something, and I can answer. */
export const Asked = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.asks(QUESTION);
  }),
  from: "Open",
  play: by((hub) => hub.asks(QUESTION)),
};

/** I answered it from my phone, and nothing waits on me here. */
export const Answered = {
  beforeEach: stands(),
  from: "Asked",
  play: by((hub) => hub.answered()),
};

/** The hub went while its question stood: my answer has nowhere to go yet. */
export const AskedWhileLost = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.asks(QUESTION);
    await hub.drops();
  }),
  from: "Asked",
  play: by((hub) => hub.drops()),
};

/* --- The phone ----------------------------------------------------------- */

/** I picked the phone up again: what the agent said meanwhile is here, and nothing says it was gone. */
export const PhonePickedUp = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.folds();
  }),
  from: "Open",
  play: by(async (hub, { userEvent }) => {
    await hub.phoneSleeps();
    await hub.folds();
    await userEvent.wait(300);
    hub.phoneWakes();
  }, 3200),
};

/* --- The ways back, each to a state drawn above -------------------------- */

/** I came back to this tab: what the agent said while I was on another is here. */
export const TabComeBackTo = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.folds();
  }),
  from: "Open",
  play: by(async (hub, { canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: OTHER_TAB }));
    await userEvent.wait(800);
    await hub.folds();
    await userEvent.wait(200);
    await userEvent.click(canvas.getByRole("tab", { name: THIS_TAB }));
  }, 1500),
};

/** The hub went and came back while I was reading further up: what I read holds still. */
export const ReadingFurtherUp = {
  beforeEach: stands(),
  from: "Open",
  play: by(async (hub, { canvas, userEvent }) => {
    const pane = canvas.querySelector('[data-slot="tr"]');
    pane?.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
    pane?.scrollBy({ top: -600 });
    await userEvent.wait(500);
    await hub.drops();
    await userEvent.wait(1500);
    await hub.folds();
    await hub.returns();
  }, 1800),
};

/** The machine's link dropped and was back within a moment: nothing says so. */
export const MachineBlinked = {
  beforeEach: stands(),
  from: "Open",
  play: by(async (hub, { userEvent }) => {
    await hub.machineGoes(MINUTE_MS);
    await userEvent.wait(1500);
    await hub.machineReturns();
  }),
};

/** The machine dropped while the hub stayed, and a few seconds on it is said. */
export const MachineDropped = {
  beforeEach: stands((hub) => machineLate(hub)),
  from: "Open",
  play: by((hub) => hub.machineGoes(MINUTE_MS), 5700),
};

/** The machine is back: the conversation is as it was. */
export const MachineBack = {
  beforeEach: stands(),
  from: "MachineReturning",
  play: by((hub) => hub.machineReturns()),
};

/** The machine that was off is on again. */
export const MachineOnAgain = {
  beforeEach: stands(),
  from: "MachineOff",
  play: by((hub) => hub.machineReturns()),
};

/** The hub was not back by the time it gave: it reads as lost. */
export const UpdateOverdue = {
  beforeEach: stands(lost),
  from: "Open",
  play: by((hub) => hub.updates(2000), 4200),
};

/** The hub is back from its update, and all of it with it. */
export const Updated = {
  beforeEach: stands(),
  from: "Updating",
  play: by((hub) => hub.restarted()),
};

/** The read that failed went again by itself, and landed. */
export const CaughtUp = {
  beforeEach: stands(),
  from: "NotCaughtUp",
  play: by((hub) => hub.answersReads(), 4500),
};

/** The hub is back, and the conversation it never read opens. */
export const OpenedOnReturn = {
  beforeEach: stands(),
  from: "OpenedWhileLost",
  play: by((hub) => {
    hub.answersReads();
    return hub.returns();
  }),
};

/** The hub is running now. */
export const HubReached = {
  beforeEach: stands(),
  from: "HubNeverReached",
  play: by((hub) => hub.returns()),
};

/** The hub is back, and I can answer. */
export const AnswerableAgain = {
  beforeEach: stands(async (hub) => {
    await hub.read();
    await hub.asks(QUESTION);
  }),
  from: "AskedWhileLost",
  play: by((hub) => hub.returns()),
};
