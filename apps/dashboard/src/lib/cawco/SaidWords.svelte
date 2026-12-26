<script lang="ts">
  /**
   * The person's words in a line of a row that is itself one press: each
   * thing and each skill they name as its chip, with nothing in it to press.
   * Searched (`marked`, the query's words), the words alone, each as it
   * reads, with what the query found marked.
   */
  import { isOneOf } from "@cawco/core/one-of";
  import {
    parseReference,
    REFERENCE_KINDS,
    type ReferenceKind,
  } from "@cawco/core/references";
  import { skillWords } from "@cawco/core/skill-words";
  import { mentionsIn, readAs } from "./find/mention.svelte";
  import { segments } from "./preview/pin-marks";
  import ReferenceName from "./ReferenceName.svelte";
  import SkillName from "./SkillName.svelte";
  import { type Skill, skillsHere } from "./skill-chips";

  let {
    text,
    marked = [],
  }: {
    text: string;
    marked?: readonly string[];
  } = $props();

  const skills = skillsHere();

  type Part =
    | { is: "words"; text: string }
    | { is: "skill"; skill: Skill }
    | { is: "thing"; id: string; kind: ReferenceKind; label: string };

  /** Words between two mentions, each skill named whole in them its own part. */
  function* skillParts(words: string): Generator<Part> {
    const known = skills();
    const pattern = skillWords(known.keys());
    let from = 0;
    for (const match of pattern ? words.matchAll(pattern) : []) {
      const skill = known.get(match[1] ?? "");
      if (skill) {
        yield { is: "words", text: words.slice(from, match.index) };
        yield { is: "skill", skill };
        from = match.index + match[0].length;
      }
    }
    yield { is: "words", text: words.slice(from) };
  }

  function* partsOf(said: string): Generator<Part> {
    let from = 0;
    for (const one of mentionsIn(said)) {
      const reference = one.href ? parseReference(one.href) : null;
      if (reference && isOneOf(REFERENCE_KINDS, reference.kind)) {
        const { id, kind } = reference;
        yield* skillParts(said.slice(from, one.at));
        yield { is: "thing", id, kind, label: one.label };
        from = one.at + one.whole.length;
      }
    }
    yield* skillParts(said.slice(from));
  }

  const parts = $derived(marked.length > 0 ? [] : [...partsOf(text)]);
</script>

{#if marked.length > 0}{#each segments(readAs(text), marked) as part, at (at)}{#if part.hit}<mark
        class="rounded-xs bg-highlight text-inherit">{part.text}</mark
      >{:else}{part.text}{/if}{/each}{:else}{#each parts as part, at (at)}{#if part.is === "words"}{part.text}{:else if part.is === "skill"}<SkillName
        skill={part.skill}
      />{:else}<ReferenceName
        id={part.id}
        kind={part.kind}
        label={part.label}
      />{/if}{/each}{/if}
