/**
 * THE ONE WAIT FOR A WORKSPACE BEING CUT, for the first time or again: until
 * its files are laid, its carry is given back and its boundary runs, it isn't
 * there, though its folder and its `create.json` already are. A cut takes
 * seconds, most of them before its first file is written. On 2026-12-26 a
 * design was opened from a workspace that was being cut again: its stage read
 * the folder partway, and said its project had no vite.config.
 *
 * Whatever reads such a folder waits here, and only what doesn't take part in
 * the cut may: what the hub asks of this machine, before it is run at all
 * (session.ts `dispatch`), and a preview's request, which comes to the
 * machine by a listener of its own (stage.ts `sourceWorkspace`). A place's
 * stage clone has its cut in its own turn (stage-clone.ts `inCloneTurn`), and
 * a session's own folder in its (own-folders.ts `within`).
 */
import { makeJoin } from "@cawco/core/effect/join";
import { shortId } from "@cawco/core/short-id";
import type { WorkspaceCheckout } from "@cawco/core/workspace/controls";
import { Effect } from "effect";
import { runPromise } from "./daemon-runtime";
import { expandHome } from "./fs";

/** Each cut under way, by its workspace; the creates of one workspace come one after another (control-lanes.ts `workspaceCreateLane`). */
const cuts = makeJoin<string, WorkspaceCheckout, unknown>();

/** `cut`, workspace `id`'s, known to be under way from now until it ends. */
export const cutting = (
  id: string,
  cut: () => Promise<WorkspaceCheckout>
): Promise<WorkspaceCheckout> => cuts.runPromise(id, cut);

/** Whether workspace `id` is being cut now. */
export const isBeingCut = (id: string): boolean => cuts.isRunning(id);

/** Settles once workspace `id` isn't being cut, whichever way its cut ended: at once where none is under way. */
export const cutEnded = (id: string): Promise<void> =>
  runPromise(Effect.ignore(cuts.peek(id)));

/** Whether `path` is in the clone cut for workspace `id` (workspace.ts `cutClone`): a folder's view stands at the person's own folder, which is there all along. */
const isInClone = (path: string, id: string): boolean => {
  const clones = `${expandHome("~/.worktrees")}/`;
  const [name = ""] = path.startsWith(clones)
    ? path.slice(clones.length).split("/")
    : [];
  return name.endsWith(`-${shortId(id)}`);
};

/** The workspace being cut now that one of `named` is, by its ref, or stands in, by its path; none for anything else. */
export const beingCutIn = (named: readonly unknown[]): string | undefined =>
  cuts
    .keys()
    .find((id) =>
      named.some((one) =>
        typeof one === "string"
          ? isInClone(one, id)
          : typeof one === "object" &&
            one !== null &&
            "id" in one &&
            one.id === id
      )
    );
