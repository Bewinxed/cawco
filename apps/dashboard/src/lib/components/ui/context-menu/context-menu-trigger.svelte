<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * Its callers' looks. `box`: `none` for a menu over what it wraps (a
   * row, a pane's head, a tab): the trigger draws no box of its own
   * (`display: contents`), so what it wraps keeps its place in its
   * parent's flex or grid and the right click lands on it.
   */
  const contextMenuTriggerVariants = tv({
    base: "select-none",
    variants: { box: { none: "contents" } },
  });

  type ContextMenuTriggerLooks = VariantProps<
    typeof contextMenuTriggerVariants
  >;
</script>

<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive, mergeProps } from "bits-ui";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    box,
    ...restProps
  }: ContextMenuPrimitive.TriggerProps & ContextMenuTriggerLooks = $props();

  /**
   * A finger or a pen is down on it, the menu it is held toward still shut:
   * `data-holding`, which design.css draws the row pressed by (`through`
   * when the trigger draws no box, the row it wraps). A scroll takes
   * the touch with a `pointercancel`, as does a drag of ours (side-drag, the
   * tab switcher), and the mark goes with it, as it goes when the menu opens
   * under the finger (its trigger's `data-state`, watched only while down).
   * The mark alone says "held and shut": a rule that also asked for
   * `data-state="closed"` was filed by Blink under every `data-state` on the
   * page, and its `> *` made each one restyle its whole subtree as it
   * changed (the phone's sidebar closing: its 900 elements, in the press).
   */
  let down = $state(false);
  const holding = $derived(box === "none" ? "through" : "");
  let opens: MutationObserver | null = null;
  const release = () => {
    down = false;
    opens?.disconnect();
    opens = null;
  };
  const press = (event: PointerEvent) => {
    down =
      event.pointerType !== "mouse" && event.isPrimary && !restProps.disabled;
    const trigger = event.currentTarget;
    if (down && trigger instanceof Element) {
      opens?.disconnect();
      opens = new MutationObserver(() => {
        if (trigger.getAttribute("data-state") === "open") {
          release();
        }
      });
      opens.observe(trigger, { attributeFilter: ["data-state"] });
    }
  };
  const hold = $derived(
    mergeProps(restProps, {
      onpointerdown: press,
      onpointerup: release,
      onpointercancel: release,
      onpointerleave: release,
    })
  );
</script>

<ContextMenuPrimitive.Trigger
  class={cn(contextMenuTriggerVariants({ box }), className)}
  data-holding={down ? holding : undefined}
  data-slot="context-menu-trigger"
  bind:ref
  {...hold}
/>
