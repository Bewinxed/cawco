<script lang="ts" module>
  /**
   * A float's arrow by the float it stands on: a tooltip's small one, 12
   * wide and 7 deep, sized to its meta line; a popover's, 20 wide and 11
   * deep, the size a tour's step points with, so it reads at a glance
   * beside a float of rows.
   */
  const ARROWS = {
    tip: { wide: 12, deep: 7 },
    float: { wide: 20, deep: 11 },
  } as const;

  export type ArrowSize = keyof typeof ARROWS;

  /** How far a float's arrow stands out of its side (its depth less the pixel it stands inside the float): a float that draws one stands off its anchor by this too. */
  export const arrowDepth = (size: ArrowSize): number => ARROWS[size].deep - 1;
</script>

<script lang="ts">
  /**
   * A float's arrow (theme.css `layer-arrow`): the float's ground and, on
   * its two outer edges only, the float's ring, its base a pixel over the
   * float's edge, so float and arrow are one shape with one edge (Floating
   * UI's FloatingArrow), and under it the float's shadow cast by a turned
   * box of its own (`data-cast`). It stands on the side of the float its layer took
   * (`data-side`, anchored.svelte.ts), pointing at its anchor's centre
   * (`--kit-arrow-at`), so it is a direct child of the float's surface.
   * Drawn at its own size in px, so its ring is the float's ring's width.
   */
  let {
    size = "tip",
    slot,
  }: {
    /** By the float it stands on. */
    size?: ArrowSize;
    /** Its `data-slot`, by the float that draws it. */
    slot: string;
  } = $props();

  const uid = $props.id();
  const { wide, deep } = $derived(ARROWS[size]);
</script>

<span
  aria-hidden="true"
  class="layer-arrow"
  data-slot={slot}
  style:--arrow-reach="{deep - 1}px"
>
  <span data-cast><span></span></span>
  <svg
    aria-hidden="true"
    height={deep + 1}
    viewBox="0 0 {wide} {deep + 1}"
    width={wide}
  >
    <clipPath id="{uid}-cut">
      <rect data-cut height={deep + 1} width={wide + 4} x="-2" y="2" />
    </clipPath>
    <path d="M0 0H{wide}L{wide / 2} {deep}Z" />
    <path
      clip-path="url(#{uid}-cut)"
      d="M0 0L{wide / 2} {deep}L{wide} 0"
      data-edge
    />
  </svg>
</span>
