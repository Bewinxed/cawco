<script lang="ts">
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  /**
   * The phone step's object on a desk: a QR of the address the phone opens
   * once (the given name, slash and all), and beside it the three things in
   * order, numbered as they are done. The QR is drawn from its modules in
   * the ink of the page, on the raised surface, with its quiet zone.
   */
  import { qrPath } from "../qr-path";
  import Words from "./Words.svelte";

  let {
    address,
    typed,
    domain,
    name,
    network,
  }: {
    /** What the QR opens. */
    address: string;
    /** What to type the first time, if not scanning. */
    typed: string;
    domain: string;
    name: string;
    network: string;
  } = $props();

  const code = $derived(qrPath(address));

  const steps = $derived([
    `${network} on, signed in to ${domain}`,
    `Scan this, or type ${typed}`,
    `Then ${name}, on its own`,
  ]);
</script>

<!-- The QR and its steps side by side, the steps' column taking what is
     left and wrapping inside it, never pushing past the tray's edge. -->
<div
  class="grid min-w-0 grid-cols-(--qr-cols) items-center gap-x-space-4"
  data-slot="phone-qr"
  style:--qr-cols="var(--address-qr, calc(var(--spacing) * 28)) minmax(0, 1fr)"
>
  <svg
    class={[
      "block size-28 flex-none rounded-sm bg-bg text-tx",
      edgeVariants({ rise: "flow" }),
    ]}
    aria-label="QR code for {address}"
    role="img"
    viewBox="0 0 {code.size} {code.size}"
  >
    <path d={code.path} fill="currentColor" shape-rendering="crispEdges" />
  </svg>
  <!-- biome-ignore-start lint/a11y/noRedundantRoles : WebKit drops a list's semantics once its markers are styled away (VoiceOver reads no list). -->
  <ol class="m-0 grid min-w-0 list-none gap-space-2 p-0" role="list">
    <!-- biome-ignore-end lint/a11y/noRedundantRoles: the list above -->
    {#each steps as step, index (index)}
      <li class="mark-line flex min-w-0 items-start gap-space-2 type-body">
        <span class="mark-cell">
          <span
            class={[
              "grid size-icon-16 place-items-center rounded-pill type-meta leading-none num text-tx-2",
              edgeVariants({ rise: "flat" }),
            ]}
            aria-hidden="true">{index + 1}</span
          >
        </span>
        <span class="mark-text min-w-0 text-tx"><Words text={step} /></span>
      </li>
    {/each}
  </ol>
</div>
