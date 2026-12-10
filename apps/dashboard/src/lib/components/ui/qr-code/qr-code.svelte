<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * A QR code a phone's camera reads: its modules dark on a light quiet
   * zone in either scheme, since a reader looks for dark modules on light
   * (ISO/IEC 18004, the quiet zone round the symbol), so the code keeps the
   * day's scheme by night (`scheme-light`) and its ground and ink are the
   * day's page and ink. It stands a step off what holds it, its edge the
   * edge rule's (`edge-flow`), as a picture whose ground is its own does
   * (ui/elevated edge.ts: "a QR code on its white").
   *
   * `size`: `md` beside the steps that go with it (the address tray's), `lg`
   * alone in a card (the passkey's).
   */
  export const qrCodeVariants = tv({
    base: "block flex-none rounded-sm scheme-light ground-above text-tx edge-flow",
    variants: {
      size: { md: "size-28", lg: "size-48" },
    },
    defaultVariants: { size: "md" },
  });

  export type QrCodeLooks = VariantProps<typeof qrCodeVariants>;
</script>

<script lang="ts">
  /** The kit's QR code: one place that owns its quiet zone. */
  import { cn } from "#lib/utils.js";
  import { qrPath } from "./qr-path";

  let {
    value,
    label,
    size,
    class: className,
  }: QrCodeLooks & {
    /** What the code opens: a URI, encoded at error correction M. */
    value: string;
    /** What a screen reader says it is. */
    label: string;
    /** Where it stands among its neighbours (placement only). */
    class?: string;
  } = $props();

  const code = $derived(qrPath(value));
</script>

<svg
  class={cn(qrCodeVariants({ size }), className)}
  aria-label={label}
  data-slot="qr-code"
  role="img"
  viewBox="0 0 {code.size} {code.size}"
>
  <path d={code.path} fill="currentColor" shape-rendering="crispEdges" />
</svg>
