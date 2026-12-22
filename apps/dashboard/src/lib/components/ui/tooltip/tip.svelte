<script lang="ts">
  /**
   * The kit tooltip (Root, Trigger, Content) put on one control: a plain
   * label and, where there is one, the keys that do the same thing. The
   * control is passed as a snippet and spreads the trigger's props, so it
   * stays the element it was (button or link) and keeps its own aria-label,
   * which says the same as the label here. A label of several lines breaks
   * at its newlines; a `title` stands over it, strong, saying whose it is.
   *
   * With `tap`, a touch press opens it too (and a second one closes it),
   * where a tooltip otherwise answers only a resting pointer or focus. A
   * tooltip on a container gives way to the controls inside it: over one of
   * them, or pressed through one, it stays shut.
   *
   * With `lazy`, its machinery (the kit's Root, Trigger and Content) is
   * built the first time a pointer enters the control or the focus lands on
   * it, never for a touch (unless `tap`), then kept; until then the control
   * wears what a shut trigger puts on it, so it looks and answers the same.
   * The entry or focus that built it is handed to the built trigger, so it
   * opens as it would have. For a control drawn once a row in a long list:
   * built for every row as the list hydrated, two tooltips a row were 14 ms
   * of the rail's hydration.
   */
  import { type Snippet, untrack } from "svelte";
  import { createAttachmentKey } from "svelte/attachments";
  import { on } from "svelte/events";
  import type { AnchorPair } from "../anchored.svelte.js";
  import { KbdGroup } from "../kbd/index.js";
  import type { Glide } from "./glide";
  import Root from "./tooltip.svelte";
  import Content from "./tooltip-content.svelte";
  import Trigger from "./tooltip-trigger.svelte";

  let {
    label,
    title,
    keys,
    side = "bottom",
    disabled = false,
    tap = false,
    presses = 0,
    anchor,
    ontoggle,
    glide,
    lazy = false,
    children,
  }: {
    label: string;
    /** A strong first line over the label: whose it is. */
    title?: string;
    /** The shortcut, as it is drawn: "⇧⌘N". */
    keys?: string;
    side?: "top" | "right" | "bottom" | "left";
    /** It never opens (the control's aria-label still says it). */
    disabled?: boolean;
    /** A touch press opens it, as a resting pointer does. */
    tap?: boolean;
    /** Presses heard where this document hears none (a framed page's own): each closes it, as a press outside does. */
    presses?: number;
    /** What it stands beside, where that is more than its trigger: an element, or a box across one and along another. */
    anchor?: Element | AnchorPair;
    /** It opened or closed. */
    ontoggle?: (open: boolean) => void;
    /** Its glass's one tooltip (glide.ts): this tip is a trigger of it, its words its payload, and the tooltip glides here from a neighbour. Not with `anchor`, `tap` or `ontoggle`, which need a tooltip of their own. */
    glide?: Glide | null;
    /** Built the first time it is wanted: a pointer enters the control, or the focus lands on it. */
    lazy?: boolean;
    children: Snippet<[Record<string, unknown>]>;
  } = $props();

  let open = $state(false);

  /** Its machinery is built (`lazy`): from the start where it is not lazy. */
  let built = $state(untrack(() => !lazy));
  /** The entry or focus that built it, handed to the built trigger. */
  let asked: { node: Element; focus: boolean; pointerType: string } | null =
    null;
  /**
   * A touch is on the control: what it brings (its entry, the focus a tap
   * gives) asks for no tooltip, which only a pointer at rest or the
   * keyboard's focus opens (bits-ui's trigger ignores a touch), unless a
   * tap opens it (`tap`). Cleared as the control loses the focus.
   */
  let touching = false;
  const ask = (event: PointerEvent | FocusEvent) => {
    if (built || !(event.currentTarget instanceof Element)) {
      return;
    }
    if (event instanceof PointerEvent && event.pointerType === "touch") {
      touching = true;
    }
    if (touching && !tap) {
      return;
    }
    asked = {
      node: event.currentTarget,
      focus: event.type === "focus",
      pointerType: event instanceof PointerEvent ? event.pointerType : "",
    };
    built = true;
  };
  /**
   * The control as the built trigger draws it: a control element of its
   * own, the shut one taken out, where the trigger's machinery draws it
   * again (bits-ui's Trigger snippet).
   */
  let drawn: Element | null = null;
  const holdDrawn = {
    [createAttachmentKey()]: (node: Element) => {
      drawn = node;
      return () => {
        if (drawn === node) {
          drawn = null;
        }
      };
    },
  };
  // After the flush that built it, its trigger's handlers stand on the
  // control: what asked for it is told to them, if it still holds. Drawn
  // again by the build, the control the focus was on left the page and
  // took the focus with it (a Tab onto a row's Archive landed on the page
  // itself, the next Tab on the button): the focus is put back on the
  // control as it is drawn now, which tells its trigger. The pointer's
  // entry is told to the control under it now.
  $effect(() => {
    if (!(built && asked)) {
      return;
    }
    const { node, focus, pointerType } = asked;
    asked = null;
    const now = node.isConnected ? node : drawn;
    if (focus) {
      const lost =
        !node.isConnected && document.activeElement === document.body;
      if (now instanceof HTMLElement && now !== node && lost) {
        now.focus();
      } else if (document.activeElement === node) {
        node.dispatchEvent(new FocusEvent("focus"));
      }
    } else if (now?.matches(":hover")) {
      now.dispatchEvent(new PointerEvent("pointerenter", { pointerType }));
    }
  });
  /** What a shut kit trigger puts on its control, and the asks that build it. */
  const REST: Record<string, unknown> = {
    "data-state": "closed",
    "data-tooltip-trigger": "",
    onpointerenter: ask,
    onfocus: ask,
    onblur: () => {
      touching = false;
    },
  };
  $effect(() => {
    ontoggle?.(open);
  });
  // Disabled while it stands open (what it names opened over it): it goes, not only stops reopening.
  $effect(() => {
    if (disabled) {
      open = false;
    }
  });
  $effect(() => {
    if (presses > 0) {
      open = false;
    }
  });
  // One a tap opened closes on a press anywhere but its control. bits-ui
  // hands a press outside to the layer it stands in, and a sheet pressed
  // inside itself stays, so the tooltip stood on over what was pressed next.
  $effect(() => {
    if (!(tap && open)) {
      return;
    }
    return on(
      document,
      "pointerdown",
      (event) => {
        if (!(event.target instanceof Node && drawn?.contains(event.target))) {
          open = false;
        }
      },
      { capture: true, passive: true }
    );
  });
  /** The pointer rests on a control inside the trigger, which speaks for itself. */
  let inside = $state(false);
  let touched = false;
  let wasOpen = false;

  // A trigger is known by the primitive's own mark (bits-ui
  // `data-tooltip-trigger`), never by a slot: the control keeps its own.
  const CONTROL = "button, a[href], [data-tooltip-trigger]";
  /** Whether an event landed on a control nested in this trigger. */
  const nested = (event: Event): boolean => {
    const own =
      event.target instanceof Element ? event.target.closest(CONTROL) : null;
    return Boolean(own && own !== event.currentTarget);
  };

  /**
   * The trigger's props for the control, less the kit trigger's slot
   * (`data-slot="tooltip-trigger"`): spread after the control's own slot
   * (a kit Tabs trigger's `tabs-trigger`, a fluid tab's `hit`, a Button's
   * `button`), it took that slot's place, and what is keyed on it was lost
   * (the segmented thumb found no chosen trigger and stood unpainted).
   */
  const withTap = ({
    "data-slot": _slot,
    ...props
  }: Record<string, unknown>) => ({
    ...props,
    onpointerover: (event: PointerEvent) => {
      inside = nested(event);
    },
    onpointerdown: (event: PointerEvent) => {
      touched = event.pointerType === "touch" && !nested(event);
      wasOpen = open;
      if (typeof props.onpointerdown === "function") {
        props.onpointerdown(event);
      }
    },
    onclick: (event: MouseEvent) => {
      if (typeof props.onclick === "function") {
        props.onclick(event);
      }
      if (tap && touched) {
        open = !wasOpen;
      }
    },
  });
</script>

{#if !built}
  {@render children(withTap(REST))}
{:else if glide && !anchor && !tap && !ontoggle}
  <Trigger
    disabled={disabled || inside}
    payload={{ label, title, keys, side }}
    tether={glide}
  >
    {#snippet child({ props })}
      {@render children({ ...withTap(props), ...holdDrawn })}
    {/snippet}
  </Trigger>
{:else}
  <Root disabled={disabled || inside} bind:open>
    <Trigger>
      {#snippet child({ props })}
        {@render children({ ...withTap(props), ...holdDrawn })}
      {/snippet}
    </Trigger>
    <!-- 8px clear of the viewport's edges: it never touches one. -->
    <Content collisionPadding={8} customAnchor={anchor} {side}>
      <span class="whitespace-pre-line"
        >{#if title}
          <strong data-slot="block" class="block font-medium">{title}</strong>
        {/if}
        {label}</span
      >
      {#if keys}
        <KbdGroup {keys} />
      {/if}
    </Content>
  </Root>
{/if}
