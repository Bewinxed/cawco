/**
 * The kit's EditTrigger (edit-trigger-frame): words edited where they
 * stand, at rest and as the field they turn into when pressed.
 * Component Story Format 3, live components.
 */
import EditTriggerFrame from "./edit-trigger-frame.svelte";

export default {
  title: "Kit/Edit trigger",
  component: EditTriggerFrame,
};

/** A project's name in its page head. */
export const Heading = { args: { look: "heading" } };

/** A task's title in its pane. */
export const Title = { args: { look: "title" } };

/** A value in a task's own fields. */
export const Cell = { args: { look: "cell" } };

/** A to-do's words, struck through once it is done. */
export const Todo = { args: { look: "todo" } };
