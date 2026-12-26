<script lang="ts">
  /**
   * A thing an agent asks of the person, as one raised panel (Elevated
   * `panel`): what it wants straight up, with no word for its kind and no
   * mark for its asker, and the thing itself under it, decided right there
   * (the owner, 2026-12-07: "the agent should just put what it wants
   * straight up"). Its parts run from what the decision needs most to
   * least, every one on the card's own edge at its full width (his pin 14
   * on Home: a mark's column pushed the whole card aside):
   * - its head: the headline (what it wants, in its own words, the card's
   *   largest text, opening where it was asked through the kit's Link) with
   *   how long it has waited at the line's end, on the headline's first
   *   baseline; under them where it comes from (`place`, a place's reference
   *   chip), never a sentence whose words are links (his pin 15);
   * - its context: what is going on, why it asks now and what it went ahead
   *   with, in the agent's own words, one paragraph a step of ink under the
   *   headline;
   * - the thing itself and its acts (`children`, handed the headline's id
   *   to name its options by): a command, options, pictures, a change,
   *   the card's largest part.
   * Its least width is `--spacing-ask-card` (theme.css), which a grid of
   * them takes for its column.
   */
  import type { Snippet } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { Link } from "#lib/components/ui/link/index.js";

  let {
    headline,
    href,
    age,
    context,
    place,
    held = false,
    children,
  }: {
    /** What it wants, in its own words. */
    headline: string;
    /** Where the headline opens: the conversation it was asked in. */
    href: string;
    /** How long it has waited, said short ("3m"). */
    age: string;
    /** What is going on, why now, and what it went ahead with: the agent's sentences. */
    context: string;
    /** Where it comes from, as its reference chip. */
    place?: Snippet;
    /** Its machine is away: it stands dimmed. */
    held?: boolean;
    /** The thing itself and its acts, given the headline's id. */
    children: Snippet<[string]>;
  } = $props();

  const uid = $props.id();
  const headlineId = `${uid}-headline`;
</script>

<Elevated aria-labelledby={headlineId} as="article" look="panel">
  <div
    class={["flex min-w-0 flex-col gap-groups", held && "opacity-55"]}
    data-held={held || undefined}
  >
    <div class="flex min-w-0 flex-col gap-items">
      <div class="flex min-w-0 flex-col items-start gap-items">
        <div
          class="grid w-full min-w-0 grid-cols-fluid-auto items-baseline gap-x-items"
          data-slot="head"
        >
          <h3
            class="m-0 type-label text-tx text-pretty"
            dir="auto"
            id={headlineId}
          >
            <Link {href}>{headline}</Link>
          </h3>
          <span class="type-meta num text-tx-2" data-slot="age">{age}</span>
        </div>
        {#if place}{@render place()}{/if}
      </div>
      <p
        class="m-0 type-body text-tx-2 text-pretty wrap-break-word"
        data-slot="context"
        dir="auto"
      >
        {context}
      </p>
    </div>
    <div class="flex min-w-0 flex-col gap-items" data-slot="body">
      {@render children(headlineId)}
    </div>
  </div>
</Elevated>
