<!--
  A Diagram in an agent's block (the block library's, in a reply and in the
  panel once kept): one its program gives no size fits the reply's words,
  `medium`, and one drawn left to right that is wider than its room is
  drawn top to bottom (Diagram.svelte), where a decision page's stands at
  its natural size, drawn as written. Shown by a Pick's Option, the
  option's open act opens it among the Pick's pictures, as it is drawn
  (BlockOption, BlockPick `view`).
-->
<script lang="ts">
  import Diagram from "../../decisions/host/Diagram.svelte";
  import { optionHere, pickHere } from "./block-pick";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let {
    props,
    renderNode,
    statementId,
  }: OpenUIRenderProps<{ mermaid: unknown }> = $props();

  const option = optionHere();
  const pick = pickHere();
  $effect(() => {
    if (!(option && pick)) {
      return;
    }
    const { value } = option;
    return option.opens(() => pick.view(value));
  });
</script>

<Diagram block {props} {renderNode} {statementId} />
