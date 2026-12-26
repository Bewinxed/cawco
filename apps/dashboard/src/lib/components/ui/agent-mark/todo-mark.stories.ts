/**
 * The kit's TodoMark (Component Story Format 3, live components) in a frame
 * of its own (todo-mark-frame): a checkbox in dots, at each moment of a
 * to-do.
 */
import TodoMarkFrame from "./todo-mark-frame.svelte";

export default {
  title: "Kit/To-do mark",
  component: TodoMarkFrame,
};

/** Each way a to-do stands. */
export const States = {
  args: {
    todos: [
      { name: "Open", state: "open" },
      { name: "Being worked on", state: "working" },
      { name: "Waits on you", state: "needs" },
      { name: "Done", state: "done" },
    ],
  },
};
