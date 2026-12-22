<script lang="ts" module>
  /**
   * The roster's own grid, as many cards a line as fit and four at most
   * (its columns, `--roster-cols`: ROSTER_COLS, set on it or an ancestor).
   * Its skeleton lays its member card's copies out in it (WhoDecides).
   */
  export const ROSTER_GRID = "grid gap-items grid-cols-(--roster-cols)";
  export const ROSTER_COLS =
    "repeat(auto-fill, minmax(max(min(100%, var(--spacing) * 70), calc((100% - 3 * var(--spacing-items)) / 4)), 1fr))";
</script>

<script lang="ts">
  /**
   * Who decides' members as cards on one grid, each holding the kinds it
   * decides. A press on a kind's tile opens who it can go to in a popover
   * hung from that tile (KindTile): nothing on the page moves. A press on a
   * member hands it over, as dragging the tile onto that member's card does
   * (kind-dnd.svelte.ts): pressed, the tile flies to its new card once the
   * hub has written it; dragged, the ghost carries it there and the tile
   * stands in its place. The focus follows it. Props in, events out: what a
   * hand-over writes is its owner's.
   */
  import { DONE_KIND, type Kind, type Member } from "@cawco/core/decides";
  import { decidesWords } from "@cawco/core/words/decides";
  import { doneLineOf } from "@cawco/core/words/decides-lines";
  import { tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconPen } from "#lib/icons.js";
  import {
    departShared,
    land as landFrom,
    waiting,
  } from "#lib/platform/motion/share.svelte.js";
  import AddCard from "./AddCard.svelte";
  import type { Facts, Fault, WhoDecides } from "./decides.svelte";
  import HandOver, { handOverWidth } from "./HandOver.svelte";
  import KindTile from "./KindTile.svelte";
  import { dragKind, kindDrag, memberDropTarget } from "./kind-dnd.svelte";
  import MemberCard from "./MemberCard.svelte";
  import { ROSTER_WORDS, type RosterWords } from "./roster-words";
  import SetupPopover from "./SetupPopover.svelte";
  import { NEW } from "./setup.svelte";

  let {
    members,
    kinds,
    routes,
    fleetRoutes,
    own,
    facts,
    project,
    asking,
    fault,
    handing = $bindable(null),
    onhand,
    onputback,
    who = null,
    said = ROSTER_WORDS,
    cols,
    brief = false,
    review = decidesWords.reviewStage,
  }: {
    /** Who decides' state, whose settings and Add a member open from the cards; null draws neither. */
    who?: WhoDecides | null;
    /** A write the hub has not answered: the kinds it moves, and what it does in words. */
    asking: { kinds: string[]; said: string } | null;
    /** Each member's facts line. */
    facts: (member: Member) => Facts | null;
    /** A write the hub refused. */
    fault: Fault | null;
    /** The fleet's member for each kind, by kind id. */
    fleetRoutes: Record<string, string>;
    /** The kind whose hand-over is open. */
    handing?: string | null;
    kinds: Kind[];
    members: Member[];
    /** Hands `kind` to `member`; answers whether it went. */
    onhand: (kind: string, member: string) => Promise<boolean>;
    /** Puts `kind` back on the fleet's choice; answers whether it went. */
    onputback: (kind: string) => Promise<boolean>;
    /** The kinds this project set itself. */
    own: string[];
    /** The project's name; null on the fleet's page. */
    project: string | null;
    /** This table's member for each kind, by kind id. */
    routes: Record<string, string>;
    /** Its parts' words: Who decides' unless the surface drawing it says its own. */
    said?: RosterWords;
    /** Its grid's columns as classes, where the surface lays its cards out its own way; none: as many a line as fit, four at most. */
    cols?: string;
    /**
     * Each member and kind by its name alone, its line (a member's job, a
     * kind's example) in the house tooltip, and no put-back of a kind's
     * own, the surface's head putting them all back (the project's
     * settings view).
     */
    brief?: boolean;
    /** The project's review stage, as its board names it: where finished tasks wait when You marks them done. */
    review?: string;
  } = $props();

  /**
   * What Marking tasks done means in a card: its line is the holder's, so a
   * tile's tooltip and each decider in its hand-over say what happens to
   * finished tasks there (core decides-lines.ts `doneLineOf`).
   */
  const doneLine = (member: Member): string => doneLineOf(member, review);
  /** `kind` as `holder`'s card shows it: Marking tasks done with the holder's line. */
  const heldAs = (kind: Kind, holder: Member): Kind =>
    kind.id === DONE_KIND ? { ...kind, example: doneLine(holder) } : kind;

  /**
   * Each card, which its settings hang from and a dragged tile drops on. Add
   * a member's holds null until it mounts: its card is the kit Button, whose
   * `ref` a binding may hand null, never undefined.
   */
  const cards = $state<Record<string, HTMLElement | null>>({ [NEW]: null });

  /** Hands `kind` to `to`, from its tile's list or a drop on `to`'s card; answers whether it went. */
  function hand(kind: string, to: string): Promise<boolean> {
    handing = null;
    const went = onhand(kind, to);
    land(kind, went);
    return went;
  }

  // Every member's card takes a dragged tile, which hands its kind over.
  $effect(() => {
    const stops = members.flatMap((member) => {
      const node = cards[member.id];
      return node
        ? [
            memberDropTarget(
              () => member.id,
              (kind) => hand(kind, member.id)
            )(node),
          ]
        : [];
    });
    return () => {
      for (const stop of stops) {
        stop?.();
      }
    };
  });
  /** Members with settings: all but You and The agent. */
  const editable = (member: Member) =>
    member.type !== "you" && member.type !== "asker";
  const parkedNew = $derived(who?.parked[NEW]);

  /**
   * A kind's tile moves between cards as the board's cards move between
   * columns: each card's tiles are a `reflow()` list (MemberCard), so the
   * place it leaves closes and the place it comes to opens, and the tile
   * flies from where it stood to its new place as a shared element
   * (motion/share). Whatever moved it (a press, a reset, a refusal putting
   * it back, the hub's own change), its old tile departs before the page
   * draws the change; one a drag's ghost carried there has no flight.
   */
  const shareOf = (kind: string) => `kind:${kind}`;
  /** Each kind's tile as drawn now, by kind id. */
  const tileNodes: Record<string, HTMLElement> = {};
  let drawnRoutes: Record<string, string> = { ...routes };
  $effect.pre(() => {
    const next = routes;
    for (const kind of kinds) {
      const node = tileNodes[kind.id];
      if (
        next[kind.id] !== drawnRoutes[kind.id] &&
        node &&
        !kindDrag.carried(kind.id)
      ) {
        departShared(shareOf(kind.id), node);
      }
    }
    drawnRoutes = { ...next };
  });
  /** `member`'s tiles, with the slot a tile in the hand would stand in, in the kinds' order. */
  const shownOn = (member: string) => {
    const slot = kindDrag.slotIn(member);
    return kinds.filter(
      (kind) => routes[kind.id] === member || kind.id === slot?.kind
    );
  };

  /**
   * After a write moved `kind`, its tile in its new place takes the focus
   * where the focus was on its tile in the old place or fell to nothing:
   * the old one's picture closes inert where it stood (reflow), and is skipped.
   */
  const land = async (kind: string, went: Promise<boolean>) => {
    if (!(await went)) {
      return;
    }
    await tick();
    const at = document.activeElement;
    const wrap = (node: Element | null) =>
      node?.closest<HTMLElement>("[data-kind]") ?? null;
    if (
      at === null ||
      at === document.body ||
      wrap(at)?.dataset.kind === kind
    ) {
      const fresh = [
        ...document.querySelectorAll<HTMLElement>(
          `[data-kind="${CSS.escape(kind)}"]`
        ),
      ].find((one) => one !== wrap(at) && !one.closest("[inert]"));
      fresh
        ?.querySelector<HTMLElement>("[data-kind-press]")
        ?.focus({ preventScroll: true });
    }
  };
</script>

<div
  class={cols ? ["grid gap-items", cols] : ROSTER_GRID}
  style:--roster-cols={cols ? undefined : ROSTER_COLS}
>
  {#each members as member (member.id)}
    {const shown = $derived(shownOn(member.id))}
    {const others = $derived(members.filter((one) => one.id !== member.id))}
    {#snippet tiles()}
      {#each shown as kind (kind.id)}
        {#if routes[kind.id] !== member.id}
          <!-- Where the tile in the hand will stand: its height, in its place. -->
          <!-- A row of the card's list: it opens as the ghost comes over the
               card and closes as it leaves; the tile the ghost lands takes
               its place without a close. -->
          <div
            class="h-(--slot-h) rounded-sm border border-dashed border-accent bg-ui"
            data-flip={kindDrag.carried(kind.id) ? undefined : ""}
            data-slot-for={kind.id}
            style:--slot-h="{kindDrag.slotIn(member.id)?.height ?? 0}px"
          ></div>
        {:else}
          <div
            class={[
              "min-w-0 rounded-sm data-lifted:outline-1 data-lifted:-outline-offset-1 data-lifted:outline-ui-2 data-lifted:outline-dashed data-lifted:[&>*]:invisible",
              kindDrag.carried(kind.id) &&
                !kindDrag.lifted(kind.id, member.id) &&
                "invisible",
            ]}
            data-flip
            data-flip-enter={waiting(shareOf(kind.id)) ||
            kindDrag.carried(kind.id)
              ? "own"
              : undefined}
            data-kind={kind.id}
            data-lifted={kindDrag.lifted(kind.id, member.id) || undefined}
            data-share={shareOf(kind.id)}
            {@attach landFrom(() => shareOf(kind.id))}
            {@attach (node) => {
              tileNodes[kind.id] = node;
              return () => {
                if (tileNodes[kind.id] === node) {
                  delete tileNodes[kind.id];
                }
              };
            }}
            {@attach dragKind(() => ({
              kind: kind.id,
              from: member.id,
              held: !asking?.kinds.includes(kind.id),
            }))}
          >
            {#snippet list(headId: string)}
              <HandOver
                describe={brief}
                {said}
                fleetChoice={project === null ? null : fleetRoutes[kind.id]}
                {headId}
                {kind}
                lineOf={kind.id === DONE_KIND ? doneLine : undefined}
                members={others}
                onpick={(to) => {
                  document
                    .querySelector<HTMLElement>(
                      `[data-kind-press="${CSS.escape(kind.id)}"]`
                    )
                    ?.focus({ preventScroll: true });
                  hand(kind.id, to);
                }}
              />
            {/snippet}
            <KindTile
              {brief}
              asking={asking?.kinds.includes(kind.id) ? asking.said : null}
              fault={fault?.kinds.includes(kind.id) ? fault : null}
              fleetWho={members.find((one) => one.id === fleetRoutes[kind.id])}
              handing={handing === kind.id}
              holder={member}
              kind={heldAs(kind, member)}
              {list}
              onhanding={(open) => {
                if (open && asking !== null) {
                  return;
                }
                if (open) {
                  handing = kind.id;
                } else if (handing === kind.id) {
                  handing = null;
                }
              }}
              onputback={() => land(kind.id, onputback(kind.id))}
              own={own.includes(kind.id)}
              {project}
              {said}
              width={handOverWidth(others.length)}
            />
          </div>
        {/if}
      {/each}
    {/snippet}
    {#snippet pencil()}
      {#if who}
        <SetupPopover
          anchor={cards[member.id] ?? null}
          at={member.id}
          {project}
          {who}
        >
          {#snippet trigger(props)}
            <Button
              {...props}
              aria-label={decidesWords.edit(member.name)}
              class="-my-inside"
              icon={IconPen}
              size="icon-sm"
              variant="ghost"
            />
          {/snippet}
        </SetupPopover>
      {/if}
    {/snippet}
    <MemberCard
      {brief}
      bind:card={cards[member.id]}
      editing={who?.setup?.from === member.id}
      facts={facts(member)}
      {member}
      over={kindDrag.over === member.id && kindDrag.slotIn(member.id) !== null}
      parked={who?.parked[member.id] !== undefined}
      pencil={who && editable(member) ? pencil : undefined}
      {project}
      {said}
      tiles={shown.length > 0 ? tiles : undefined}
    />
  {/each}
  {#if who}
    <SetupPopover anchor={cards[NEW] ?? null} at={NEW} {project} {who}>
      {#snippet trigger(props)}
        <AddCard
          bind:card={cards[NEW]}
          open={who.setup?.from === NEW}
          {props}
          resume={parkedNew ? parkedNew.draft.name.trim() : null}
        />
      {/snippet}
    </SetupPopover>
  {/if}
</div>
