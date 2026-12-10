<!-- Planted: shadows laid off the surface ladder in markup and script;
     then what house/shadow-from-ladder lets stand. -->
<script lang="ts">
  let node: HTMLElement | undefined = $state();
  const look = { boxShadow: "0 4px 12px var(--color-shadow-ink)" };
  const cast = `<feDropShadow dx="0" dy="2" stdDeviation="2"/>`;
  const old = "var(--edge-contact)";
  $effect(() => {
    if (node) {
      node.style.boxShadow = "0 2px 4px var(--color-shadow-ink)";
      node.style.setProperty(
        "box-shadow",
        "0 8px 24px var(--color-shadow-ink)"
      );
      node.style.boxShadow = "var(--edge), var(--lift-shadow)";
    }
  });
</script>

<div bind:this={node} class="shadow-[0_2px_4px_var(--color-shadow-ink)]"></div>
<div style:box-shadow="0 2px 8px var(--color-shadow-ink)"></div>
<div style="box-shadow: 0 1px 3px var(--color-shadow-ink)"></div>
<div style:--card-drop="drop-shadow(0 1px 1px var(--color-shadow-drop))"></div>
<p>{look.boxShadow}{cast}{old}</p>

<div class="edge-flow shadow-none drop-lift ring-1"></div>
<div style:--seam-line="-1px 0 0 var(--color-ui)"></div>
<div
  style:--swatch-on="0 0 0 2px var(--color-bg), 0 0 0 var(--spacing-space-1)
  var(--c)"
></div>
