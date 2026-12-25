/**
 * The chips under an agent's update, one for each thing it changed on a page
 * or a canvas (Component Story Format 3, live components): each chip's mark
 * the kind of thing, its status what happened to it.
 */
import { REFERENCES_HUB } from "../fixtures/references";
import { standHub } from "../hub/hub-fixture";
import ChangedChipsLive from "./changed-chips-live.svelte";

export default {
  title: "Transcript/What an update changed",
  component: ChangedChipsLive,
  async beforeEach() {
    await standHub({ http: REFERENCES_HUB });
  },
};

/** It answered my comments on a page: words rewritten, a button added, a section gone. */
export const OnAPage = {};

/** It rewrote a decision page's cards: one updated, one new, one gone. */
export const DecisionCards = {
  args: {
    update: "cards",
    asked: "Drop the font question, that one is settled.",
    said: "It's out. I asked about the tiles in its place, since the head's width decides how many fit.",
  },
};

/** It drew on a canvas: a shape moved, a line of words added, an arrow gone. */
export const OnACanvas = {
  args: {
    update: "canvas",
    asked: "Where do phones keep their passkey in this?",
    said: "On the phone. I wrote it beside the hub and took out the arrow that said otherwise.",
  },
};

/** It wrote the whole page again. */
export const WholePage = {
  args: {
    update: "whole",
    asked: "Start this one over.",
    said: "Written again from the release notes.",
  },
};

/** An older message, from before chips said what changed: each wears the mark of what it is on. */
export const FromBefore = {
  args: {
    update: "before",
    asked: "Fix the headline.",
    said: "Fixed, and the drawing says the same.",
  },
};
