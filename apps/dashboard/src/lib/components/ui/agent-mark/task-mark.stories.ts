/**
 * The kit's TaskMark (Component Story Format 3, live components) in a frame
 * of its own (task-mark-frame): how a task stands, and how far its to-dos
 * are, beside its name.
 */
import TaskMarkFrame from "./task-mark-frame.svelte";

export default {
  title: "Kit/Task mark",
  component: TaskMarkFrame,
};

/** Each way a task stands; the done one was done already, so its check stands still. */
export const States = {
  args: {
    tasks: [
      { name: "Not started", state: "idle" },
      { name: "Under way, 2 of 5", state: "working", done: 2, total: 5 },
      { name: "Waits on you", state: "needs" },
      { name: "Done", state: "done" },
      { name: "Failed", state: "failed" },
      { name: "Stopped", state: "stopped" },
    ],
  },
};

/** At work, from its first to-do to its last. */
export const Progress = {
  args: {
    tasks: [0, 1, 2, 3, 4, 5].map((done) => ({
      name: `${done} of 5`,
      state: "working",
      done,
      total: 5,
    })),
  },
};

/** Finishing in front of the person: the list clears and the check is written in its place, once, and stays. */
export const Finishes = {
  args: {
    finishes: true,
    tasks: [
      { name: "Release health tiles", state: "working", done: 4, total: 5 },
    ],
  },
};
