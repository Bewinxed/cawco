<script lang="ts" module>
  /** The popover's width for `count` rows: two across where two fit, else one, never wider than the room beside the tile (bits-ui measures it). */
  export const handOverWidth = (count: number): string => {
    // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
    const across = Math.min(2, Math.max(1, count));
    return `min(calc(${across} * calc(var(--spacing) * 68) + ${across - 1} * var(--spacing-space-3) + 2 * var(--spacing-space-2) + 2px), calc(100vw - 2 * var(--kit-gutter)))`;
  };
</script>

<script lang="ts">
  /**
   * Who a kind can go to, in its tile's popover: the head, then every other
   * member as a row (face, name, job, and "Fleet's choice" where it is). Rows
   * stand two across wherever two fit in the popover's width, else one to a
   * line (a phone).
   */
  import type { Kind, Member } from "@cawco/core/decides";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import MemberFace from "./MemberFace.svelte";
  import { ROSTER_WORDS, type RosterWords } from "./roster-words";

  let {
    headId,
    kind,
    members,
    fleetChoice,
    onpick,
    said = ROSTER_WORDS,
    describe = false,
    lineOf,
  }: {
    /** The member the fleet names for this kind; null on the fleet's page, where every choice is the fleet's. */
    fleetChoice: string | null;
    /** The head's id, which names the popover. */
    headId: string;
    kind: Kind;
    /** Every member but the one holding it now. */
    members: Member[];
    onpick: (member: string) => void;
    /** Its words: Who decides' unless the surface drawing it says its own. */
    said?: RosterWords;
    /** The kind's example under the head, where its tile shows only its name (Roster `brief`). */
    describe?: boolean;
    /** What the kind means with each member holding it, in place of the member's job and the kind's example (Marking tasks done). */
    lineOf?: (member: Member) => string;
  } = $props();
</script>

<div
  class="flex flex-col gap-space-1"
  {@attach highlight({ rows: "li > button" })}
>
  <p class="px-space-2 pt-space-1 text-pretty text-tx-2 type-meta" id={headId}>
    {said.handTo(kind.name)}
  </p>
  {#if describe && !lineOf}
    <p
      class="px-space-2 text-pretty text-tx-2 type-meta first-letter:uppercase"
    >
      {kind.example}
    </p>
  {/if}
  <ul
    class="m-0 grid list-none grid-cols-(--rows) gap-x-space-3 gap-y-space-1 p-0"
    style:--rows={"repeat(auto-fill, minmax(min(100%, calc(var(--spacing) * 68)), 1fr))"}
  >
    {#each members as member (member.id)}
      <li class="min-w-0">
        <button
          class="press-tint flex min-h-control-lg w-full items-start gap-x-space-2 sc-concentric-xs p-space-2 text-start transition-control focus-inset"
          onclick={() => onpick(member.id)}
          type="button"
        >
          <MemberFace {member} size={28} />
          <span class="flex min-w-0 flex-auto flex-col">
            <span class="font-medium wrap-anywhere text-tx type-label">
              <Facts tone="inherit">
                <span>{member.name}</span>
                {#if member.id === fleetChoice}
                  <span class="font-normal text-tx-2">{said.fleetsChoice}</span>
                {/if}
              </Facts>
            </span>
            <span class="text-pretty wrap-anywhere text-tx-2 type-meta"
              >{lineOf ? lineOf(member) : member.job}</span
            >
          </span>
        </button>
      </li>
    {/each}
  </ul>
</div>
