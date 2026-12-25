<script lang="ts">
  /**
   * A spot an update changed, named in written words
   * (`[label](cawco:change/<artifact>/<thing>.<how>/<anchor>)`, core
   * references.ts): the hub writes one for each thing an agent's update
   * changed, and the turn that made the update carries it as a chip under
   * its row (ToolGroup). Drawn as the inline chip (ui/chip `inline`): its
   * mark the kind of thing it is (the artifact, a component, a heading, a
   * sentence, a paragraph, a picture, a card, a shape), its label the
   * thing's words, its status what happened to it (added, updated, deleted),
   * each said by its tip and to a screen reader (change-face.ts). Pressed,
   * the artifact comes to the front of the panel at that spot: scrolled to
   * it, its ring pinging, with its comment's thread open
   * (reference-open.svelte.ts, PreviewPane's open at a change); for a thing
   * taken out, at the artifact.
   */
  import { changeReference } from "@cawco/core/references";
  import { commentWords } from "@cawco/core/words/comments";
  import { changeFace } from "./change-face";
  import ReferenceChip from "./ReferenceChip.svelte";
  import { markLook } from "./reference-looks";

  let { id, label = "" }: { id: string; label?: string } = $props();

  const named = $derived(changeReference(id));
  const face = $derived(changeFace(id));
  const words = $derived(label || commentWords.changed);
  const said = $derived(commentWords.changeChip(words, named?.changed ?? null));
</script>

<ReferenceChip
  aria-label={said}
  artifact={named?.artifact}
  at={{ change: named?.anchor ?? "" }}
  data-change-chip={id}
  glyph={markLook(face.mark).glyph}
  refKey="ref:{id}:change"
  standing={face.standing}
  title={said}
  {words}
/>
