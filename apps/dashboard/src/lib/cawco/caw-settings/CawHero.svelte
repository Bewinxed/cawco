<script lang="ts">
  import { cawOffWords } from "@cawco/core/words/caw-off";
  /**
   * The head of Caw's settings: a hero picture of Caw awake or asleep,
   * edge to edge across the panel's top, its top corners the panel's, and
   * his one switch on it. The switch (CawLeadSwitch, the head's and the
   * details tray's own) stands at the hero's top-right corner in a capsule
   * of the bar's Liquid Glass (BarGlass, a head's floating group), which
   * keeps its label readable over the day scene and the night one. The
   * picture's foot fades through a short gradient into the panel's surface
   * (`surface-raised`). What being asleep means is said where it is chosen,
   * in the confirm card, and in the switch's tooltip while he sleeps, so
   * nothing under the hero moves as he turns. Turning him off with sessions running asks in a card that
   * comes down out of the capsule, one shape with it (CawLeadSwitch's
   * `hang`, BarCard), and goes back up into it; what the switch says after
   * it (the stops parked there once put away, a refusal) stands under the
   * hero.
   *
   * Flipping him turns the hero between the awake and the asleep scene
   * once the hub says he turned, the two blending as the light shifts
   * (`turn`): both stand in one cell, so nothing around them
   * moves. The scenes are one composition at
   * 16:10, day and night (Caw at work in his attic, then curled asleep
   * with the lamp out), the night an edit of the day so they cross in
   * register. The hero is a short 5:2 band of them, framed 62% down the
   * picture so Caw, the corkboard and the lamp fill it and Caw stands above
   * the fade. Served from static/caw at twice the desk panel's width.
   */
  import { cawSettingsWords as words } from "@cawco/core/words/caw-settings";
  import { untrack } from "svelte";
  import CawLeadSwitch, {
    type SwitchedLead,
  } from "#lib/cawco/project/CawLeadSwitch.svelte";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { stopWork } from "../stop-work.svelte";

  let {
    lead,
    projectId,
    projectName,
    sheet = false,
    disabled = false,
  }: {
    lead: SwitchedLead;
    projectId: string;
    projectName: string;
    /** In the touch sheet: the hero reaches past the sheet's 16px inset to its edges. */
    sheet?: boolean;
    /** No change can be asked now (the hub is away): the switch is sunk. */
    disabled?: boolean;
  } = $props();

  /**
   * Asleep only once the hub says so, and his off tray with it (stop-work
   * `awake`); awake while it is read.
   */
  const asleep = $derived(stopWork.awake(projectId, lead.on) === false);
  const SCENES = [
    { asleep: false, scene: "/caw/hero-awake.webp" },
    { asleep: true, scene: "/caw/hero-asleep.webp" },
  ] as const;

  /** Each scene's picture, by whether it is the asleep one. */
  const pictures: Partial<Record<"awake" | "asleep", HTMLImageElement>> = {};
  /** The scene drawn first; every later turn is `turn`'s. */
  const first = untrack(() => asleep);
  /** The scene shown last: the first one stands at once, every later turn sweeps. */
  let shown: boolean | null = null;
  let turning: Animation[] = [];

  /**
   * Turning day to night (or back), the two scenes blend over
   * --duration-dusk on --ease-in-out: the new picture, laid over the
   * old, fades in whole while the old one's light turns toward the new
   * (dimming into night, brightening into day). The scrim's fade stays over
   * both. Reduced motion, a plain cross-fade over --duration-base.
   */
  function turn(next: boolean): void {
    const incoming = pictures[next ? "asleep" : "awake"];
    const outgoing = pictures[next ? "awake" : "asleep"];
    if (!(incoming && outgoing)) {
      return;
    }
    for (const one of turning) {
      one.cancel();
    }
    turning = [];
    outgoing.style.zIndex = "0";
    incoming.style.zIndex = "1";
    incoming.style.opacity = "1";
    const settle = () => {
      outgoing.style.opacity = "0";
    };
    if (shown === null) {
      settle();
      return;
    }
    const timing = {
      duration: dur(motionOk.current ? "--duration-dusk" : "--duration-base"),
      easing: ease("--ease-in-out"),
    };
    // The new scene blends in over the whole picture at once; with motion,
    // the old one's light turns toward the new as it goes (dimming into
    // night, brightening into day), so the change reads as the light
    // shifting rather than one picture swapped for another.
    const fade = incoming.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    turning = [fade];
    if (motionOk.current) {
      const toward = next ? "brightness(0.7) saturate(0.8)" : "brightness(1.3)";
      turning.push(
        outgoing.animate([{ filter: "none" }, { filter: toward }], timing)
      );
    }
    fade.addEventListener("finish", settle, { once: true });
  }

  $effect(() => {
    const next = asleep;
    turn(next);
    shown = next;
  });
</script>

<section
  data-slot="caw-hero"
  class={[
    "relative isolate grid",
    sheet ? "-mx-space-4" : "overflow-clip rounded-inherit",
  ]}
>
  <!-- The scene, a short 5:2 band across the panel's width: the 16:10
       picture framed on Caw, the corkboard and the lamp, its window top and
       the desk's legs cropped away. -->
  <div
    aria-hidden="true"
    class={wellVariants({
      flush: true,
      class: "relative aspect-5/2 w-full rounded-none",
    })}
    data-slot="scene"
  >
    {#each SCENES as one (one.scene)}
      <img
        alt=""
        class={[
          "absolute inset-0 size-full object-cover object-(--focus)",
          one.asleep !== first && "opacity-0",
        ]}
        {@attach (node) => {
          pictures[one.asleep ? "asleep" : "awake"] = node;
        }}
        decoding="async"
        style:--focus="50% 62%"
        src={one.scene}
      />
    {/each}
    <!-- The scrim: the scene's lower part fades into the panel's surface,
         solid by its foot; the line stands below it, clear of the scene. -->
    <span
      class="bg-linear-to-b/srgb absolute inset-x-0 bottom-0 z-2 h-1/4 from-transparent to-(--surface-ground) to-70%"
    ></span>
  </div>

  <!-- His switch, in a capsule of the bar's glass at the hero's
       top-right corner, over either scene. -->
  <div class="absolute end-space-3 top-space-3 z-1">
    <BarGlass form="group">
      <!-- The switch and its words on one line in the capsule: they never
           wrap, so the words never fall under the switch; positioned, so
           they stand over the glass's join while the confirm hangs. -->
      <!-- Asleep, its tooltip says what that means (the confirm card says
           it while he is being turned off). -->
      <Tip disabled={!asleep} label={cawOffWords.waits}>
        {#snippet children(tip)}
          <span
            {...tip}
            class="relative flex h-control-sm items-center px-space-2"
          >
            <CawLeadSwitch
              {disabled}
              hang
              label={asleep ? words.switchOff : words.switchOn}
              {lead}
              part="switch"
              {projectId}
              {projectName}
            />
          </span>
        {/snippet}
      </Tip>
    </BarGlass>
  </div>
  <div class="flex flex-col gap-space-3 px-space-4">
    <!-- What the switch says after it: the stops parked there once its
         confirm is pressed, a refusal. -->
    <CawLeadSwitch
      label={asleep ? words.switchOff : words.switchOn}
      {lead}
      part="after"
      {projectId}
      {projectName}
    />
  </div>
</section>
