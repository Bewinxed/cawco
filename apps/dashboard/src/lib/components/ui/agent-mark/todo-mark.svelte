<script lang="ts" module>
  /** How a to-do stands, as its mark says it. */
  export type TodoMarkState = "open" | "working" | "needs" | "done";

  const INK: Record<TodoMarkState, string> = {
    open: "text-tx-2",
    working: "text-live",
    needs: "text-needs",
    done: "text-success",
  };
</script>

<script lang="ts">
  /**
   * A to-do's live mark, in the same dot-matrix language and size as its
   * task's (task-mark.svelte): a checkbox drawn in dots, one figure from
   * start to end. Open, the box is empty; at work, a light writes the first
   * half of a tick inside it, lets go and writes again; done, the stroke
   * goes on out by the box's corner and the box steps back behind the tick.
   * Needing you, an "!" stands in the box, open over it. A task is a list
   * and a to-do is a box, so the two are told apart by shape, as the states
   * are. The change to done plays when it happens in front of the person; a
   * to-do that was done already stands ticked (reached.svelte.ts). Under
   * reduced motion each holds its shape, the tick half written while it is
   * at work.
   *
   * It says nothing to a screen reader: its row says the state in words.
   */
  import type { HTMLAttributes } from "svelte/elements";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { restOffscreen } from "#lib/platform/motion/rest.js";
  import { cn } from "#lib/utils.js";
  import { reached } from "./reached.svelte.js";
  import "#lib/tokens/agent-mark.css";

  let {
    state,
    still = false,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLSpanElement> & {
    state: TodoMarkState;
    /** Nobody moves it just now, so it stands as it was left. */
    still?: boolean;
  } = $props();

  const loops = $derived(!still && (state === "working" || state === "needs"));
  const ticked = reached(() => state === "done");
  const step = inStep();
  keepDevicePixel();
</script>

<span
  aria-hidden="true"
  class={cn(
    "lead-mark dm dm-fit-fine transition-colors duration-(--duration-base) ease-out [&_.dm-strip]:before:hidden",
    INK[state],
    className
  )}
  data-box
  data-slot="todo-mark"
  data-state={state}
  {...rest}
  style:--loop-at={loops ? step.delay : undefined}
  {@attach restOffscreen}
>
  <span class="dm-win dm-todo-{state}">
    <!-- Ticked, it is finished, so it takes no breath of its own after. -->
    <span
      class={[
        "dm-strip after:animate-none",
        loops && "loops",
        ticked.current && "dm-once",
        !(loops || ticked.current) && "dm-held",
      ]}
      {@attach step.keep}
    ></span>
  </span>
</span>
