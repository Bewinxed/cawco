/**
 * The board's task card (Component Story Format 3, live components), in the
 * column that holds it, on its labels: two at most on the card, whole ones
 * only, the rest behind "+N".
 */
import { LABEL_CASES, openLabels } from "./label-cases";
import TaskLabelsColumn from "./task-labels-column.svelte";

export default {
  title: "Tasks/Card",
  component: TaskLabelsColumn,
  args: { cards: LABEL_CASES },
};

/** Cards with no label, one, two, two long ones, seven, one very long and three Arabic. */
export const Labels = {};

/** Seven labels open from the card's +N. */
export const SevenOpen = {
  args: { cards: LABEL_CASES.filter((one) => one.id === "tsk-805") },
  play: openLabels(7),
};

/** A label longer than the card, whole and wrapped in the popover. */
export const LongOpen = {
  args: { cards: LABEL_CASES.filter((one) => one.id === "tsk-806") },
  play: openLabels(1),
};

/** Two long labels that do not fit, one on the card and both in the popover. */
export const TwoLongOpen = {
  args: { cards: LABEL_CASES.filter((one) => one.id === "tsk-804") },
  play: openLabels(2),
};

/** Arabic labels open. */
export const ArabicOpen = {
  args: { cards: LABEL_CASES.filter((one) => one.id === "tsk-807") },
  play: openLabels(3),
};

/** Cards ticked for a bulk change, their +N under the tick. */
export const Picked = { args: { pickable: true } };
