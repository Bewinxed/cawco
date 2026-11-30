<script lang="ts">
  /**
   * A project's Who decides bar: the fleet, then the project, its Decisions
   * trailing. Props in: the project's name and address.
   */
  import { decidesWords } from "@cawco/core/words/decides";

  let { name, href }: { name: string; href: string } = $props();
</script>

<nav
  aria-label={decidesWords.crumbs}
  class="flex flex-wrap items-baseline justify-between gap-x-space-4 gap-y-space-1 type-label"
>
  <ol
    class="m-0 flex min-w-0 list-none flex-wrap items-baseline gap-x-space-2 p-0"
  >
    <li class="min-w-0">
      <a
        class="text-tx-2 wrap-anywhere can-hover:hover:text-tx focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid rounded-xs"
        href="/config/decides">{decidesWords.fleet}</a
      >
    </li>
    <li aria-hidden="true" class="text-tx-2">/</li>
    <li class="min-w-0">
      <a
        class="text-tx wrap-anywhere can-hover:hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid rounded-xs"
        {href}>{name}</a
      >
    </li>
  </ol>
  <a
    class="flex-none text-accent underline-offset-2 can-hover:hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid rounded-xs"
    href="{href}?view=decisions">{decidesWords.decisions}</a
  >
</nav>
