/**
 * The project page's Decisions tab (DecisionsView, Component Story Format
 * 3, live components) with no decision page yet and Caw able to start: the
 * figure with Caw at 80 beside it, the title, the line and his starters,
 * placed as the kit places every panel's empty. Its reads arrive as props, so
 * the list stands in read and empty, and Caw stands in at rest, with no
 * head to sit down in. It stands in the project page's pane inset
 * (ProjectPaneFrame), as the tab does on the page.
 */

import {
  RESTING_LEAD,
  sitDownNowhere,
} from "#lib/cawco/project/caw-lead.fixture.js";
import { inProjectPane } from "#lib/cawco/project/pane-frame.js";
import type { ProjectStarter } from "#lib/cawco/project-tasks.js";
import DecisionsView from "./DecisionsView.svelte";
import type { ProjectDecisions } from "./decisions.svelte";

const decisions: Pick<ProjectDecisions, "list" | "problem" | "read"> = {
  list: { graph: false, pages: [], problems: [] },
  problem: null,
  read: async () => undefined,
};

const STARTERS: ProjectStarter[] = [
  {
    glyph: "palette",
    text: "Lay out three directions for the onboarding screen and let me pick one",
    reason: "The onboarding screen has two open designs and no pick yet.",
    sources: [],
  },
  {
    glyph: "rocket",
    text: "Ask me which of the four open bugs ship in the Friday release",
    reason: "Four bugs are open against Friday's release and none is chosen.",
    sources: [],
  },
  {
    glyph: "system",
    text: "Should the hub keep a week of session logs, or a month?",
    reason: "Log retention came up twice in sessions this week.",
    sources: [],
  },
];

export default {
  title: "Decisions/Decisions tab",
  component: DecisionsView,
  args: {
    projectId: "launch",
    projectName: "Launch",
    decisions,
    page: null,
    card: null,
    canTalk: true,
    lead: RESTING_LEAD,
    now: Date.parse("2026-11-12T10:00:00Z"),
    hrefOf: () => "#",
    taskOf: () => undefined,
    taskHref: () => "#",
    onopentask: () => undefined,
    sitDown: sitDownNowhere,
    starters: STARTERS,
    go: () => undefined,
  },
  decorators: [inProjectPane],
  parameters: { viewport: 1440 },
};

/** No decision page yet: Caw offers three choices to put to me. */
export const NoDecisionsYet = {};
