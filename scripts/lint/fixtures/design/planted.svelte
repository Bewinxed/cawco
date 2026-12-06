<script lang="ts" module>
  import { fade } from "svelte/transition";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
</script>

<!--
  Planted mistakes, one or more per design rule, each where the rule must
  report it (scripts/lint/fixtures/expected.txt), and beside each the
  shape the rule must leave alone. Golar lints this file with the dashboard's
  (golar.config.ts); scripts/lint/golar-lint.ts holds the report to the list.
-->
<script lang="ts">
  import { Button } from "#lib/components/ui/button";

  let { width = 0 } = $props();
  let picked = $state("");
  const steady = "mt-space-2";

  const wait = (n: HTMLElement): number =>
    Number.parseFloat(getComputedStyle(n).getPropertyValue("--duration-hold"));
</script>

<div class="rounded-huge nodrag nopan rounded-sm"></div>
<div class="p-[13px] transition-[opacity]"></div>
<div class:rounded-huge-too={picked !== ""}></div>
<Button class="p-space-4 {steady}">Restyled</Button>
<Button class={picked}>Unreadable</Button>
<div style="color: var(--ink); --tint: var(--caution)"></div>
<div style:--tint="#ff0000"></div>
<div bind:clientWidth={width}></div>
<div class="hover:opacity-50 focus-visible:opacity-75"></div>
<div class="group-not-data-ready:opacity-50"></div>
<div class="group">
  <span class="group-not-data-ready:opacity-50"></span>
</div>
<span>{wait}</span>
<svg aria-hidden="true" viewBox="0 0 1 1"
  ><path fill="#ec4899" stroke="currentColor" d="M0 0" /></svg
>
<div
  class="[--gap:var(--space-2)] [--gap-x:12px] [--tab:light-dark(var(--bg-2),var(--ui))] text-[oklch(50%_0.1_30)] h-[calc(var(--icon-md)+2px)] max-h-[55dvh]"
></div>
<div style:--hang="calc(-1 * var(--icon-sm))" style:--far="-12px"></div>
<div style:--delay="60ms" style:--curve="var(--dur-fade) ease-in"></div>
<div class="duration-(--dur-control) ease-out" title="in 30s"></div>
<p in:fade>Svelte's defaults</p>
<p out:fade={{ duration: dur("--duration-exit") }}>Svelte's curve</p>
<p in:fade={{ duration: dur("--duration-fade"), easing: easeOut }}>House</p>
<div class="pt-[calc(--spacing(2)+1px)]"></div>
<span class="font-mono type-meta">id-12</span>
<span class="data-mono:font-(family-name:--font-mono)">src/app.ts</span>
<input class="font-mono type-body" aria-label="Path" />
<code class="type-code leading-sm">tsk-12</code>
