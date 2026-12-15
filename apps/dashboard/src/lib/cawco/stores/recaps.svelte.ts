/**
 * The recaps of the person's returns standing over their sessions'
 * composers (core return-recap.ts): whole in the hub's greeting, then kept
 * by `return_recap` frames. One stands until the hub says it is put away.
 */
import type { StandingRecap } from "@cawco/core/return-recap";
import type { FrameOf } from "../hub/frames";

const recapsState = $state<{
  /** Each standing recap, by its session's id. */
  standing: Record<string, StandingRecap>;
}>({ standing: {} });

/** One session's standing recap moved: what it says now, or none once it was put away. */
export function takeReturnRecap(
  frame: Pick<FrameOf<"return_recap">, "instanceId" | "recap">
): void {
  if (frame.recap) {
    recapsState.standing[frame.instanceId] = frame.recap;
  } else {
    delete recapsState.standing[frame.instanceId];
  }
}

/** Every standing recap, whole, in the hub's greeting as the socket opens. */
export function takeReturnRecaps(frame: FrameOf<"return_recaps">): void {
  recapsState.standing = Object.fromEntries(
    frame.recaps.map((recap) => [recap.instanceId, recap] as const)
  );
}

export const recapsStore = {
  /** The recap standing over session `instanceId`'s composer, if one does. */
  standingOn: (instanceId: string): StandingRecap | undefined =>
    recapsState.standing[instanceId],
};
