<!--
  Planted frames for house/lone-frame, each where the rule must report it
  (scripts/lint/fixtures/expected.txt), and what it must leave alone.
-->
<script lang="ts">
  import LoneFrame from "#lib/cawco/preview/LoneFrame.svelte";

  const made = () => document.createElement("iframe");
  const other = () => document.createElement("div");
</script>

<iframe sandbox="allow-scripts" src="http://localhost:3460/" title="By hand"
></iframe>
<LoneFrame class="block" onload={made} src="/" title="The house's" />
<button onclick={other} type="button">Make one</button>
