/**
 * The kit's Button (Component Story Format 3, live components), mounted as
 * itself in each look the product draws it: its variants, its sizes, an
 * icon beside or in place of its words, and its wait, its failure and its
 * disabled dimming. The meta's args are every story's; a story's own args
 * are what it changes.
 */
import {
  IconMore,
  IconPin,
  IconPlus,
  IconSend,
  IconTrash,
} from "#lib/icons.js";
import Button from "./button.svelte";
import ButtonFixture from "./button-fixture.svelte";
import ButtonOnPanel from "./button-on-panel.svelte";
import { claimPrimary } from "./primary-seat.svelte.js";

/** The board's claim: each story is a surface of its own, holding one primary. */
const primary = claimPrimary();

export default {
  title: "Kit/Button",
  component: Button,
  args: { label: "Start a session" },
};

/** The one primary action on the screen: start a session. */
export const Primary = { args: { seat: primary } };

/** Every other action, beside the primary or alone: the neutral button. */
export const Neutral = {
  args: { variant: "neutral", label: "Open in a new tab" },
};

/** An action that stands as its words alone until the pointer reaches it. */
export const WordsAlone = {
  args: { variant: "ghost", label: "Show older runs" },
};

/** An action that deletes something for good. */
export const Deletes = {
  args: {
    variant: "destructive",
    label: "Delete the project",
    icon: IconTrash,
  },
};

/** A grant wider than what the agent asked for. */
export const WiderGrant = {
  args: { variant: "grant", label: "Allow every command in cockpit" },
};

/** A link that reads as words in a sentence. */
export const Link = {
  args: { variant: "link", label: "Read the release notes" },
};

/** The action with its glyph before its words. */
export const WithIcon = {
  args: { seat: primary, icon: IconPlus, label: "New task" },
};

/** A glyph alone, named for the screen reader. */
export const GlyphAlone = {
  args: {
    variant: "ghost",
    size: "icon-sm",
    label: undefined,
    icon: IconMore,
    "aria-label": "More for this session",
  },
};

/** A glyph alone as tall as the row it ends, as Start session ends the sidebar's head. */
export const GlyphAloneRowTall = {
  args: {
    variant: "ghost",
    size: "icon-row",
    label: undefined,
    icon: IconPlus,
    "aria-label": "Start session",
  },
};

/** The prominent action beside a bar's glass: a capsule, its words clear of its round ends. */
export const Capsule = {
  args: { seat: primary, shape: "capsule", label: "Deploy" },
};

/** A capsule led by its glyph, the glyph concentric with its round end. */
export const CapsuleWithIcon = {
  args: { seat: primary, shape: "capsule", icon: IconSend, label: "Send" },
};

/** A capsule glyph alone: a circle. */
export const CapsuleGlyphAlone = {
  args: {
    shape: "capsule",
    size: "icon",
    variant: "neutral",
    label: undefined,
    icon: IconPlus,
    "aria-label": "New task",
  },
};

/** A small action in a row's trailing edge. */
export const Small = {
  args: { variant: "neutral", size: "sm", label: "Retry" },
};

/** The smallest action, beside meta text. */
export const ExtraSmall = {
  args: { variant: "neutral", size: "xs", label: "Undo" },
};

/** The large action that opens a phone sheet's foot. */
export const Large = {
  args: { seat: primary, size: "lg", label: "Pair this phone" },
};

/** The send action waiting on the hub's answer. */
export const Sending = {
  args: {
    seat: primary,
    icon: IconSend,
    label: "Send",
    pending: true,
    pendingGlyph: "sending",
    pendingLabel: "Sending",
  },
};

/** The action's last try failed, its words back with no check. */
export const Failed = {
  args: { variant: "neutral", label: "Push the branch", failed: true },
};

/** An action that can't be taken yet. */
export const Disabled = {
  args: { seat: primary, label: "Merge the change", disabled: true },
};

/** Press it: the work runs, the slot spins, then draws a check. */
export const PressSucceeds = {
  component: ButtonFixture,
  args: {
    seat: primary,
    flow: "succeeds",
    icon: IconSend,
    label: "Send",
    pendingLabel: "Sending",
    doneLabel: "Sent",
  },
};

/** Press it: the work runs and fails, and the slot draws a cross. */
export const PressFails = {
  component: ButtonFixture,
  args: {
    flow: "fails",
    variant: "neutral",
    label: "Push the branch",
    pendingLabel: "Pushing",
    failedLabel: "Push failed",
  },
};

/** Press it once to arm it, again before its rim runs out to delete. */
export const PressConfirms = {
  component: ButtonFixture,
  args: {
    flow: "confirms",
    variant: "destructive",
    icon: IconTrash,
    label: "Delete the project",
    pendingLabel: "Deleting",
    doneLabel: "Deleted",
    confirm: "Press again to delete",
  },
};

/** A toggle whose pin shows it is on: press it to pin, again to unpin. */
export const PressToPin = {
  component: ButtonFixture,
  args: {
    flow: "icon",
    variant: "neutral",
    icon: IconPin,
    iconFrom: "end",
    label: "Pin to the rail",
  },
};

/** A neutral and a primary button on the page, and the same one step above a panel. */
export const OnPanel = { component: ButtonOnPanel, args: {} };
