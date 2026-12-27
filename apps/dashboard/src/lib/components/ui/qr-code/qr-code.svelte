<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * A QR code a phone's camera reads: its dots dark on a light quiet zone in
   * either scheme, since a reader looks for dark modules on light (ISO/IEC
   * 18004, the quiet zone round the symbol), so the code keeps the day's
   * scheme by night (`scheme-light`) and its ground and ink are the day's
   * page and ink. It stands a step off what holds it, its edge the edge
   * rule's (`edge-flow`), as a picture whose ground is its own does
   * (ui/elevated edge.ts: "a QR code on its white").
   *
   * The look is the owner's pairing code (design-previews/pairing): round
   * dots, rounded eyes and Caw's head in the middle. The dots arrive
   * scattered and lock into place; once `taken`, they pour into the head.
   *
   * `size`: `md` beside the steps that go with it (the address tray's), `lg`
   * alone in a card (the passkey's). In a column with no room for all of it,
   * `lg` gives way to what stands with it, down to 192px: about 3px a module
   * for a passkey's code, which ZBar still reads off a 1x screen.
   */
  export const qrCodeVariants = tv({
    base: "block scheme-light ground-above text-tx edge-flow",
    variants: {
      size: {
        md: "size-28 flex-none rounded-sm",
        lg: "aspect-square min-h-48 max-w-80 shrink basis-qr-card rounded-lg",
      },
    },
    defaultVariants: { size: "md" },
  });

  export type QrCodeLooks = VariantProps<typeof qrCodeVariants>;
</script>

<script lang="ts">
  /** The kit's QR code: one place that owns its quiet zone. */
  import cawIcon from "#lib/assets/brand/cawco-icon.png";
  import { cn } from "#lib/utils.js";
  import { qrPath } from "./qr-path";

  let {
    value,
    label,
    size,
    taken = false,
    class: className,
  }: QrCodeLooks & {
    /** What the code opens: a URI, encoded at error correction Q. */
    value: string;
    /** What a screen reader says it is. */
    label: string;
    /** A phone read it: the code is spent, and its dots go into the head. */
    taken?: boolean;
    /** Where it stands among its neighbours (placement only). */
    class?: string;
  } = $props();

  const id = $props.id();
  const code = $derived(qrPath(value));
  const headAt = $derived((code.size - code.head) / 2);
</script>

<div
  class={cn(qrCodeVariants({ size }), className)}
  aria-label={label}
  data-slot="qr-code"
  data-taken={taken || undefined}
  role="img"
>
  {#key value}
    <svg
      class="group/qr block size-full"
      aria-hidden="true"
      data-taken={taken || undefined}
      viewBox="0 0 {code.size} {code.size}"
    >
      {#each code.handfuls as handful, index (index)}
        <path
          style:--qr-dx="{handful.dx}px"
          style:--qr-dy="{handful.dy}px"
          style:--qr-turn={handful.turn}
          class="origin-center fill-current motion-safe:animate-qr-arrive group-data-taken/qr:opacity-0 motion-safe:group-data-taken/qr:animate-qr-pour"
          d={handful.path}
        />
      {/each}
      {#each code.eyes as eye, index (index)}
        <g
          style:--qr-turn={index / code.eyes.length}
          class="origin-center motion-safe:animate-qr-eye group-data-taken/qr:opacity-0 motion-safe:group-data-taken/qr:animate-qr-pour"
        >
          <rect
            class="fill-none stroke-current"
            height="6"
            rx="2"
            stroke-width="1"
            width="6"
            x={eye.x + 0.5}
            y={eye.y + 0.5}
          />
          <rect
            class="fill-current"
            height="3"
            rx="1.1"
            width="3"
            x={eye.x + 2}
            y={eye.y + 2}
          />
        </g>
      {/each}
      <clipPath id="{id}-head">
        <rect
          height={code.head}
          rx={code.head / 6}
          width={code.head}
          x={headAt}
          y={headAt}
        />
      </clipPath>
      <g
        class="origin-center group-data-taken/qr:scale-200 motion-safe:transition-[scale] motion-safe:duration-(--duration-slow) motion-safe:ease-elastic motion-safe:group-data-taken/qr:delay-(--duration-slow)"
      >
        <image
          clip-path="url(#{id}-head)"
          height={code.head}
          href={cawIcon}
          width={code.head}
          x={headAt}
          y={headAt}
        />
      </g>
    </svg>
  {/key}
</div>
