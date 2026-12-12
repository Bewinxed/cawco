<script lang="ts" module>
  import type { Component, Snippet } from "svelte";
  import type {
    HTMLAnchorAttributes,
    HTMLButtonAttributes,
    SVGAttributes,
  } from "svelte/elements";
  import type { VariantProps } from "tailwind-variants/lite";
  import type { GlyphSide } from "#lib/components/ui/glyph-swap/index.js";
  import { cn, tv, type WithElementRef } from "#lib/utils.js";
  import type { PrimaryClaim } from "./primary-seat.svelte.js";

  /**
   * The surface's one prominent action, filled coral (DESIGN.md, Colour,
   * focus and type: "one `primary` button per surface, on the act the
   * surface is for"). No variant draws it: a Button draws it while it holds
   * its surface's claim (`seat`, primary-seat.svelte.ts), so a surface
   * holds at most one and every other action is the neutral.
   */
  const PRIMARY = "control-primary text-on-accent";

  export const buttonVariants = tv({
    base: "group/button mark-box [--mark-r:var(--radius-sm)] [--btn-icon:var(--mark-size)] [--btn-gap:var(--mark-gap)] hitbox pointer-coarse:hitbox:touch-area inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-sm control control-toggle glass-item:glass-at font-medium type-body text-tx leading-none tracking-tight hit-edge-hair [&_svg:not([class*='size-'])]:size-mark-size [&_svg]:pointer-events-none [&_svg]:shrink-0",
    variants: {
      /* Its look on the control surface (theme.css `control`): every
         edge, fill and state is the surface's, set by these names. */
      variant: {
        /* Every other action: the control surface's own edge and fill. */
        neutral: "",
        ghost: "control-quiet",
        /* Destructive rests as the neutral button in red ink, never the
           filled primary (owner's pick, 2026-11-24; HIG Buttons: a
           destructive button uses red and never takes the primary role),
           and fills red under the pointer, pressed and armed (owner,
           2026-11-24). */
        destructive: "control-danger control-reveal text-danger",
        /* A grant is the primary look filled in its ink (owner's pick,
           2026-11-24). A grant wider than what was asked (DESIGN.md, The
           Consequential Grant Rule) is the caution intent, the same at rest
           and under the pointer, so it is never made more inviting. */
        grant: "control-primary control-caution control-steady text-on-accent",
        link: "control-quiet control-steady text-accent underline-draw",
        /* A picker's trigger that reads as the field it fills (DESIGN.md,
           Inputs and fields: a select trigger is the input's look): the
           field's ground, edge and lift, its edge stepping up while its
           list stands open. */
        field: "control-field",
      },
      size: {
        default: "h-control-md mark-h-control-md",
        /* Its glyph at its label words' step, 16 (theme.css `--type-icon`):
           a 24-unit Solar glyph drawn at 12px blurs into a blot on a 1x
           screen (the owner's pin 34 on the well's Copy: "the icon is very
           distorted here … at this size"). */
        xs: "h-control-xs mark-h-control-xs type-label",
        /* In a head control's compact form (side/head.ts, `data-form`), its
           words not drawn, it stands as its glyph: the mark box's sides
           round the glyph's cap-wide footprint make it the height's square,
           the glyph centred inside its edge, and a count it still says kept
           that inset from the glyph and the edge. */
        sm: "h-control-sm mark-h-control-sm glass-item:h-glass-item glass-item:mark-h-glass-item glass-item:[--mark-size:var(--spacing-icon-20)] in-form-compact:min-w-control-sm type-label",
        lg: "h-control-lg mark-h-control-lg",
        /* A control standing in a composer shell (the composer's surface brief, Composer:
           "34px Attach … and Send/Stop … each at the concentric 4px
           radius"): the default's recipe at the composer field's height. */
        composer: "h-control-md mark-h-control-md",
        /* A glyph alone is a control's own symbol, at the control step, 20
           (theme.css, the icon scale), from the 32px square up; the 24px
           square holds the 16 step, as its words would. */
        icon: "size-control-md mark-size-icon-20",
        "icon-xs": "size-control-xs mark-size-icon-16",
        "icon-sm":
          "size-control-sm mark-size-icon-20 glass-item:size-glass-item",
        /* A phone's icon control at the touch row's height (Find's Clear,
           Back and Peek). */
        "icon-lg": "size-control-lg mark-size-icon-20",
        /* A row's own square: the nav row's height (`--spacing-row`), for an
           action standing at the end of a row of the rail's (the sidebar
           header's Start session, beside the sheet's Close). */
        "icon-row": "size-row mark-size-icon-20",
        "icon-composer": "size-control-md mark-size-icon-20",
        /* Laid over a piece it presses for whole (a tile's cover), as big
           as its caller places it (`absolute inset-0`): it holds no words,
           its layer the piece's hover and press. */
        cover: "size-full",
        /* A row of the compact list's height (a design graph's tune row). */
        compact: "h-row-compact type-label",
      },
      /* The looks its callers draw over a variant, each as they drew it. */
      /** The ink: muted, muted until the pointer is on it, or destructive. */
      tone: {
        muted: "text-tx-2",
        quiet: "text-tx-2 not-aria-current-page:hover:text-tx",
        /** A bare symbol that removes (a list's minus in edit mode, as
            Reminders' is): the destructive ink, at rest and under the pointer. */
        destructive: "text-danger",
        /** A changed value's own mark (the design graph's restore glyph, where his pick marks a change by its glyph alone): the edit's ink. */
        edited: "text-accent",
      },
      /** An answer to an ask, filled in the status tint. Its hover holds
          over an open or invalid state, as the callers' own rules did: the
          halves keep the states apart for the variant sort. The tinted
          answers keep no edge, invalid too, and their tint fills under it
          (the callers' `background` shorthand put the clip back at the
          border box). */
      /** Its value is off what the house holds: its edge in the caution ink. */
      intent: { caution: "control-caution" },
      answer: {
        deny: "control-soft text-danger",
        approve: "control-soft text-success",
      },
      /** Its 44×44 area on every pointer, not only a finger's (DESIGN.md,
          The Peer Rule: Approve and Deny). */
      hit: { always: "hitbox hitbox:touch-area" },
      /** No edge of its own. */
      edge: { none: "control-quiet" },
      /** Its box: a prompt's answer (the label size at medium weight, the
          small corner), or 24px square. */
      fit: {
        prompt: "rounded-sm type-label",
        "prompt-wide": "rounded-sm px-space-4 type-label",
        "square-24": "size-control-xs mark-size-icon-16",
      },
      /** A control inset in a composer shell takes its concentric corner:
          the shell's radius less its inset and its edge, never under
          `radius-xs` (a shell padded past its radius left 0px); the prominent
          action beside a bar's glass, a capsule. */
      shape: {
        inset: "sc-concentric-xs",
        /* The one prominent action standing beside a bar's glass (HIG,
           Toolbars: the `.prominent` style, trailing): a capsule at the
           glass's height, so it is concentric with the corner it stands in,
           as the glass beside it is. Where a page sets them (the parts
           page's dials, glass-controls-part.svelte), `--capsule-px` is its
           side padding and `--capsule-min-w` the least width of a capsule
           of words; unset, its padding is the mark box's even room and it
           is as wide as its words. */
        capsule:
          "rounded-pill [--mark-r:var(--mark-pill)] [--rim-radius:var(--radius-pill)] not-data-box:[--box-px:var(--capsule-px)] not-data-box:min-w-capsule-min-w",
        /* An item standing on the top bar's floor beside the session tabs
           (TopBarItem): a tab's own shape, its top corners round and its
           foot square on the bar's line, so its fill never runs past the
           bar as a rounded foot would. */
        tab: "rounded-t-sm rounded-b-none",
      },
      /** In a view's bar (ViewBar, `data-bar`): the composer field's height,
          at least as wide, as wide as its glyph and count make it, never
          shrinking, at the bar's control corner. */
      look: {
        "in-bar":
          "group-data-bar:h-control-md group-data-bar:w-auto group-data-bar:min-w-control-md group-data-bar:flex-none group-data-bar:sc-concentric-xs",
        /* The top bar's burger, under a desk only: on a phone it stands on
           the bar's floor in a touch area that starts at the screen's edge,
           its glyph padded in from that edge and down to the tabs' centre
           line (its box never moved), in the bar's muted ink, and takes the
           pointer through a floating or underlaid bar. */
        burger:
          "desk:hidden max-desk:justify-start max-desk:ps-space-3 max-desk:pt-space-2 max-desk:text-tx-2 max-desk:focus-inset max-desk:group-data-floating/top:pointer-events-auto group-data-under/top:pointer-events-auto",
        /* A lane's own add (a setup's Add stage): the lane's well, a step
           down, as tall as a stage's column, its words muted. */
        lane: "control-sunk h-auto w-full rounded-lg min-h-22 max-phone:min-h-control-md gap-space-2 text-tx-2",
        /* A card that adds one to its set (a roster's Add member): the
           set's dashed outline at the card's corner and room, its words in
           a column. */
        "add-card":
          "control-outline control-dashed h-auto min-h-control-lg flex-col gap-space-2 whitespace-normal rounded-lg p-space-4 text-center",
        /* A document's tile in a message: the message's well, a step down,
           its glyph and name from the start. */
        doc: "control-sunk h-12 w-full max-w-64 justify-start gap-space-2 overflow-clip ps-space-2 pe-space-3 text-start",
        /* A value he changed, put back with a press (a design graph's
           edits): a capsule in the edit's highlight and ink. */
        edit: "control-highlight rounded-pill [--mark-r:var(--mark-pill)] max-w-full gap-space-1 text-accent type-meta",
      },
      /** It may shrink below its words, or up to a field's cap. */
      width: { shrink: "min-w-0", capped: "min-w-0 max-w-112" },
      /** Pulled into what stands beside it, or set off from it. */
      margin: {
        "start-gap": "ms-space-2",
        "beside-num": "peer-data-num/place:ms-0",
        /* Hung past its row's trailing edge by its own side padding and
           edge (mark-box's `--mark-gap` is the two), so its words end on
           that edge and its box and hover fill keep their size. */
        "hang-end": "-me-mark-gap",
      },
      /** Its words and mark spread apart. */
      gap: { loose: "gap-space-2" },
      /** Its focus ring inside its box (DESIGN.md, The One Ring Rule: "inset
          on rows, tabs and anything flush or clipped"): a button hung past
          a row's trailing edge onto the clip of the list it stands in
          (Caw's panel's Clear all, a fold's toggle, Send), or only while it
          is its row's last (`inset-last`: the update notice's footer). */
      ring: { inset: "focus-inset", "inset-last": "last:focus-inset" },
      /** Its inline padding: none (a link reading as text), or the caller's `--more-px`. */
      pad: { none: "px-0", more: "px-more-px" },
      /** Shown only when its row is in reach: under the pointer, focused, or
          under a finger. Disabled too, as the callers' own rules drew it
          over the kit's dimming: the halves keep the states apart. */
      reveal: {
        "value-hover":
          "coarse:opacity-100 opacity-0 not-disabled:focus-visible:opacity-100 coarse:disabled:opacity-100 disabled:opacity-0 disabled:focus-visible:opacity-100 group-hover/value:not-disabled:opacity-100 group-hover/value:disabled:opacity-100",
        "row-hover":
          "can-hover:opacity-0 can-hover:transition-[opacity] can-hover:duration-(--duration-fast) can-hover:ease-out can-hover:not-disabled:focus-visible:opacity-100 can-hover:disabled:opacity-0 can-hover:disabled:focus-visible:opacity-100 can-hover:group-hover:not-disabled:opacity-100 can-hover:group-hover:disabled:opacity-100",
        /* In reach whenever its row (`group/row`) is under the pointer or
           holds the focus anywhere in it, not only on the button itself
           (Files' Show in conversation, Files' surface brief, Files: "shown on the
           row's hover and focus and always under a finger"). */
        /* A session row's end action (Peek, Archive): under a fine
           pointer it stands over the row's end, out of the flow, shown
           while the row is under the pointer or holds the focus, its hover
           the hover fill by day and the plain fill at night; it slides
           with the row under a swipe and back at the exit's pace. */
        "session-row":
          "me-space-2 can-hover:absolute can-hover:inset-y-0 can-hover:end-session-action-end can-hover:my-auto can-hover:me-0 can-hover:opacity-0 group-hover/session-row:opacity-100 can-hover:group-focus-within/session-row:opacity-100 transition-control-slide group-data-swiping/session-row:translate-x-(--swipe-x) group-data-swiping/session-row:transition-none light:[--control-hover:var(--color-ui-2)]",
        "row-reach":
          "can-hover:opacity-0 can-hover:transition-[opacity] can-hover:duration-(--duration-fast) can-hover:ease-out can-hover:group-focus-within/row:not-disabled:opacity-100 can-hover:group-hover/row:not-disabled:opacity-100",
      },
      /** Its words and mark along its width, once it is wider than they
          are: from the start, as a row of a list does (a directory's row,
          Add task in a column's foot), its words' lines starting there too
          (a name in a growing span read centred, a button's own
          alignment), or the words at the start and the mark at the end, as
          a select trigger's (DESIGN.md, Inputs and fields: "Select trigger:
          the input's look with a sort-vertical glyph"). */
      align: { row: "justify-start text-start", trigger: "justify-between" },
      /** Drawn only in the wide layout: under the phone breakpoint (DESIGN.md,
          Layout, Breakpoints: 640px) the phone reaches the same action
          elsewhere. */
      layout: {
        wide: "max-phone:hidden",
        /* Drawn only on a desk: a narrower screen has no room for it. */
        desk: "max-desk:hidden",
        /* Drawn only where a pointer hovers: a finger swipes instead. */
        hover: "no-hover:hidden",
      },
      /** Open, it draws no fill while the pointer is off it (its words and
          chevron say it is open), or the pressed step (`surface-pressed`, the
          kit Toggle's on step) while what it opens stands. */
      expanded: {
        unfilled: "control-open-clear",
        pressed: "",
      },
      /** A path, in the mono face at the label size. */
      face: { path: "type-code" },
      /** The last of a row of actions: its end padding moved to its start
          (`--toggle-start`, `--end`), over the size's icon-side pads. */
      toggle: {
        last: "last:not-has-data-[icon=inline-start]:ps-button-toggle-start last:not-has-data-[icon=inline-end]:pe-button-end last:has-data-[icon=inline-start]:ps-button-toggle-start last:has-data-[icon=inline-end]:pe-button-end",
      },
      /** Its figures in tabular widths. */
      figures: { tabular: "tabular-nums" },
      /** Standing where a section head's count goes (ui/section-header
          `sectionHeadVariants`): pushed to the end in tabular figures, in the
          button's own face and ink. */
      head: { count: "ms-auto tabular-nums" },
      /** While its page is open (`aria-current="page"`), the selected tint
          (filling under the edge) and ink, at rest and under the pointer,
          crossing over --duration-fast; its press scales at once, and the
          press tint still darkens it (The Press Rule). */
      current: {
        selected: "aria-current-page:text-accent",
      },
    },
    defaultVariants: {
      variant: "neutral",
      size: "default",
    },
  });

  export type ButtonVariant = VariantProps<typeof buttonVariants>["variant"];

  /**
   * The primary's look on an element the kit's Button does not render (a
   * toast's action, which sonner draws), for a claim only, as Button's
   * `seat` is: its surface holds that one act.
   */
  export function primaryLook(
    _claim: PrimaryClaim,
    looks: { size?: ButtonSize; class?: string } = {}
  ): string {
    return cn(buttonVariants({ size: looks.size }), PRIMARY, looks.class);
  }
  export type ButtonSize = VariantProps<typeof buttonVariants>["size"];

  /** The looks a caller draws over its variant and size. */
  type ButtonLooks = Omit<
    VariantProps<typeof buttonVariants>,
    "variant" | "size"
  >;

  export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
    WithElementRef<HTMLAnchorAttributes> &
    ButtonLooks & {
      variant?: ButtonVariant;
      /**
       * Its surface's claim on the primary (`claimPrimary()`): while it
       * holds it, it draws the surface's one primary over its variant; a
       * claim that yields gives the variant back while another holds the
       * surface's seat.
       */
      seat?: PrimaryClaim;
      size?: ButtonSize;
      /**
       * The button's words, for a button that runs something: with `label`
       * the button draws its own icon slot and label, and `pending` can
       * change both. Without it, the children are drawn as given.
       */
      label?: string;
      /**
       * The icon in the slot at rest. Given without `label`, it is an
       * icon-only button: the slot alone, named by its `aria-label`.
       */
      icon?: Component<SVGAttributes<SVGSVGElement>>;
      /**
       * The work this button started is running. The icon slot spins, the
       * label cross-fades to `pendingLabel` (the button is as wide as the
       * wider of the two from the start), and the button holds its place and its focus but takes no press. When it
       * ends without `failed`, a check stands in the slot for --duration-loop.
       */
      pending?: boolean;
      /** What the label says while pending ("Saving…"); unchanged if unset. */
      pendingLabel?: string;
      /** The glyph its slot plays while pending: the spinner's comet (default), or `sending`, an arrow flying out of the 5×5, for an action that sends. */
      pendingGlyph?: "loading" | "sending";
      /**
       * Every wording `label` and `pendingLabel` take in the run this
       * button starts (a stop tray's confirm: "Stop 3 and turn off",
       * "Stopping 3…", "Caw is off"): it is as wide as the widest of them
       * from the start, so its words change and nothing beside it moves.
       */
      words?: readonly string[];
      /** The work that just ended failed: no check. */
      failed?: boolean;
      /**
       * The share of the work done (0 to 1), for work that counts: above 0
       * the slot draws a ring filled to it instead of the spinner.
       */
      progress?: number;
      /** Drawn in the icon slot over its icon: what lands there. */
      arrivals?: Snippet;
      /**
       * The button asks before it acts: its first press arms it, its label
       * turning to this ("Press again to delete") while a line along its
       * rim runs out over the arm window (timing.ts); a second press in that time acts
       * (`onclick`). It disarms when the time runs out, on Escape, or when
       * focus leaves it (owner's pick, 2026-11-24: press again).
       */
      confirm?: string;
      /**
       * Its icon comes and goes: the button keeps room for it while it is
       * away, so its width never changes; the icon fades in its slot.
       */
      holdsIcon?: boolean;
      /**
       * The side its icon slides in from when it comes into an empty slot,
       * and leaves to: the start (default) or the end (a pin).
       */
      iconFrom?: GlyphSide;
      /** What the label says while the work's good end is shown ("Sent"). */
      doneLabel?: string;
      /** What the label says while the work's failure is shown ("Not sent"). */
      failedLabel?: string;
    };
</script>

<script lang="ts">
  import PendingContent, { whileIdle } from "./pending-content.svelte";
  import { seatHere } from "./primary-seat.svelte.js";
  import RimCountdown from "./rim-countdown.svelte";
  import { armMs } from "./timing.js";

  let {
    class: className,
    variant = "neutral",
    seat,
    size = "default",
    tone,
    intent,
    answer,
    hit,
    edge,
    fit,
    shape,
    look,
    width,
    margin,
    gap,
    ring,
    pad,
    reveal,
    align,
    layout,
    expanded,
    face,
    toggle,
    figures,
    head,
    current,
    ref = $bindable(null),
    href,
    type = "button",
    disabled,
    label,
    icon,
    pending = false,
    pendingLabel,
    pendingGlyph,
    words,
    failed = false,
    progress,
    arrivals,
    confirm,
    holdsIcon = false,
    iconFrom,
    doneLabel,
    failedLabel,
    onclick,
    onkeydown,
    onfocusout,
    children,
    ...restProps
  }: ButtonProps = $props();

  /** The seat of the surface it stands on, where its claim takes its place. */
  const surface = seatHere();
  /** How it stands on its surface's seat while it holds a claim. */
  const holder = $derived(
    seat
      ? { claim: seat, words: () => ref?.textContent?.trim() || label || "" }
      : undefined
  );
  /** It draws its surface's primary: it holds the claim, and the claim draws there. */
  const primary = $derived(
    holder !== undefined && (surface?.draws(holder) ?? true)
  );
  $effect(() => (holder && surface ? surface.hold(holder) : undefined));

  const classes = $derived(
    cn(
      buttonVariants({
        variant: primary ? "neutral" : variant,
        size,
        tone,
        intent,
        answer,
        hit,
        edge,
        fit,
        shape,
        look,
        width,
        margin,
        gap,
        ring,
        pad,
        reveal,
        align,
        layout,
        expanded,
        face,
        toggle,
        figures,
        head,
        current,
      }),
      primary && PRIMARY,
      confirm !== undefined && "relative",
      className
    )
  );

  /**
   * Given an icon and no label, it holds its icon slot alone: on a mark
   * line (DESIGN.md, The Mark Line Rule) it is a box, centred as one, and
   * says so (`data-box`) rather than being found by what it holds.
   */
  const iconOnly = $derived(label === undefined && icon !== undefined);

  /** Armed by a first press, for four loops (armMs), when it asks before it acts. */
  let armed = $state(false);
  let armTimer: ReturnType<typeof setTimeout> | undefined;
  const disarm = () => {
    clearTimeout(armTimer);
    armed = false;
  };
  $effect(() => () => clearTimeout(armTimer));

  const press = whileIdle(
    () => pending,
    (
      event: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }
    ) => {
      if (confirm !== undefined && !armed) {
        armed = true;
        armTimer = setTimeout(disarm, armMs());
        return;
      }
      disarm();
      onclick?.(event);
    }
  );
  /** Escape takes an arming back, and goes no further while it does. */
  const keydown = (
    event: KeyboardEvent & { currentTarget: EventTarget & HTMLButtonElement }
  ) => {
    if (armed && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      disarm();
      return;
    }
    onkeydown?.(event);
  };
  const focusout = (
    event: FocusEvent & { currentTarget: EventTarget & HTMLButtonElement }
  ) => {
    disarm();
    onfocusout?.(event);
  };
</script>

{#snippet content()}
  <!-- Its own slot when it is given an icon or a label (an icon-only
       button passes `icon` and its `aria-label`); its children otherwise. -->
  {#if label === undefined && icon === undefined}
    {@render children?.()}
  {:else}
    <PendingContent
      {armed}
      {arrivals}
      {confirm}
      {doneLabel}
      {failed}
      {failedLabel}
      {holdsIcon}
      {iconFrom}
      {icon}
      {label}
      {pending}
      {pendingGlyph}
      {pendingLabel}
      {progress}
      {words}
    />
  {/if}
{/snippet}

{#if href}
  <a
    aria-disabled={disabled}
    class={classes}
    data-box={iconOnly || undefined}
    data-slot="button"
    data-variant={primary ? "primary" : variant}
    href={disabled ? undefined : href}
    {onclick}
    {onkeydown}
    {onfocusout}
    role={disabled ? "link" : undefined}
    tabindex={disabled ? -1 : undefined}
    bind:this={ref}
    {...restProps}
  >
    {@render content()}
  </a>
{:else}
  <button
    aria-busy={pending || undefined}
    aria-disabled={pending || undefined}
    class={classes}
    data-armed={armed || undefined}
    data-box={iconOnly || undefined}
    data-slot="button"
    data-variant={primary ? "primary" : variant}
    {disabled}
    onclick={press}
    onfocusout={focusout}
    onkeydown={keydown}
    {type}
    bind:this={ref}
    {...restProps}
  >
    {@render content()}
    {#if confirm !== undefined}
      <RimCountdown {armed} />
    {/if}
  </button>
{/if}
