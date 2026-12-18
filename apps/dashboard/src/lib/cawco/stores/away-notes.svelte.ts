/**
 * The notes sessions left the person while they were away, standing over
 * their composers (core away-note.ts): whole in the hub's greeting, then
 * kept by `away_note` frames. One stands until the hub says it is gone.
 */
import type { AwayNote } from "@cawco/core/away-note";
import type { FrameOf } from "../hub/frames";

const notesState = $state<{
  /** The hub's greeting has landed: what stands is known here. */
  read: boolean;
  /** Each standing note, by its session's id. */
  standing: Record<string, AwayNote>;
}>({ read: false, standing: {} });

/** One session's note moved: what it says now, or none once it went. */
export function takeAwayNote(
  frame: Pick<FrameOf<"away_note">, "instanceId" | "note">
): void {
  if (frame.note) {
    notesState.standing[frame.instanceId] = frame.note;
  } else {
    delete notesState.standing[frame.instanceId];
  }
}

/** Every standing note, whole, in the hub's greeting as the socket opens. */
export function takeAwayNotes(frame: FrameOf<"away_notes">): void {
  notesState.read = true;
  notesState.standing = Object.fromEntries(
    frame.notes.map((note) => [note.instanceId, note] as const)
  );
}

export const awayNotesStore = {
  /**
   * The note standing over session `instanceId`'s composer, if one does:
   * the page's server load's (`served`) until the hub's greeting lands.
   */
  on: (instanceId: string, served?: AwayNote | null): AwayNote | undefined =>
    notesState.standing[instanceId] ??
    (notesState.read ? undefined : (served ?? undefined)),
};
