<script lang="ts">
  /**
   * One state of the face's bench (TuneFaceBench, which draws it anew for
   * each state picked): a real TuneSession seeded as the page answers a
   * click (tune-fixtures.ts), the page's part played here. A keep answers as
   * the stage does, the page's check finds every element carrying it, and
   * the element read again stands on what was written; nothing reaches a
   * page or the hub.
   */
  import {
    TUNE_CHECKED,
    TUNE_KEPT,
    TUNE_SELECT,
    TUNE_SELECTED,
    type TuneChange,
    type TuneScope,
    type TuneSelection,
  } from "@cawco/core/stage-tune";
  import { untrack } from "svelte";
  import TuneFace from "../TuneFace.svelte";
  import {
    KEPT_CORNER,
    optionTile,
    readAgain,
    retryChange,
    type TileBlocked,
  } from "../tune-fixtures";
  import {
    type FieldKey,
    TuneSession,
    type TuneStatus,
  } from "../tune-session.svelte";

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

  /** Each element the bench answered, by its id, as it reads now. */
  const answered = new Map<string, TuneSelection>();
  /** The page's part: a keep checked and its element read again. */
  const page = (message: { type: string } & Record<string, unknown>) => {
    if (message.type === TUNE_KEPT) {
      const id = String(message.id);
      const changes = message.changes as TuneChange[];
      const was = answered.get(id);
      if (was) {
        answered.set(id, readAgain(was, changes));
      }
      queueMicrotask(() =>
        session.heard({
          type: TUNE_CHECKED,
          ask: Number(message.ask),
          id,
          unseen: false,
          held: changes.map((change) => ({ change, held: true, missed: 0 })),
        })
      );
    } else if (message.type === TUNE_SELECT && typeof message.id === "string") {
      const selection = answered.get(message.id);
      if (selection && message.step === undefined) {
        queueMicrotask(() =>
          session.heard({
            type: TUNE_SELECTED,
            ask: Number(message.ask),
            selection,
          })
        );
      }
    }
  };
  const session = new TuneSession({
    post: page,
    keep: () => Promise.resolve(KEPT_CORNER),
    tell: () => Promise.resolve(),
  });
  untrack(() => {
    session.setOn(true);
    const pick = (selection: TuneSelection) => {
      answered.set(selection.id, selection);
      session.heard({ type: TUNE_SELECTED, ask: 0, selection });
    };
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

<TuneFace {session} />
