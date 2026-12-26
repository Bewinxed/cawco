<script lang="ts">
  /**
   * The sidebar's usage meter: what each account and plan has left, in one
   * row of dot-matrix bars (RunwayRow) that opens each account (RunwayLimits): a
   * popover over it with a fine pointer, the house bottom sheet under a
   * finger, with the way to the Usage page at its foot. Everything it says
   * of the next five hours is the hub's forecast (runway.ts). While the
   * limits are on their way the row stands at its height with the live mark
   * and nothing to press.
   */
  import { usageMeterWords } from "@cawco/core/words/usage-meter";
  import { onMount } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { HARNESS_INK } from "../mark";
  import { railHeld } from "../rail-build.svelte";
  import { accountsStore } from "../stores/accounts.svelte";
  import { nearTime } from "../usage";
  import { startForecast, usage } from "./forecast.svelte";
  import { limits } from "./limits.svelte";
  import { noticesOn, resetsOn } from "./offers";
  import RunwayLimits from "./RunwayLimits.svelte";
  import RunwayRow from "./RunwayRow.svelte";
  import { allOut, fmt, HORIZON_MS, stopFigure } from "./rings";
  import {
    type Charge,
    chargeOf,
    chargePhrase,
    planCharge,
    type RunwayAccount,
    WHOLE_HOURS,
  } from "./runway";

  onMount(startForecast);

  /** What is left on each account and plan, in the person's own order, which no hand-over shuffles; none with nothing to draw. */
  function chargesOf(
    claudes: RunwayAccount[],
    from: number,
    at: number,
    carrier: string | null
  ): Charge[] | null {
    if (claudes.length + limits.plans.length === 0) {
      return null;
    }
    const place = new Map(
      accountsStore.accounts?.accounts.map((one) => [one.id, one.order])
    );
    return claudes
      .toSorted(
        (a, b) => (place.get(a.ring.id) ?? 0) - (place.get(b.ring.id) ?? 0)
      )
      .map((one) => chargeOf(one, from, at, carrier))
      .concat(
        limits.plans.map((plan) =>
          planCharge(
            plan,
            plan.ring.id === usage.openCode?.id
              ? HARNESS_INK.opencode
              : HARNESS_INK.antigravity,
            at
          )
        )
      );
  }

  /**
   * All the row says, read off the forecast and the time, held while the
   * phone's sheet it stands in is closed (rail-build `railHeld`): nothing in
   * a closed sheet is drawn again, and it reads them again as it opens.
   */
  const held = railHeld(() => {
    const { claude, now, spans } = usage;
    const signins = accountsStore.accounts?.signins ?? [];
    /** Claude's accounts in the order new sessions take them. */
    const accounts = (claude?.accounts ?? []).map((ring): RunwayAccount => ({
      ring,
      name: limits.nameOf(ring),
      resets: resetsOn(accountsStore.accounts, ring.id, now),
      signedIn: signins.some(
        (one) => one.accountId === ring.id && one.state === "signed-in"
      ),
    }));
    const notices = noticesOn(
      accountsStore.accounts,
      accounts.map((one) => one.ring.id),
      now
    );
    const stop = claude ? stopFigure(claude, now) : null;
    const lastsMs =
      claude?.stopAt && claude.stopAt - now < HORIZON_MS
        ? claude.stopAt - now
        : null;
    const charges = chargesOf(
      accounts,
      spans[0]?.from ?? now,
      now,
      claude?.carry?.id ?? null
    );
    const out = allOut(
      accounts.filter((one) => one.signedIn).map((one) => one.ring),
      now
    );
    if (charges && out) {
      return {
        back: out.first
          ? usageMeterWords.fullAgain(
              limits.nameOf(out.first.ring),
              nearTime(out.first.at, now)
            )
          : null,
        charges,
        notices,
        phrase: usageMeterWords.allOut(nearTime(out.at, now)),
      };
    }
    const back =
      claude?.back && claude.backAt !== null
        ? usageMeterWords.backOn(
            limits.nameOf(claude.back),
            fmt(claude.backAt - now).replace(WHOLE_HOURS, "")
          )
        : null;
    const phrase = charges
      ? chargePhrase(charges, stop, lastsMs)
      : limits.empty;
    return {
      back,
      charges,
      notices,
      phrase,
    };
  });
  const { back, charges, notices, phrase } = $derived(held());

  let open = $state(false);

  const touch = new MediaQuery(
    "(hover: none), (pointer: coarse), (max-width: 640px)"
  );
  /** A pointer's open leaves focus on the row; a key's moves it in. */
  let byPointer = false;
  const keepFocus = (event: Event) => {
    if (byPointer) {
      event.preventDefault();
    }
  };
  const trigger = $derived({
    "aria-label": `${phrase}. ${usageMeterWords.show}`,
    "data-meter": "",
    look: "runway" as const,
    onkeydown: () => {
      byPointer = false;
    },
    onpointerdown: () => {
      byPointer = true;
    },
  });
</script>

{#snippet row()}
  <RunwayRow {charges} {phrase} quiet={open} />
{/snippet}

{#snippet list(sheet: boolean)}
  <!-- Its height follows what it lists: an account or a provider arriving.
       Its words stand on the inset of the surface it opens in: a float's
       (`steps-in-float`), or the sheet's, which pads its own sides and foot
       by a page's (`steps-in-page`). -->
  <div
    class={[
      "flex min-h-0 flex-col",
      sheet ? "steps-in-page pt-sheet-room" : "p-inset",
    ]}
    data-meter-accounts
    {@attach morph()}
  >
    <div class="dm-columns flex min-h-0 flex-col">
      <!-- The accounts scroll edge to edge of the surface, so what is drawn
           round a control in them (a ring, a shadow) is never cut at the
           inset. The room over the foot is the list's own: its last line's
           glyphs reach a pixel past their line, and with no room under them
           a list that fits stood a pixel over its box and drew a
           scrollbar. -->
      <div
        class="kit-edge-fade-block -mx-inset min-h-0 overflow-y-auto px-inset fold-room-groups"
      >
        <RunwayLimits {back} charges={charges ?? []} {notices} {phrase} />
      </div>
      <Button
        class={sheet ? "w-full" : "self-start"}
        href="/usage"
        label={usageMeterWords.open}
        size={sheet ? "lg" : "sm"}
        variant="neutral"
      />
    </div>
  </div>
{/snippet}

{#if !(limits.shown || limits.gap || limits.read)}
  <p
    class="mark-line row-inset flex h-runway-row items-center gap-inside type-meta text-tx-2"
    role="status"
  >
    <LiveDot class="mark-room" status="loading" tone="muted" /><span
      >{limits.empty}</span
    >
  </p>
{:else if touch.current}
  <Drawer.Root bind:open>
    <Drawer.Trigger
      {...trigger}
      class="hitbox pointer-coarse:hitbox:touch-area"
    >
      {@render row()}
    </Drawer.Trigger>
    <Drawer.Content onOpenAutoFocus={keepFocus} title={usageMeterWords.title}>
      {@render list(true)}
    </Drawer.Content>
  </Drawer.Root>
{:else}
  <Popover.Root bind:open>
    <Popover.Trigger {...trigger}>{@render row()}</Popover.Trigger>
    <!-- It stands on the row's fill edge, a notch from the rail's (the
         row's `row-inset`), so its words stand on the row's line. -->
    <Popover.Content
      align="start"
      collisionPadding={4}
      gap="none"
      onOpenAutoFocus={keepFocus}
      pad="none"
      side="top"
      width="wide"
    >
      {@render list(false)}
    </Popover.Content>
  </Popover.Root>
{/if}
