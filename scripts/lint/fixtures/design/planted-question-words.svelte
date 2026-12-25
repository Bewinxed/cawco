<!--
  A question's words put out as written, for house/question-words, each where
  the rule must report it (scripts/lint/fixtures/expected.txt), and the shapes
  it must leave alone: the two parts that read a link, a question handed on,
  a key, and a words module's own question.
-->
<script lang="ts">
  import AskedWords from "#lib/cawco/AskedWords.svelte";

  let {
    asked,
    first,
    plain,
    words,
  }: {
    asked: { question: string };
    first?: { header: string; question: string };
    plain: (text: string) => string;
    words: { question: string };
  } = $props();
</script>

<p>{asked.question}</p>
<p>{first?.question ?? first?.header}</p>
<p title={asked.question}>{plain(asked.question)}</p>
<section aria-label={words.question}>
  <AskedWords text={asked.question} />
</section>
{#each [asked] as one (one.question)}
  <p>{one ? one.question : ""}</p>
{/each}
