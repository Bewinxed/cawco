/**
 * The composer's field on a message in either direction (Component Story
 * Format 3, live components): it runs the way the message's words do, as the
 * reply they become is drawn, whatever its code and its chips are written in.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { holdPlaces, MENTIONS_HUB } from "./mention-fixture";
import MentionMenuLive from "./mention-menu-live.svelte";

export default {
  title: "Composer/Field direction",
  component: MentionMenuLive,
  args: { typed: null, again: 0 },
  async beforeEach() {
    await standHub({ http: MENTIONS_HUB });
    await holdPlaces();
  },
};

/** Arabic words after code: from the right. */
export const ArabicAfterCode = {
  args: { held: "`git status` يعرض حالة المستودع الحالية." },
};

/** English words after code that holds Arabic: from the left. */
export const EnglishAfterArabicCode = {
  args: { held: "`شعار.svg` is the new mark." },
};

/** Code alone: from the left, as its letters are. */
export const CodeAlone = { args: { held: "`git status`" } };
