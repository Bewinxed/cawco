/**
 * Each kind's glyph in the session's pane, the same on its tab, its card's
 * head and the collapsed strip (Solar's bold duotone, as every glyph off a
 * bar is). The plan draws its ring (TaskRing) where it has steps.
 */
import { sessionSideWords as words } from "@cawco/core/words/session-side";
import type { Component } from "svelte";
import {
  IconFileCode,
  IconLandPullRequest,
  IconLayers,
  IconListCheck,
  IconMonitor,
  IconSubagents,
} from "#lib/icons.js";
import type { SideKind } from "./side-data";

export const SIDE_GLYPH: Record<SideKind, Component<{ class?: string }>> = {
  preview: IconMonitor,
  changes: IconFileCode,
  plan: IconListCheck,
  delegates: IconSubagents,
  pulls: IconLandPullRequest,
  artifacts: IconLayers,
};

/** Each kind's name, on its tab, its card's head and its strip glyph's label. */
export const SIDE_NAME: Record<SideKind, string> = {
  preview: words.preview,
  changes: words.changes,
  plan: words.plan,
  delegates: words.delegates,
  pulls: words.pulls,
  artifacts: words.artifacts,
};
