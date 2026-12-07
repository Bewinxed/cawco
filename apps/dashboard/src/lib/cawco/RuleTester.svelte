<script lang="ts">
  import type { RuleDraft } from "@cawco/core/rules";
  import { ruleHits } from "@cawco/core/rules";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";

  /**
   * The part of the editor that tells the truth. A pattern is a guess until it
   * is run against something, and "does this fire?" is the only question the
   * person writing a rule actually has — so the answer is on the page rather
   * than discovered later on a live session.
   *
   * It calls the same {@link ruleHits} the hub's engine decides with. If this
   * box and the fleet ever disagree, one of them is wrong, and it would not be
   * this one.
   */
  let { draft, sample = $bindable("") }: { draft: RuleDraft; sample?: string } =
    $props();

  const hits = $derived(sample ? ruleHits(draft, sample) : []);

  /**
   * The sample cut into alternating plain and matched runs, so the preview can
   * mark hits without `{@html}` — the text is the model's, and interpolating it
   * into markup would be a script tag waiting to happen.
   */
  const segments = $derived.by(() => {
    const parts: { text: string; hit: boolean }[] = [];
    let at = 0;
    for (const hit of hits) {
      if (hit.start > at) {
        parts.push({ text: sample.slice(at, hit.start), hit: false });
      }
      parts.push({ text: sample.slice(hit.start, hit.end), hit: true });
      at = hit.end;
    }
    if (at < sample.length) {
      parts.push({ text: sample.slice(at), hit: false });
    }
    return parts;
  });

  const verdict = $derived.by(() => {
    if (!draft.pattern.trim()) {
      return "Write something to watch for and this will tell you if it fires.";
    }
    if (!sample.trim()) {
      return "Paste something a session might say, and see whether this rule catches it.";
    }
    if (hits.length === 0) {
      return "No match, so this rule would stay quiet.";
    }
    return hits.length === 1
      ? "Matched once. This rule fires."
      : `Matched ${hits.length} times. This rule fires.`;
  });

  const firing = $derived(hits.length > 0);

  /** Where the hits are: a new set of marks cross-fades over the old. */
  const marked = $derived(hits.map((hit) => `${hit.start}-${hit.end}`).join());

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

<!-- On the section's own surface: the editor's card holds no well of its
     own (DESIGN.md, The Frame Recesses Rule). -->
<div class="flex flex-col gap-space-2">
  <div class="flex flex-wrap items-baseline justify-between gap-space-2">
    <span class="type-label text-tx">Try it</span>
    <span
      aria-live="polite"
      class="type-meta transition-colors duration-(--duration-slow) ease-out {firing
        ? 'text-green'
        : 'text-tx-2'}"
      role="status"
    >
      {verdict}
    </span>
  </div>

  <Textarea
    aria-label="Sample text to test this rule against"
    placeholder="I've fixed the parser. One honest caveat: the error path is still untested."
    resize="block"
    rows={3}
    spellcheck="false"
    bind:value={sample}
  />

  {#if sample.trim() && draft.pattern.trim()}
    <!-- The text, and over it the marks alone (their text transparent), in
         one cell: when the hits move, the new marks cross-fade over the old
         over --duration-fast while the words stay put. The hits take the
         selection tint, as a search's matched words do. -->
    <div
      data-level={panelLevel}
      class={elevatedVariants({
        look: "inset",
        flush: true,
        class: "relative grid max-h-40 overflow-y-auto type-body",
      })}
      data-slot="grid"
    >
      <p
        data-slot="layer"
        class="col-start-1 row-start-1 p-space-3 wrap-break-word whitespace-pre-wrap"
      >
        {sample}
      </p>
      {#key marked}
        <p
          data-slot="layer"
          aria-hidden="true"
          class="col-start-1 row-start-1 p-space-3 wrap-break-word whitespace-pre-wrap text-transparent"
          in:crossIn
          out:crossOut
        >
          {#each segments as segment, index (index)}
            {#if segment.hit}
              <mark class="rounded-xs bg-accent/20 text-transparent"
                >{segment.text}</mark
              >
            {:else}
              {segment.text}
            {/if}
          {/each}
        </p>
      {/key}
    </div>
  {/if}
</div>
