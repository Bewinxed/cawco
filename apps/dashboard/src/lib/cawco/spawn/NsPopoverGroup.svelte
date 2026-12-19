<script lang="ts">
  import { Popover } from "bits-ui";
  import { type Snippet, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { layerProps } from "#lib/components/ui/anchored.svelte.js";
  /**
   * One popover surface for a row of triggers. Opening a sibling while one is
   * open glides the surface to the new trigger — position, width and height —
   * and fades the new content in, instead of closing one popover and opening
   * the next. The triggers are NsPopovers rendered anywhere inside `children`.
   *
   * A group inside another group is no surface of its own: its triggers join
   * the outer one, so a row of chips nested in a larger form (the model row's
   * tool chips in New Session) glides with the form's chips rather than
   * opening a second surface beside theirs.
   */
  import {
    drawn,
    own,
    pressable,
  } from "#lib/components/ui/floating-presence.js";
  import {
    glidePlacement,
    glidePopoverVariants,
  } from "#lib/components/ui/glide-popover/index.js";
  import PopoverRoot from "#lib/components/ui/popover/popover.svelte";
  import { touchAway } from "#lib/components/ui/touch-away.js";
  import { animate } from "#lib/platform/motion/animate.js";
  import { dur, ease } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn } from "#lib/utils.js";
  import {
    type PopoverMember,
    popoverGroup,
    popoverRows,
    popoverWidth,
    providePopoverGroup,
    screenInset,
  } from "./popover-group.svelte";

  let {
    children,
    open: held = true,
  }: {
    children: Snippet;
    /**
     * What holds the triggers is open (New Session's form). As it shuts
     * (×, Escape, a swipe down) its open member shuts with it and its
     * surface goes at once, with no exit of its own: the sheet's slide is
     * the motion. Left to play its exit, the surface stood where it was
     * laid out (Safari's anchors do not follow the sheet's transform) over
     * the dashboard for 360ms after the sheet had gone.
     */
    open?: boolean;
  } = $props();

  /** Its inset from the screen's edge (`screenInset`). */
  const inset = $derived(screenInset());

  const outer = popoverGroup();
  const group = outer ?? providePopoverGroup();
  const active = $derived(
    outer ? undefined : group.members.find((member) => member.open)
  );
  /** What the surface shows; it outlives `active` so the exit plays with content. */
  let shown = $state.raw<PopoverMember | undefined>(undefined);
  /** Set once the open surface retargets a sibling, cleared when it closes. */
  let morphing = $state(false);

  /** Its holder shut while it stood open: it goes at once (`open`). */
  let dropped = $state(false);
  /** The member the surface was last open on; cleared when it closes. */
  let last: PopoverMember | undefined;
  $effect.pre(() => {
    const next = active;
    if (next) {
      dropped = false;
    } else {
      morphing = false;
      last = undefined;
      return;
    }
    if (last && last !== next) {
      morphing = true;
    }
    last = next;
    shown = next;
    if (!kept.includes(next)) {
      kept = [...kept, next];
    }
  });
  /**
   * Every member the surface has shown, its content built at its first open
   * and kept while the form stands, the surface itself kept as it closes:
   * shown again, it is drawn as it was left, nothing mounted. Built again on
   * each press, the location chip's (its repository list, owner strip,
   * tabs, tooltips) held a switch to it 45–50ms, frames dropped before the
   * surface's glide began. Nothing is built before its first press: a
   * member's content is the press's to build.
   */
  let kept = $state.raw<PopoverMember[]>([]);
  /** The kept members still in the group, in the order they were first shown. */
  const keptNow = $derived(
    kept.filter((member) => group.members.includes(member))
  );
  /** The member the surface stands for: the one shown, or last shown. */
  const surface = $derived(shown ?? keptNow[0]);
  const open = $derived(active !== undefined);
  /**
   * Its layer's box: on the open member's trigger, gliding to a sibling's
   * from where it was drawn while the surface morphs (`data-anchor-glide`,
   * kit anchored.svelte.ts).
   */
  const layer = layerProps(() =>
    glidePlacement({
      align: surface?.align ?? "start",
      anchor: surface?.trigger,
      inset,
    })
  );
  /** A press on any member's trigger keeps the surface: it glides there, or that trigger shuts it. */
  const keeps = () => group.members.map((member) => member.trigger);
  const away = touchAway(keeps);

  $effect(() => {
    if (!held) {
      const standing = untrack(() => active);
      if (standing) {
        dropped = true;
        standing.onchange(false);
      }
    }
  });

  const reduceMotion = new MediaQuery("(prefers-reduced-motion: reduce)");
  /**
   * A member's content as it is shown: on a retarget, it fades in after
   * the surface sets out, and takes the focus the way a fresh open does.
   */
  const showing = (member: PopoverMember) => (node: HTMLElement) => {
    if (shown !== member || !open) {
      return;
    }
    // What its content asks focus for (`data-autofocus`: the repository
    // search), once the surface's own focus scope has placed it.
    const asked = node.querySelector<HTMLElement>("[data-autofocus]");
    const frame = asked
      ? requestAnimationFrame(() => asked.focus())
      : undefined;
    if (!morphing) {
      return () => {
        if (frame !== undefined) {
          cancelAnimationFrame(frame);
        }
      };
    }
    if (!reduceMotion.current) {
      animate(node, [{ opacity: 0 }, { opacity: 1 }], {
        duration: dur("--duration-base"),
        delay: dur("--duration-fast") / 2,
        easing: ease("--ease-out"),
        fill: "backwards",
      });
    }
    if (member.takeFocus && !asked) {
      node
        .querySelector<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [tabindex="0"]'
        )
        ?.focus();
    }
    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  };

  /**
   * A member's rows, or its chosen row, among the shown member's alone. The
   * members kept built stand in the same surface, unseen at their own width
   * at its top-start corner: found by the surface's highlight, the chosen
   * row of one kept there (the lifetime's Persistent, the machine picked)
   * held the selection pill for the member shown, at that member's width
   * and on the surface's inset, short of the shown row's end and over the
   * surface's edge. The shown one says so in `data-active`, an attribute
   * the highlight hears change, so the pill moves to the next member's
   * chosen row as the surface glides there.
   */
  const shownOnly = (selector: string | undefined) =>
    selector && `[data-ns-member][data-active] :is(${selector})`;
</script>

{@render children()}
{#if !outer}
  <!-- The kit's Root (root-open): a member open as the page mounts (a
       sign-in a reload brought back open) registers after the Root is made,
       and bits-ui's own would never draw it. -->
  <PopoverRoot
    onOpenChange={(value) => {
      if (!value) {
        active?.onchange(false);
      }
    }}
    {open}
  >
    {#if surface}
      <Popover.ContentStatic
        data-ns-pop
        forceMount
        preventOverflowTextSelection={false}
        class={cn(
          "ns-theme",
          glidePopoverVariants({ height: surface?.tall ? "room" : "cap" })
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (surface?.onclosefocus?.()) {
            return;
          }
          const focused = document.activeElement;
          if (
            !focused ||
            focused === document.body ||
            focused.closest("[data-ns-pop]")
          ) {
            surface?.trigger?.focus();
          }
        }}
        onInteractOutside={(event) => {
          const { target } = event;
          if (
            target instanceof Node &&
            keeps().some((kept) => kept?.contains(target))
          ) {
            event.preventDefault();
          }
        }}
        onOpenAutoFocus={(event) => {
          if (!surface?.takeFocus) {
            event.preventDefault();
          }
        }}
        style={`--ns-pop-width:${popoverWidth(surface.width)}`}
        trapFocus={false}
      >
        {#snippet child({ props, open })}
          {@const seen = drawn(props)}
          <!-- Closing, it lets presses through to the page (floating-presence).
                 It glides to each new placement while the surface morphs.
                 Closed and gone, it stands kept (bits-ui's forceMount), its
                 content built, unseen, unrendered and out of reach: the next
                 press draws it as it was left, nothing mounted. -->
          <div
            {...layer}
            {@attach away}
            class={seen && !dropped
              ? undefined
              : "clipped-away content-visibility-hidden"}
            data-offscreen={!seen || undefined}
            data-anchor-glide={morphing || undefined}
            inert={!seen}
          >
            <!-- The label names what the trigger holds, so it changes as the
                 reader types or picks inside the surface. It is set here, on
                 the element: as a prop of Popover.Content each change
                 re-mounts bits-ui's focus scope, and focus leaves the field
                 for the trigger. -->
            <div
              {...own(props)}
              class={["isolate", own(props).class]}
              aria-label={surface?.label}
              id={`${surface?.id}-popover`}
              role="presentation"
              style:pointer-events={pressable(open)}
              {@attach popoverRows(shownOnly(surface?.rows), {
                selected: shownOnly(surface?.selected),
              })}
              {@attach morph({
                ms: dur("--duration-slow"),
                followUnfolds: true,
                placed: true,
                width: true,
              })}
            >
              <!-- The surface tweens to its content's next size (motion/
                     morph), width and height, as it glides to a sibling or
                     its own list filters. The size it tweens to is read at
                     the new trigger's width, and its layer's box is held at
                     it (`placed`), so the box glides once, to where the
                     surface lands, on the size tween's clock. A question
                     unfolding in it (Full Send's) is the one motion, the
                     surface laid out at its size frame by frame. A fresh
                     open is drawn at its own content's size. -->
              {#each keptNow as member (member.id)}
                {@const on = member === shown}
                <!-- As the surface: a row with a long path shrinks and
                       ellipsises it, never widening the set past it. One
                       not shown stands out of the flow at its own width,
                       unseen and unrendered, its layout kept. -->
                <!-- The one shown clips at the surface's inset (padded by
                       the surface's own padding and pulled back as far, so
                       its rows stand where they did and their rings and
                       lifts draw in the room): its rows enter rising from
                       below (`ns-in`, --spacing-items), and the last row's lift
                       reached past the inset into the surface's scrollable
                       overflow, a scrollbar standing for the entry and going
                       as it landed, the rows shifting with it. -->
                <div
                  data-active={on || undefined}
                  data-ns-member
                  class={on
                    ? "-m-items grid grid-cols-1 content-start gap-ns-pop-gap overflow-clip px-items pt-items fold-room-items"
                    : "clipped-away absolute start-0 top-0 grid w-(--kept-w) grid-cols-1 content-start gap-ns-pop-gap content-visibility-hidden"}
                  inert={!on}
                  style={`--ns-pop-gap:${member.gap}px;--kept-w:${popoverWidth(member.width)}`}
                  {@attach showing(member)}
                >
                  {@render member.children()}
                </div>
              {/each}
            </div>
          </div>
        {/snippet}
      </Popover.ContentStatic>
    {/if}
  </PopoverRoot>
{/if}
