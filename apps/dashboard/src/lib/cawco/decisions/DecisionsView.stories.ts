/**
 * The project page's Decisions tab (DecisionsView, Component Story Format
 * 3, live components) with no decision page yet and Caw able to start: the
 * figure with Caw at 80 beside it, the title, the line and its suggestions,
 * placed as the kit places every panel's empty. Its reads arrive as props, so
 * the list stands in read and empty, and Caw stands in at rest, with no
 * head to sit down in. It stands in the project page's pane inset
 * (ProjectPaneFrame), as the tab does on the page.
 */

import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
import {
  RESTING_LEAD,
  sitDownNowhere,
} from "#lib/cawco/project/caw-lead.fixture.js";
import { inProjectPane } from "#lib/cawco/project/fixtures/pane-frame.js";
import DecisionsView from "./DecisionsView.svelte";
import type { ProjectDecisions } from "./decisions.svelte";

const decisions: Pick<ProjectDecisions, "list" | "problem" | "read"> = {
  list: { pages: [], problems: [] },
  problem: null,
  read: async () => undefined,
};

const SUGGESTIONS: ProjectSuggestion[] = [
  {
    glyph: "palette",
    text: "Lay out three directions for the onboarding screen and let me pick one",
    reason:
      "You went back and forth on the onboarding screen in three sessions.",
    place: "decisions",
  },
  {
    glyph: "rocket",
    text: "Ask me which of the four open bugs ship in the Friday release",
    reason: "You asked which bugs ship on Friday twice and none is chosen.",
    place: "decisions",
  },
  {
    glyph: "system",
    text: "Should the hub keep a week of session logs, or a month?",
    reason: "Log retention came up twice in sessions this week.",
    place: "decisions",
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
    sheet: false,
    canTalk: true,
    lead: RESTING_LEAD,
    now: Date.parse("2026-11-12T10:00:00Z"),
    hrefOf: () => "#",
    taskOf: () => undefined,
    taskHref: () => "#",
    onopentask: () => undefined,
    sitDown: sitDownNowhere,
    suggestions: SUGGESTIONS,
    go: () => undefined,
  },
  decorators: [inProjectPane],
  parameters: { viewport: 1440 },
};

/** No decision page yet: Caw offers three choices to put to me. */
export const NoDecisionsYet = {};
