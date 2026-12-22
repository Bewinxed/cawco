<script lang="ts">
  import type { HookEvent, HookMatcherKind } from "@cawco/core/hooks";
  import {
    hookEventInfo,
    hookMatcherKind,
    hookMatches,
  } from "@cawco/core/hooks";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import {
    chipsVariants,
    chipVariants,
  } from "#lib/components/ui/chip/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";

  /**
   * The part of the editor that tells the truth about a matcher.
   *
   * Claude Code reads a matcher through a three-way branch — empty/`*` matches
   * everything, a plain word or `a|b` list matches exactly, anything else is an
   * unanchored regular expression — and the branch is entirely about which
   * characters appear, never about intent. `Edit.*` really does match
   * `NotebookEdit`, and a reader who typed a dot meaning a literal dot has
   * written a regex without knowing it. This box names which of the three
   * readings the matcher got, then proves it against a sample the reader
   * types, with the same {@link hookMatches} the fleet fires on.
   */
  let {
    event,
    matcher = $bindable(""),
    sample = $bindable(""),
  }: { event: HookEvent; matcher?: string; sample?: string } = $props();

  const info = $derived(hookEventInfo(event));
  const kind = $derived(hookMatcherKind(matcher, event));

  const KIND_LABEL: Record<HookMatcherKind, string> = {
    all: "Matches everything",
    exact: "Exact match",
    regex: "Regular expression",
  };
  const KIND_TONE = {
    all: "muted-edge",
    exact: "muted-edge",
    regex: "warning-edge",
  } as const satisfies Record<HookMatcherKind, string>;
  const KIND_HOW: Record<HookMatcherKind, string> = {
    all: "An empty matcher or a bare * runs on every value this event carries.",
    exact:
      "Only letters, digits, dashes, underscores and separators appear, so this is read literally: it matches one of the values on either side of a | or ,.",
    regex:
      "A character outside the plain set turns the whole matcher into an unanchored regular expression. It can match part of a value, and a dot matches any character, not just a literal dot.",
  };

  const hit = $derived(
    sample.trim() ? hookMatches(matcher, sample, event) : null
  );
</script>

<!-- On the section's own surface: the editor's card holds no well of its
     own (DESIGN.md, The Frame Recesses Rule). -->
<div class="flex flex-col gap-items">
  <div class="flex flex-wrap items-center gap-items">
    <Badge class="shrink-0" tone={KIND_TONE[kind]} variant="outline"
      ><span>{KIND_LABEL[kind]}</span></Badge
    >
    <span class="type-meta text-tx-2">{KIND_HOW[kind]}</span>
  </div>

  {#if info?.suggests && info.suggests.length > 0}
    <Unfold
      ><div class="flex flex-col gap-items">
        <span class="type-label text-tx-2">Real values</span>
        <div class={chipsVariants()}>
          {#each info.suggests as suggestion (suggestion)}
            <button
              class={chipVariants({ class: "select-none" })}
              onclick={() => {
                matcher = suggestion;
              }}
              type="button"
            >
              <span>{suggestion}</span>
            </button>
          {/each}
        </div>
      </div></Unfold
    >
  {/if}

  <label class="flex flex-col gap-items type-label text-tx-2">
    Try it on {info?.filters ?? "the value this event carries"}
    <Input
      autocomplete="off"
      placeholder={info?.suggests?.[0] ?? "a sample value"}
      spellcheck="false"
      bind:value={sample}
    />
  </label>

  <!-- The verdict appears with the first sample and its two readings
       cross-fade over --duration-fast in one line box. -->
  {#if sample.trim()}
    <Unfold
      ><p
        aria-live="polite"
        class="relative flex flex-col type-label"
        role="status"
      >
        {#key hit}
          <span
            class={hit ? "text-success" : "text-tx-2"}
            in:crossIn
            out:crossOut
            >{hit
              ? "Matches, so this hook would fire."
              : "No match, so this hook would stay quiet for this value."}</span
          >
        {/key}
      </p></Unfold
    >
  {/if}
</div>
