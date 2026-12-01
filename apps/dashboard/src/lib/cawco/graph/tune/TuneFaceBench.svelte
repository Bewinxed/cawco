<script lang="ts">
  /**
   * Tune's Controls face as it stands beside the drawing (TuneFace, its
   * states in TuneFace.stories.ts): the real face on a real TuneSession,
   * fed what the page answers a click (tune-fixtures.ts), in the glass card
   * the design graph raises it in, at the graph's room for it. A keep
   * answers as the stage does; nothing reaches a page or the hub.
   */
  import { TUNE_SELECTED, type TuneScope } from "@cawco/core/stage-tune";
  import { untrack } from "svelte";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import TuneFace from "./TuneFace.svelte";
  import {
    KEPT_CORNER,
    optionTile,
    retryChange,
    type TileBlocked,
  } from "./tune-fixtures";
  import {
    type FieldKey,
    TuneSession,
    type TuneStatus,
  } from "./tune-session.svelte";

  let {
    chosen = "tile",
    blocked = "none",
    moved = {},
    movedBefore = {},
    scope = "line",
    status = null,
    refusal = null,
    reading = null,
  }: {
    /** The element chosen as the page opens; none for a face that waits for a click. */
    chosen?: "tile" | "retry" | null;
    /** Which of the tile's values the trace can't write. */
    blocked?: TileBlocked;
    /** His steps on the chosen element, by field, by token. */
    moved?: Partial<Record<FieldKey, string>>;
    /** His steps on the other element, chosen before: the foot counts them. */
    movedBefore?: Partial<Record<FieldKey, string>>;
    /** What a change moves on the chosen element. */
    scope?: TuneScope;
    /** What the last keep or ask said. */
    status?: TuneStatus | null;
    /** The page couldn't choose what was clicked: its words. */
    refusal?: string | null;
    /** A click chose this element, which the page reads now. */
    reading?: string | null;
  } = $props();

  const session = new TuneSession({
    post: () => undefined,
    keep: () => Promise.resolve(KEPT_CORNER),
    tell: () => Promise.resolve(),
  });
  untrack(() => {
    session.setOn(true);
    const pick = (selection: ReturnType<typeof optionTile>) =>
      session.heard({ type: TUNE_SELECTED, ask: 0, selection });
    const other = chosen === "retry" ? optionTile(blocked) : retryChange();
    if (Object.keys(movedBefore).length > 0) {
      pick(other);
      for (const [key, token] of Object.entries(movedBefore)) {
        if (token) {
          session.set(key as FieldKey, token);
        }
      }
    }
    if (chosen) {
      pick(chosen === "tile" ? optionTile(blocked) : retryChange());
      session.setScope(scope);
      for (const [key, token] of Object.entries(moved)) {
        if (token) {
          session.set(key as FieldKey, token);
        }
      }
    } else {
      session.current = null;
    }
    session.status = status;
    session.refusal = refusal;
    session.reading = reading;
  });
</script>

<div class="flex h-dvh items-start justify-end bg-surface-page p-space-3">
  <div
    class={[
      floatingSurface({ motion: "pop" }),
      "flex max-h-full w-c-graph-room min-h-0 max-w-full flex-col overflow-hidden p-space-3",
    ]}
    data-slot="graph-rising"
  >
    <TuneFace {session} />
  </div>
</div>
