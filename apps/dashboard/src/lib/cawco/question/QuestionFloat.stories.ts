/**
 * An agent's UI questions on a preview of the screen they are about
 * (tsk-699, shaping; Component Story Format 3, live components): a
 * project's own pricing page, the asked element lit on it, and the
 * question floating beside it, its options laid out by what they are.
 */
import QuestionPreviewLive from "./question-preview-live.svelte";

export default {
  title: "Questions/A question on the preview",
  component: QuestionPreviewLive,
  parameters: { viewport: 1440 },
};

/** Which colour the Studio plan's badge is: each badge drawn in the float at its own size, side by side, beside the lit badge. */
export const Pictures = { name: "Pictures", args: { asks: "look" } };

/** What the Studio plan's button says, switched on the button itself: it wears Try Studio free while he tries it. */
export const SwitchedInPlace = {
  name: "Switched in place",
  args: { asks: "button", trying: { "studio-cta": "Try Studio free" } },
};

/** What Cancel plan does: nothing to show, so the answers are words. */
export const PlainForm = { name: "Words", args: { asks: "cancel" } };

/** Three questions wait: the first, on the Studio plan's badge. */
export const WalkFirst = {
  name: "A walk: the first of three",
  args: { asks: "walk" },
};

/** The last of three, on Change plan, the first two picked. */
export const WalkLast = {
  name: "A walk: the last of three",
  args: {
    asks: "walk",
    answered: [
      "Most popular",
      "Clients get a polite reminder every week until they pay. Try any plan free for 14 days.",
    ],
  },
};

/** The switch a question was about is gone from the page: it asks at the plans, where the switch stood, and says so. */
export const ElementGone = {
  name: "Its element gone",
  args: { asks: "gone" },
};

/** Which colour the Studio plan's badge is, on a phone: each badge drawn at its own size, one a row, in the float under the lit badge. */
export const PicturesOnAPhone = {
  name: "Pictures, on a phone",
  args: { asks: "look" },
  parameters: { viewport: 390 },
};

/** Which headline opens the page, on a phone: no picture can hold a headline at its own size there, so the question switches the headline on the page, the float under it and clear of it in every option. */
export const SwitchedOnAPhone = {
  name: "Switched in place, on a phone",
  args: { asks: "headline" },
  parameters: { viewport: 390 },
};

/** Three questions waiting, on a phone: the first, on the Studio plan's badge. */
export const WalkOnAPhone = {
  name: "A walk, on a phone",
  args: { asks: "walk" },
  parameters: { viewport: 390 },
};
