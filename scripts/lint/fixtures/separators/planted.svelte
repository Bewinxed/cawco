<script lang="ts">
  /**
   * Planted seams in a component, each where house/no-separator-glyph must
   * report it (expected.txt), beside the look-alikes it must leave: a comment
   * holding a · is no text.
   */
  let {
    machine,
    count,
    parts,
  }: { machine: string; count: number; parts: string[] } = $props();
  const meta = `${machine} · ${count} sessions`;
  const pieces = parts.join(" / ");
  const known = machine === "—" ? "" : machine;
  const path = parts.join("/");
  const dotted = parts.includes("·");
  const unknown = "—";
</script>

<p>{machine} · {count} sessions</p>
<p title="Linux – 3 sessions">{meta}</p>
<p>{count > 1 ? "many — more" : "one"}</p>
<p>{machine} / {count}</p>
<p>{pieces}{known}{path}{dotted}{unknown}</p>
<p>Mon–Fri, and/or</p>
<code>a | b</code>
<p class="w-1/2">{count}</p>
<span>••••</span>
