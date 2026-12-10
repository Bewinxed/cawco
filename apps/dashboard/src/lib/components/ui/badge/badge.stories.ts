/**
 * The kit's Badge (Component Story Format 3, live components) in a frame of
 * its own (badge-frame): each variant the product sets a badge in. The
 * meta's args are every story's; a story's own args are what it changes.
 */
import {
  IconBug,
  IconClock,
  IconCpu,
  IconError,
  IconGitRepo,
  IconGraphUp,
  IconNeedsYou,
  IconStars,
  IconSuccess,
} from "#lib/icons.js";
import BadgeFrame from "./badge-frame.svelte";

export default {
  title: "Kit/Badge",
  component: BadgeFrame,
  args: { words: "main" },
};

/** A branch named on a row. */
export const Plain = {};

/** On a recessed ground. */
export const OnARecess = {
  args: { variant: "raised", words: "claude-opus-5-5" },
};

/** Quieter meta. */
export const Quiet = {
  args: { variant: "secondary", words: "2 hours ago" },
};

/** A session at work. */
export const Live = { args: { variant: "live", words: "Working" } };

/** A session waiting on the person. */
export const NeedsYou = { args: { variant: "attn", words: "Needs you" } };

/** A task done. */
export const Done = { args: { variant: "done", words: "Landed" } };

/** A run that failed. */
export const Failed = { args: { variant: "fail", words: "Checks failed" } };

/** A release note's new section. */
export const New = { args: { variant: "note-new", words: "New" } };

/** A release note's improved section. */
export const Improved = {
  args: { variant: "note-improved", words: "Improved" },
};

/** A release note's fixed section. */
export const Fixed = { args: { variant: "note-fixed", words: "Fixed" } };

/** A filter's count in its control's hue. */
export const FilterCount = {
  args: { size: "tally", variant: "brand", words: "3" },
  parameters: { viewport: 390 },
};

/** Faults waiting on the person in a settings section. */
export const FaultCount = {
  args: { size: "tally", variant: "attn-count", words: "2" },
  parameters: { viewport: 390 },
};

/** With a glyph before its words, built as a Button's icon is. */
export const PlainWithIcon = {
  args: { icon: IconGitRepo, words: "main" },
};
/** Quieter meta, with its clock. */
export const QuietWithIcon = {
  args: { variant: "secondary", icon: IconClock, words: "2 hours ago" },
};
/** A session at work, with its glyph. */
export const LiveWithIcon = {
  args: { variant: "live", icon: IconCpu, words: "Working" },
};
/** A session waiting on the person, with its glyph. */
export const NeedsYouWithIcon = {
  args: { variant: "attn", icon: IconNeedsYou, words: "Needs you" },
};
/** A task done, with its check. */
export const DoneWithIcon = {
  args: { variant: "done", icon: IconSuccess, words: "Landed" },
};
/** A run that failed, with its cross. */
export const FailedWithIcon = {
  args: { variant: "fail", icon: IconError, words: "Checks failed" },
};
/** A release note's new section, with its glyph. */
export const NewWithIcon = {
  args: { variant: "note-new", icon: IconStars, words: "New" },
};
/** A release note's improved section, with its glyph. */
export const ImprovedWithIcon = {
  args: { variant: "note-improved", icon: IconGraphUp, words: "Improved" },
};
/** A release note's fixed section, with its glyph. */
export const FixedWithIcon = {
  args: { variant: "note-fixed", icon: IconBug, words: "Fixed" },
};

/** A badge one step above the page, and the same one step above a panel. */
export const OnPanel = {
  args: { variant: "secondary", words: "2 hours ago", onPanel: true },
};
/** A session at work, one step above a panel. */
export const LiveOnPanel = {
  args: { variant: "live", icon: IconCpu, words: "Working", onPanel: true },
};
/** A session waiting on the person, one step above a panel. */
export const NeedsYouOnPanel = {
  args: { variant: "attn", words: "Needs you", onPanel: true },
};
