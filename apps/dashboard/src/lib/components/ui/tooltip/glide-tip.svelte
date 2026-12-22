<script lang="ts">
  /**
   * The glass's one tooltip (glide.ts): the Root its items' tips are
   * tethered to, saying the words of the item it stands at. It fades in as
   * every tooltip does (tooltip-content). While it stays open and the
   * pointer moves to another item, it is one shape travelling (DESIGN.md,
   * Tooltip: "within one glass slides between items over --duration-fast"):
   * its place, its width and its height move together on one clock, and its
   * words morph as the house swaps words (MorphText).
   *
   * It is a CSS transition of its own numbers (theme.css `tip-glides`), over
   * `--duration-fast` on the drawer's curve: what is measured here, its
   * words' size and how far the new item stands from the last, is written on
   * it once per change. Its layer's box takes the new item and the new size
   * at once (anchored.svelte.ts stands it there by CSS anchor positioning,
   * which transitions in no engine, clear of the viewport's edges), and the
   * bubble goes there inside it. So its two edges go straight from the last
   * item's to this one's and never pass the viewport's; caught mid-way, it
   * goes on from where it is drawn. Its size is `sizer`'s: the same words
   * laid out unseen, read once the new ones are in the page.
   *
   * It is laid out on each frame, never scaled on the compositor: its ring,
   * its shadow and its corners are drawn on its box, so a scale from 56 to
   * 320 wide draws them nearly six times too wide, and a clip cuts the ring
   * and the shadow away.
   *
   * Words that take more than a line land without a morph: torph sets a
   * morph's words in one line that never breaks (MorphText `wrap`), and a
   * long line stood cut at both ends. Plain, they break where the sizer's do.
   *
   * With reduced motion it moves to the new item at once and only its
   * words cross (MorphText's fade).
   */
  import { untrack } from "svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { KbdGroup } from "../kbd/index.js";
  import MorphText from "../morph-text/morph-text.svelte";
  import { type Glide, isGlideWords, type GlideWords as Words } from "./glide";
  import Root from "./tooltip.svelte";
  import Content from "./tooltip-content.svelte";

  let { tether }: { tether: Glide } = $props();

  /** How far it stands clear of the viewport's edges, px: it never touches one. */
  const CLEAR = 8;

  /** How its words are laid out, seen and measured alike: the two break at the same places. */
  const laid = "inline-flex w-max max-w-80 items-center gap-items px-inset";

  /** The properties whose run moves what stands inside the element run on: its place, its size, its transform. */
  const MOVES =
    /^(?:transform|translate|scale|rotate|top|right|bottom|left|inset.*|width|height|margin.*)$/u;
  const moves = (effect: KeyframeEffect): boolean =>
    effect
      .getKeyframes()
      .some((frame) => Object.keys(frame).some((key) => MOVES.test(key)));

  /**
   * The runs that still move `el`: on it or round it, running, ending (a
   * loop is the page's own), and of a property that moves it, so a row's
   * own colour easing in under the pointer holds no tooltip back.
   */
  const movingAround = (el: Element): Animation[] =>
    document.getAnimations().filter((one) => {
      const { effect } = one;
      return (
        one.playState === "running" &&
        effect instanceof KeyframeEffect &&
        effect.target?.contains(el) &&
        Number.isFinite(effect.getComputedTiming().endTime) &&
        moves(effect)
      );
    });

  let open = $state(false);
  /** It has stood a frame: a move from here glides, its first placing never does. */
  let gliding = $state(false);
  let tip = $state<HTMLElement | null>(null);

  /** The item it stands at, and its words: bits-ui's registry of the tethered triggers. */
  const item = $derived(tether.state.registry.activeTriggerNode);

  /**
   * Its item stands still: the tooltip is built (`shown`) only once nothing
   * moves the item, and a frame past the open at the soonest. A row the
   * surface focused as it opened (a popover's list opened by a key) moves
   * with the surface's entrance: built then, the tooltip's layer read the
   * side it took off a row still moving, and stood its rise from there.
   * Once open, it glides from item to item without waiting again.
   */
  let standing = $state(false);
  const shown = $derived(open && standing);
  $effect(() => {
    if (!open) {
      standing = false;
      return;
    }
    const at = item;
    if (!at || untrack(() => standing)) {
      return;
    }
    let moving: Animation[] = [];
    let gone = false;
    // Read on the layout the frame has done (frame-observer `readNext`): asked
    // in a frame callback, the read laid the page out ahead of that frame.
    const still = frameObserver(
      () => {
        if (moving.length === 0) {
          standing = true;
          return;
        }
        Promise.allSettled(moving.map((one) => one.finished)).then(() => {
          if (!gone) {
            still.readNext();
          }
        });
      },
      {
        read: () => {
          moving = movingAround(at);
        },
      }
    );
    still.readNext();
    return () => {
      gone = true;
      still.disconnect();
    };
  });

  $effect(() => {
    if (!shown) {
      gliding = false;
      return;
    }
    const frame = requestAnimationFrame(() => {
      gliding = true;
    });
    return () => cancelAnimationFrame(frame);
  });
  const words = $derived.by(() => {
    const payload = tether.state.registry.activePayload;
    return isGlideWords(payload) ? payload : null;
  });
  /** The same words laid out unseen: the size the tooltip goes to. */
  let sizer = $state<HTMLElement | null>(null);
  /** The words fill the widest line a tooltip takes, so they break: plain until the sizer is read. */
  let breaks = $state(true);

  /**
   * Its middle along the side it stands on once it is on `at` at `size`:
   * its item's, kept CLEAR of the viewport's edges as its layer keeps it
   * (anchored.svelte.ts); and how far its item's middle is off it.
   */
  const landsOn = (at: Element, size: DOMRect, side: Words["side"]) => {
    const box = at.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const [middle, half, room] =
      side === "top" || side === "bottom"
        ? [box.left + box.width / 2, size.width / 2, clientWidth]
        : [box.top + box.height / 2, size.height / 2, clientHeight];
    const lands = Math.min(Math.max(middle, CLEAR + half), room - CLEAR - half);
    return { lands, off: middle - lands };
  };

  /** What it last went to: its item, the size it took, and its place along its side, each move so far added up. */
  let last: { along: number; at: Element; size: DOMRect } | null = null;

  // Once the new words are in the page: the size they take, and the way from
  // the last item to theirs, both as they stand now (the page may have
  // scrolled since). A bubble just built, or one whose item is gone, has no
  // way to go.
  $effect(() => {
    const at = item;
    const now = words;
    const node = tip;
    const measured = sizer;
    if (!(node && measured && at && now)) {
      last = null;
      return;
    }
    const size = measured.getBoundingClientRect();
    const { lands, off } = landsOn(at, size, now.side);
    const from = last?.at.isConnected ? last : null;
    const way = from ? lands - landsOn(from.at, from.size, now.side).lands : 0;
    const along = (from?.along ?? 0) + way;
    breaks =
      size.width >= Number.parseFloat(getComputedStyle(measured).maxWidth);
    last = { along, at, size };
    const goesTo = {
      "--tip-fit-w": size.width,
      "--tip-fit-h": size.height,
      "--tip-fit-off": off,
      "--tip-fit-at": along,
    };
    for (const [property, px] of Object.entries(goesTo)) {
      node.style.setProperty(property, `${px}px`);
    }
  });
</script>

<Root {tether} bind:open>
  {#snippet children({ payload })}
    {#if payload && shown}
      <!-- 8px clear of the viewport's edges: it never touches one. -->
      <Content
        class="tip-glides"
        collisionPadding={CLEAR}
        customAnchor={item}
        data-gliding={gliding || undefined}
        side={payload.side}
        bind:ref={tip}
      >
        <!-- The words at their own size (`laid`, the padding the box gives
             them taken back), clipped to the box (never its arrow, which
             stands outside it) and centred in it, so a box narrower or
             wider than them for a frame of the glide cuts them evenly and
             never breaks them elsewhere. -->
        <span
          class="flex min-w-0 flex-auto items-center self-stretch justify-center overflow-clip fold-flat"
          ><span class={["-mx-inset flex-none", laid]}
            >{@render said(payload, breaks)}</span
          ></span
        >
        <!-- The same words laid out unseen at their own size: the size the
             tooltip goes to. -->
        <span
          bind:this={sizer}
          aria-hidden="true"
          class={[
            "pointer-events-none invisible absolute start-0 top-0 py-items",
            laid,
          ]}
        >
          {@render said(payload, true)}
        </span>
      </Content>
    {/if}
  {/snippet}
</Root>

{#snippet said(payload: Words, plain = false)}
  <span class="whitespace-pre-line"
    >{#if payload.title}
      <strong data-slot="block" class="block font-medium"
        >{#if plain}{payload.title}{:else}<MorphText
            text={payload.title}
          />{/if}</strong
      >
    {/if}{#if plain}{payload.label}{:else}<MorphText
        text={payload.label}
      />{/if}</span
  >
  {#if payload.keys}
    <KbdGroup keys={payload.keys} />
  {/if}
{/snippet}
