/**
 * A design or served preview opened after its workspace went comes back:
 * its machine answered the open that the workspace is not there (agent
 * preview.ts `staged`, `gone`), the preview server asked the hub
 * (preview-server/wire.ts `REVIVE_PATH`), and the workspace it is served
 * from is cut again at its last version (workspaces.ts `revive`), or the
 * artifact moves to the later workspace that workspace's work went on in
 * (artifacts service `moveServed`). The answer is what the open does next:
 * go on to the listener, or stand on the proxy's page naming why it can't
 * (core preview.ts `goneWhy`). The owner's pick on 2026-11-22, "Comes back
 * when you open it". A design folder's tree (core stage.ts `designOf`),
 * whose folder the hub keeps, comes back by its stage started on the hub's
 * machine again, which records it there anew. The hub's own uses of a
 * retired workspace's stage bring it back by the same `revive`
 * (artifact-events.ts `stageRevived`).
 */

import { designOf } from "@cawco/core/stage";
import { previewWords } from "@cawco/core/words/preview";
import { ElysiaStatus } from "elysia";
import { servedOf, sheetOf } from "./artifacts/served";
import type { Artifacts } from "./artifacts/service";
import type { ArtifactRow } from "./db/artifacts";
import type { RevivedAnswer } from "./preview-server/wire";
import type { GoneWhy, LostWhy, Workspaces } from "./workspaces";

/** What a revive reads of the hub. */
export interface DesignReviveDeps {
  /** Design tree `tree`'s stage started on the hub's machine over its folder, its pages `files`: why not, in words, or nothing. */
  design: (tree: string, files: string[]) => Promise<string | undefined>;
  moveServed: Artifacts["moveServed"];
  revive: Workspaces["revive"];
}

/** Why a design never comes back, in the words its view says it by. */
export const lostWords = (why: LostWhy): string => {
  switch (why.kind) {
    case "commit":
      return previewWords.goneWhy.commit(why.branch);
    case "discarded":
      return previewWords.goneWhy.discarded;
    case "unrecorded":
      return previewWords.goneWhy.unrecorded;
    case "failed":
      return previewWords.goneWhy.failed(why.why);
    default:
      return why satisfies never;
  }
};

/**
 * What opening a design whose workspace went answers where it isn't back, by
 * why: `machine` while its machine is away, whose cover says so and loads the
 * frame again once it answers (the owner's word on 2026-11-22: "If its
 * machine is off, it waits for the machine"); `server` where cutting it again
 * was refused, as a server that didn't start is said, with Try again; `gone`
 * for a version that never comes back.
 */
const goneDownOf = (why: GoneWhy): Exclude<RevivedAnswer, { ok: true }> => {
  switch (why.kind) {
    case "offline":
      return { ok: false, down: "machine", why: null };
    case "refused":
      return { ok: false, down: "server", why: why.why };
    case "commit":
    case "discarded":
    case "failed":
    case "unrecorded":
      return { ok: false, down: "gone", why: lostWords(why) };
    default:
      return why satisfies never;
  }
};

export const createDesignRevive =
  (deps: DesignReviveDeps) =>
  /** Artifact `row`'s workspace, which its machine said is gone, back on its machine, or why it can't be; `toBuild`, for its build alone (workspaces.ts `revive`). */
  async (row: ArtifactRow, toBuild = false): Promise<RevivedAnswer> => {
    const design = designOf(row);
    if (design) {
      const why = await deps.design(design.tree, design.files);
      return why === undefined
        ? { ok: true }
        : goneDownOf({ kind: "refused", why });
    }
    const workspace = sheetOf(row)?.workspace ?? servedOf(row)?.workspace;
    if (!workspace) {
      return { ok: false, down: "gone", why: null };
    }
    const revived = await deps.revive(workspace, toBuild);
    if (revived.kind === "gone") {
      return goneDownOf(revived.why);
    }
    if (revived.moved) {
      const moved = await deps.moveServed(row.id, revived.workspace);
      if (moved instanceof ElysiaStatus) {
        return goneDownOf({
          kind: "refused",
          why: String(moved.response.detail),
        });
      }
    }
    return { ok: true };
  };
