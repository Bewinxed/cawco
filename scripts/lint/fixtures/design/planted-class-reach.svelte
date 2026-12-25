<script lang="ts">
  import PlantedTone from "./PlantedTone.svelte";
  // The class reader's reach (scripts/lint/design/classes.mjs): every place a
  // file writes a class, each planted with `gap-2` (house/rhythm-steps), and
  // what it must not read beside it.
  import { READ_ELSEWHERE } from "./planted-class-reach";

  let { kind }: { kind: "a" | "b" } = $props();
  const TONES = { a: "flex gap-2", b: "grid" };
  function toneOf(open: boolean) {
    return open ? "gap-2" : "gap-items";
  }
  const reached = $derived.by(() => "gap-2");
  const box = document.createElement("div");
  box.className = "gap-2";
  box.classList.add("gap-2");
  box.setAttribute("class", "gap-2");
  const mounted = { class: "gap-2", label: "Open" };
  const html = `<span class="gap-2">${kind}</span>`;
  const look = { root: "flex gap-2", list: "grid gap-items" };
  const inks = { done: "gap-2", failed: "text-danger" };
  const pin = { id: "p-3", kind: "comment" };
  const swapped = html.replace('class="gap-2"', "");
  const glued = `gap-${kind}`;
</script>

{#snippet row(cls: string)}
  <span class={cls}>x</span>
{/snippet}

<div class={TONES[kind]}>x</div>
<div class={toneOf(true)}>x</div>
<div class={reached}>x</div>
<div class={READ_ELSEWHERE[kind === "a" ? "one" : "other"]}>x</div>
{@render row("gap-2")}
<PlantedTone tone="gap-2" />
<span data-at={[mounted, look, inks, pin, swapped, glued]}>x</span>
