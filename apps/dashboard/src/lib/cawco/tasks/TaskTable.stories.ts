/**
 * The task ledger (Component Story Format 3, live components) on its Labels
 * column: whole labels only, then "+N". The column stands from 1104px of
 * ledger, so these are drawn at the desk's width.
 */
import { LABEL_CASES, openLabels } from "./label-cases";
import TaskLabelsTable from "./task-labels-table.svelte";

export default {
  title: "Tasks/Table",
  component: TaskLabelsTable,
  parameters: { viewport: 1440 },
  args: { tasks: LABEL_CASES },
};

/** Rows with no label, one, two, two long ones, seven, one very long and three Arabic. */
export const Labels = {};

/** Seven labels open from the row's +N. */
export const SevenOpen = { play: openLabels(7) };

/** A label longer than the column, whole and wrapped in the popover. */
export const LongOpen = { play: openLabels(1) };

/** Arabic labels open. */
export const ArabicOpen = { play: openLabels(3) };

/** The same rows on a phone: the two-line card, with no Labels column. */
export const Phone = { parameters: { viewport: 390 } };
