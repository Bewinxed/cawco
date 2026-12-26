<script lang="ts">
  import { IconChevronDown } from "#lib/icons.js";
</script>

<!-- The house's class rules' planted mistakes (scripts/lint/design/house-classes.mjs), one a line, each with the way the system writes it beside it. -->
<button class="touch-hit" type="button">x</button>
<button class="hitbox pointer-coarse:hitbox:touch-area" type="button">x</button>
<a class="focus-visible:outline-2 focus-visible:outline-accent" href="/">x</a>
<a class="focus-halo" href="/">x</a>
<div class="flex gap-2 px-3"></div>
<div class="flex gap-items px-items"></div>
<IconChevronDown class="transition-[scale] group-aria-expanded:-scale-y-100" />
<IconChevronDown class="transition-[rotate] group-aria-expanded:rotate-180" />
<p class="text-sm leading-sm">x</p>
<p class="type-meta">x</p>
<code class="type-title font-mono">x</code>
<div class="concentric-in r-outer-sm">
  <span class="concentric-sm rounded-full"></span>
</div>
<div class="rounded-sm p-inside">
  <span class="sc-concentric-sm rounded-pill"></span>
</div>
<span class="text-red">Failed</span>
<span class="text-danger">Failed</span>
<div class="fixed z-40"></div>
<div class="fixed z-(--layer-dock)"></div>
<div class="fixed z-(--z)" style:--z="calc(var(--layer-top) + 10)"></div>
<div class="border border-ui lift">x</div>
<div class="inset-ring inset-ring-ui lift">x</div>
<div class="border border-dashed border-tx-2 shadow-none">x</div>
<div class="rounded-sm bg-bg-2 p-items">x</div>
<div class="sticky top-0 ground-here">x</div>
{#each [true] as open (open)}
  <div class={["flex", open && "bg-bg"]}>x</div>
{/each}
<button class="hover:bg-ui" type="button">x</button>
<span class="lift-tint">x</span>
<span class="size-2 rounded-pill ring-2 ring-bg-2"></span>
<span class="size-2 rounded-pill ring-2 ring-ground-here"></span>
<div
  class="bg-linear-to-b from-transparent to-bg before:to-(--surface-ground)"
></div>
<div class="bg-linear-to-b from-ground-clear to-ground-here"></div>
<div class="rounded-sm bg-(--ground-up) bg-ground-here">x</div>
<div class="rounded-sm ground-above">x</div>
<div
  style:--wash="var(--color-bg-2)"
  style:--fade={"linear-gradient(var(--color-bg), transparent)"}
></div>
<div style:--fade={"linear-gradient(var(--ground), var(--ground-clear))"}></div>
<div class="kit-edge-fade-block overflow-y-auto px-inset pb-groups"></div>
<div
  class="kit-edge-fade-block overflow-y-auto px-inset fold-room-groups"
></div>
<div class="max-h-40 overflow-y-auto"></div>
<div class="max-h-40 overflow-y-auto fold-room-0"></div>
<pre class="max-h-40 overflow-auto">x</pre>
<div class="overflow-hidden rounded-sm"></div>
<div class="overflow-hidden rounded-sm fold-flat"></div>
<span class="min-w-0 overflow-clip clip-margin-2 truncate">x</span>
<div class="max-h-40 overflow-y-auto overscroll-contain fold-room-0"></div>
<div
  class="overflow-x-auto max-phone:overscroll-x-contain data-whole:overscroll-auto fold-flat"
></div>
<div class="overflow-y-auto overscroll-x-none fold-room-0"></div>
<div class="overflow-x-clip px-items"></div>
<div class="overflow-y-clip fold-room-0"></div>
<div class="overflow-x-auto overflow-y-clip fold-room-0"></div>
<span class="min-w-0 overflow-x-clip text-ellipsis">x</span>
<span class="min-w-0 overflow-x-clip whitespace-nowrap">x</span>
