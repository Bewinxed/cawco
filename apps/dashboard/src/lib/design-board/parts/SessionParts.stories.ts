/**
 * CawCo's session parts as the design system builds them (Component Story
 * Format 3, live components): a conversation group's tab strip, the
 * conversation, the composer and the delegate tray, each the real
 * component mounted whole and drawn once, over one
 * product-shaped fleet (fleet.ts). The conversation is the fleet's session
 * that is waiting on me: "Why does the hub's migration check refuse a
 * nightly branch". The design graph's width selector draws each on a desk
 * or a phone, and its scheme selector light or dark.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import { withTypeDial } from "../type-dial";
import ComposerPart from "./composer-part.svelte";
import ComposerRecallPart from "./composer-recall-part.svelte";
import InlineChipsPart from "./inline-chips-part.svelte";
import TabsPart from "./tabs-part.svelte";
import TranscriptPart from "./transcript-part.svelte";
import TrayCheckedPart from "./tray-checked-part.svelte";
import TrayCrowdedPart from "./tray-crowded-part.svelte";
import TrayPart from "./tray-part.svelte";
import TrayPullsPart from "./tray-pulls-part.svelte";
import TrayQueuedPart from "./tray-queued-part.svelte";

export default {
  title: "Parts/Session",
  component: TabsPart,
  // Each part is drawn as the pane holds it, at a desk's width.
  // The body-size dial (type-dial.ts): the desk's body, 16 as the
  // product sets it, every role and row following its turn.
  args: { bodySize: 16 },
  decorators: [withTypeDial],
  parameters: { viewport: 1440 },
  // The parts' hub (fleet.ts): each read a part makes answered, every other read in flight.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** My open conversations as tabs: one in front, one under my pointer, one waiting on me, and a long title. */
export const Tabs = {};

/** A conversation: my messages, the agent's work, a delegate, a failed turn, and a command waiting on my go. */
export const Transcript = { component: TranscriptPart };

/** The composer empty, with a draft, with things attached, sending, and with the @ menu open. */
export const Composer = { component: ComposerPart };

/** The composer with the recall wheel up over what I sent: its buttons folded under Send, one glyph in the send slot. */
export const ComposerRecall = { component: ComposerRecallPart };

/** The delegates' chips over the composer: two at work and one done. */
export const DelegateTray = { component: TrayPart };

/** Task attempts' chips while the project's Advisor checks them: one being checked, one fixing an unmet criterion, one at work. */
export const DelegateTrayChecked = { component: TrayCheckedPart };

/** A crowded tray: six delegates in every state a chip says, the oldest waiting on a decision page whose title is a sentence, and two pull requests; as many as the row fits, the rest behind "+N". */
export const DelegateTrayCrowded = { component: TrayCrowdedPart };

/** A tray whose first chip is a delegate queued behind another's files: it names the work it waits for, the files are its panel's. */
export const DelegateTrayQueued = { component: TrayQueuedPart };

/** The trays with the pull requests a session opened, each named by its whole ref and where it stands: waiting for review, changes requested, approved, checks running, checks failed, a draft; and one not read yet beside one the hub could not read. */
export const DelegateTrayPulls = { component: TrayPullsPart };

/** Every inline chip a conversation draws, one kind to a line: sessions, machines, a project, a file, a task and its to-do, a plan and its step, artifacts, a pin, a change, a decision, a routine, a workspace and a commit. */
export const InlineChips = { component: InlineChipsPart };
