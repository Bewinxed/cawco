/**
 * The phone's tab switcher (tsk-731, Drop): hold anywhere on the tab bar
 * and slide, and the bar's open tabs hang from it as one list, grouped by
 * project, the newest first in each; let go on one and it is in front.
 * Live in the real Shell, twelve tabs open across four projects and none,
 * out of the fleet's twenty-five sessions (fixtures/tab-switcher-live.svelte).
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import TabSwitcherLive from "./fixtures/tab-switcher-live.svelte";

export default {
  title: "Phone tab switcher",
  component: TabSwitcherLive,
  args: { armMs: 400, again: 0 },
  parameters: { viewport: 390 },
  // The parts' hub (fleet.ts), each story on its own: its bar's tabs and
  // the switcher's list are its own, whatever another frame holds.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** The open tabs, as All open shows them: hold the bar and slide to bring them back. */
export const Drop = {};

/** The twelve tabs in the bar and the list put away: hold anywhere on the bar and slide. */
export const Bar = { args: { listed: false } };

/** One tab open, the bar's own room beside it: hold the room and slide, or rest for the list. */
export const OneTab = { args: { open: 1 } };

interface Play {
  userEvent: { wait: (ms: number) => Promise<void> };
}

interface Press {
  /** Where on the bar the finger lands. */
  at: (bar: DOMRect) => { x: number; y: number };
  /** It slides back up onto the bar before it lifts. */
  back?: boolean;
  /** How long it holds still before it moves, ms. */
  still: number;
  /** How far down it slides, px, or onto which conversation in the list; where it lifts, unless `back`. */
  to: number | RegExp;
}

/** Two conversations lower down the bar's list, in other projects than the one in front. */
const INVOICE = /Invoice PDF totals/u;
const LISBON = /Book flights for the Lisbon offsite/u;

/** The middle of the list's row that names `conversation`, once the list hangs from the bar. */
const rowAt = (conversation: RegExp): number => {
  const row = [...document.querySelectorAll("[data-switch-row]")].find((one) =>
    conversation.test(one.textContent ?? "")
  );
  if (!row) {
    throw new Error(`no ${conversation} in the bar's list`);
  }
  const box = row.getBoundingClientRect();
  return box.top + box.height / 2;
};

/** A finger's press, its moves and its lift on the bar, as a touch screen sends them. */
async function press({ userEvent }: Play, how: Press): Promise<void> {
  const bar = document.querySelector<HTMLElement>("[data-session-tabs]");
  if (!bar) {
    throw new Error("the tab bar was never drawn");
  }
  // The story's own mount settled first, the bar's list built at its idle
  // moment: its frames are the page's, not the hold's.
  for (
    let waited = 0;
    waited < 1500 && !document.querySelector('[data-slot="tab-switcher"]');
    waited += 100
  ) {
    await userEvent.wait(100);
  }
  await userEvent.wait(300);
  const { x, y } = how.at(bar.getBoundingClientRect());
  const target = document.elementFromPoint(x, y) ?? bar;
  const send = (type: string, py: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 9,
        pointerType: "touch",
        isPrimary: true,
        clientX: x,
        clientY: py,
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerup" ? 0 : 1,
      })
    );
  send("pointerdown", y);
  await userEvent.wait(how.still);
  const to = typeof how.to === "number" ? how.to : rowAt(how.to);
  for (let py = y; py <= to; py += 20) {
    send("pointermove", py);
    await userEvent.wait(16);
  }
  await userEvent.wait(200);
  // Read again where it lifts: the list may still have been coming down.
  const lowest = typeof how.to === "number" ? to : rowAt(how.to);
  const lift = how.back ? y : lowest;
  send("pointermove", lift);
  send("pointerup", lift);
  await userEvent.wait(400);
}

const onSecondTab = (bar: DOMRect) => ({
  x: bar.left + bar.width * 0.65,
  y: bar.top + bar.height / 2,
});

/** I hold the second tab and slide down the list onto a conversation lower down. */
export const SlideFromTab = {
  from: "Bar",
  args: { listed: false },
  play: (play: Play) =>
    press(play, { at: onSecondTab, still: 450, to: LISBON }),
};

/** I hold the second tab, slide into the list, and slide back onto the bar before I let go. */
export const SlideAndBack = {
  from: "Bar",
  args: { listed: false },
  play: (play: Play) =>
    press(play, { at: onSecondTab, still: 450, to: 240, back: true }),
};

/** I start sliding a moment late, after the tab's menu has opened: the list takes its place. */
export const SlideAfterMenu = {
  from: "Bar",
  args: { listed: false },
  play: (play: Play) =>
    press(play, { at: onSecondTab, still: 900, to: INVOICE }),
};

/** I hold the bar's room beside the tab and rest: the list stands out for taps. */
export const RestOnRoom = {
  from: "OneTab",
  args: { open: 1 },
  play: (play: Play) =>
    press(play, {
      at: (bar) => ({ x: bar.right - 100, y: bar.top + bar.height / 2 }),
      still: 1000,
      to: 0,
    }),
};
