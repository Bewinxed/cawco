<script lang="ts">
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  /**
   * What CawCo adds, drawn: the network's line with the computer the hub
   * runs on, the one device CawCo adds to it (new, in the brand's ink), and
   * the person's phone, each by its mark and name, under the network's
   * name. Nothing of the computer changes; the device is CawCo's own.
   *
   * It asks for cawco. Where a device of that name is already on the
   * network (the hub's computer sees its peers), one line says so before
   * anything joins: the name it gets comes from the network as it joins,
   * and the next state names it.
   */
  import { IconLaptop, IconPhone, IconPlus } from "#lib/icons.js";

  let {
    network,
    domain,
    taken,
    hub,
  }: {
    network: string;
    domain: string;
    taken: boolean;
    /** The computer the hub runs on, by name (words.ts `hubMachine`). */
    hub: string;
  } = $props();
</script>

<figure class="m-0 grid gap-space-2" data-slot="network-strip">
  <!-- biome-ignore-start lint/a11y/noRedundantRoles : WebKit drops a list's semantics once its markers are styled away (VoiceOver reads no list). -->
  <ul
    class="relative m-0 flex list-none flex-wrap items-center justify-between gap-space-2 p-0 before:absolute before:inset-x-space-4 before:top-1/2 before:h-px before:bg-ui-2"
    role="list"
  >
    <!-- biome-ignore-end lint/a11y/noRedundantRoles: the list above -->
    <li
      class={[
        "mark-line relative flex min-w-0 items-center gap-space-1 rounded-pill ground-here px-space-2 py-space-1 type-meta text-tx",
        edgeVariants({ rise: "flat" }),
      ]}
    >
      <IconLaptop aria-hidden="true" class="size-icon-16 text-tx-2" />
      <span class="min-w-0 wrap-anywhere">{hub}</span>
    </li>
    <li
      class={wellVariants({
        flush: true,
        class:
          "mark-line relative flex min-w-0 items-center gap-space-1 rounded-pill edge-ink-accent px-space-2 py-space-1 type-meta text-accent",
      })}
    >
      <IconPlus aria-hidden="true" class="size-icon-16" />
      <span class="whitespace-nowrap">cawco</span>
    </li>
    <li
      class={[
        "mark-line relative flex min-w-0 items-center gap-space-1 rounded-pill ground-here px-space-2 py-space-1 type-meta text-tx",
        edgeVariants({ rise: "flat" }),
      ]}
    >
      <IconPhone aria-hidden="true" class="size-icon-16 text-tx-2" />
      <span class="min-w-0 wrap-anywhere">your phone</span>
    </li>
  </ul>
  <figcaption
    class="grid gap-space-1 type-meta text-center text-pretty text-tx-2"
  >
    <Facts class="justify-self-center" facts={[network]} tone="inherit"
      ><span class="whitespace-nowrap">{domain}</span></Facts
    >
    {#if taken}
      <span class="text-tx" data-slot="taken"
        >A device named cawco is already on <span class="whitespace-nowrap"
          >{domain}</span
        >, so this one gets another name as it joins.</span
      >
    {/if}
  </figcaption>
</figure>
