/**
 * The hub's artifact routes (Projects spec §5.10), as plain requests: the
 * session panel, the composer's canvas and an artifact's own tab call them
 * alike. Its own module, apart from the fleet store, so an artifact's tab
 * reaches them without loading the fleet.
 */

import type { ArtifactPlace } from "@cawco/core/artifact-needs";
import { type Bounded, readWithin } from "@cawco/core/bounded";
import type { ShownFailure } from "@cawco/core/preview/protocol";
import type {
  ArtifactHit,
  ArtifactSummary,
  ArtifactThumbnail,
  ConversationArtifacts,
  SessionAttachments,
} from "@cawco/core/protocol";
import { type PageLinks, pageLinksOf } from "@cawco/core/reference-faces";
import type { SheetRead, StoryOp } from "@cawco/core/stage";
import { type ComparedStill, comparedStillOf } from "@cawco/core/stage-graph";
import {
  type TuneKeep,
  type TuneTold,
  type TuneWritten,
  tuneWrittenOf,
} from "@cawco/core/stage-tune";
import { tuneFaceWords } from "@cawco/core/words/tune";
import { hubPath } from "@cawco/hub/client";
import { hub } from "#lib/platform/hub.js";
import {
  awayOf,
  hubData,
  hubDone,
  hubRefusal,
  refusedOrUnreached,
  unreachedAnswer,
} from "#lib/platform/hub-read.js";
import { currentClientId } from "./client-id";

/** A conversation's artifacts: every one its replies may name, and which of them Files' Artifacts lists (the hub keeps both rules: artifacts/service.ts `namedOf`, `filesOf`). */
export async function listConversation(
  instanceId: string
): Promise<ConversationArtifacts> {
  return await hubData(
    hub.api.instances({ id: instanceId }).artifacts.conversation.get()
  );
}

/**
 * A session's attachments, read off its whole transcript on the hub, newest
 * first (core `SessionAttachments`): Files' Attachments.
 */
export async function listAttachments(
  instanceId: string
): Promise<SessionAttachments> {
  return await hubData(hub.api.instances({ id: instanceId }).attachments.get());
}

/**
 * Files' search over a session's artifacts: those a query matches by name
 * or by the words on their page, best first (core `ArtifactHit`).
 */
export async function searchArtifacts(
  instanceId: string,
  q: string,
  signal?: AbortSignal
): Promise<ArtifactHit[]> {
  return await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts.search.get({ query: { q }, fetch: { signal } })
  );
}

/**
 * Where the still the hub kept of one drawing of artifact `id` for a
 * reply's block version (core block-stills.ts `blockStillKey`) is served
 * in `scheme`: an element's src, which a replaced block stands as.
 */
export const blockStillUrl = (
  id: string,
  key: string,
  scheme: "light" | "dark"
): string =>
  hubPath(hub.api.artifacts({ artifact: id }).stills({ key }), { scheme });

/** Where an artifact's latest picture is served in `scheme`, named by when it was drawn. */
export const thumbnailUrl = (
  id: string,
  thumbnail: ArtifactThumbnail,
  scheme: "light" | "dark"
): string =>
  hubPath(
    hub.api
      .artifacts({ artifact: id })
      .thumbnail({ scheme: thumbnail.single ? "light" : scheme }),
    { at: String(thumbnail.at) }
  );

/**
 * The pane's thumbnail of the artifact it shows, kept by the hub as the
 * artifact's latest picture (Files' cards draw it).
 */
export async function keepThumbnail(
  instanceId: string,
  id: string,
  shot: { light: string | null; dark: string | null; single: boolean }
): Promise<void> {
  await hubDone(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .thumbnail.put(shot)
  );
}

/**
 * The state a design graph's Compare stands beside the live drawing, as the
 * hub's own render draws it at `width` in `scheme` (`story`: `file:Story`):
 * its picture and its parts (core `ComparedStill`). Let go once `signal`
 * aborts, which lets the hub's render go too.
 */
export async function comparedStill(
  instanceId: string,
  id: string,
  at: {
    /** The direction it is drawn in, by its key, where the design's directions are arg values. */
    direction?: string;
    scheme: "light" | "dark";
    story: string;
    width: number;
  },
  signal: AbortSignal
): Promise<ComparedStill | null> {
  const said = await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .compared.get({ query: at, fetch: { signal } })
  );
  return comparedStillOf(said);
}

/** A page's thumbnail drawn by the hub in both schemes and kept (Files' pages no pane has drawn); rejects with a `MachineAwayError` while the machine that draws it is away, and a `HubUnreachable` when the hub never answered. */
export async function drawThumbnail(
  instanceId: string,
  id: string
): Promise<void> {
  await hubDone(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .thumbnail.draw.post(),
    (no) => awayOf(no) ?? refusedOrUnreached(no)
  );
}

/** The hub's refusal of a read or a show of an artifact, in its own words, with its status: a 404 is an artifact no longer there, which no retry brings back. */
export class ArtifactRefused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Asks the hub to bring an artifact to the front of a session's panel, at
 * `at`; the panel follows its frame. A press goes through
 * preview/open-in-panel.ts `openInPanel`, which draws the wait. Answers
 * `shown`; `passed`, when the panel went on to a newer show first; or the
 * address the person goes to instead (hub artifacts/service.ts `show`).
 */
export async function showArtifact(
  instanceId: string,
  id: string,
  at: ArtifactPlace
): Promise<"passed" | "shown" | { href: string }> {
  const shown = await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .show.post("top" in at ? {} : { at }),
    (refused) =>
      unreachedAnswer(refused.response)
        ? refusedOrUnreached(refused)
        : new ArtifactRefused(
            refused.response.status,
            hubRefusal(refused).message
          )
  );
  if ("href" in shown && typeof shown.href === "string") {
    return { href: shown.href };
  }
  return "passed" in shown && shown.passed ? "passed" : "shown";
}

/** The person is on something that opens artifact `id`: the hub starts its stage waking (wake-ahead.ts). */
export async function wakeArtifact(id: string): Promise<void> {
  await hubDone(hub.api.artifacts({ artifact: id }).wake.post());
}

/** Whether a show of artifact `id` opens in session `instanceId`'s own panel (hub access.ts `inPanelOf`), rather than where another session or a project holds it. */
export async function opensHere(
  instanceId: string,
  id: string
): Promise<boolean> {
  const { here } = await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .opens.get()
  );
  return here;
}

/**
 * Removes one of a session's artifacts; a panel that showed it follows its
 * frame to the next newest, or closes.
 */
export async function removeArtifact(
  instanceId: string,
  id: string
): Promise<void> {
  await hubDone(
    hub.api.instances({ id: instanceId }).artifacts({ artifact: id }).delete()
  );
}

/**
 * This tab's word to the hub that its pane has artifact `id` on screen at the
 * open frame's `revision`, or why it could not load it: the agent's
 * artifact_create and artifact_show answer from it. `taking`: its frame is
 * taking the page in still (mounted, or at a load event), which keeps the
 * show waiting for the word that ends it.
 */
export async function artifactShown(
  instanceId: string,
  id: string,
  word: { revision: string } & (
    { taking: true } | { ok: true } | { ok: false; error: ShownFailure }
  )
): Promise<void> {
  await hubDone(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .shown.post({ client: currentClientId(), ...word })
  );
}

/**
 * A new canvas for the composer (a pen's swipe, Draw, ⌘⇧D):
 * empty, a draft until its first send, not shown in the panel by being made.
 */
export async function createDraftCanvas(
  instanceId: string
): Promise<{ id: string; name: string }> {
  const made = await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts.post({ kind: "canvas", name: "canvas", draft: true })
  );
  return { id: made.id, name: made.name };
}

/**
 * An agent's block kept as an artifact (Keep as artifact, tsk-330): a page
 * whose program is the block's, on the session's panel, named by the
 * block's slug so the transcript knows it again. The same name again
 * replaces it. Answers it; a refusal throws the hub's sentence.
 */
export async function keepBlock(
  instanceId: string,
  block: { ask: string; name: string; program: string; title: string }
): Promise<{ id: string; name: string }> {
  const made = await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts.post({ kind: "page", does: "judge", ...block })
  );
  return { id: made.id, name: made.name };
}

/** A canvas as a send carries it: its `.excalidraw` file, its outline, its picture (base64 PNG, null until drawn). */
export interface CanvasExport {
  file: { elements: readonly { isDeleted?: boolean }[] } & Record<
    string,
    unknown
  >;
  outline: string;
  png: string | null;
}

/** A canvas's export, waited on for as long as the hub takes. */
export async function exportCanvas(id: string): Promise<CanvasExport> {
  return await hubData(hub.api.artifacts({ artifact: id }).export.get());
}

/**
 * A canvas's export within `withinMs`, body and all: `unanswered` when the
 * hub did not answer in time, for the caller to say so, as the app's does
 * (ComposerView `readForSend`).
 */
export function exportCanvasWithin(
  id: string,
  withinMs: number
): Promise<Bounded<CanvasExport>> {
  return readWithin(withinMs, async (signal): Promise<CanvasExport> =>
    hubData(
      hub.api.artifacts({ artifact: id }).export.get({ fetch: { signal } })
    )
  );
}

/** A sheet's write from its inspector, as its Save and story buttons make it (core `SheetWrite` less its files; a story is named `file:Story`, core `fileStoryRef`). */
export type SheetChange =
  | {
      args: {
        story: string;
        unset?: string[];
        values: Record<string, unknown>;
      };
    }
  | { story: StoryOp };

/**
 * The person's write to a sheet's story file (live components spec §5):
 * the stage writes it in the session's workspace and the session is told.
 * Answers the sheet as it reads after; a refusal throws its sentence.
 */
export async function writeSheet(
  instanceId: string,
  id: string,
  change: SheetChange
): Promise<{
  edit?: { file: string; lines: { from: number; to: number } };
  sheet?: SheetRead;
}> {
  return await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .sheet.post(change)
  );
}

/**
 * The person's Tune keep (core stage-tune.ts `TuneKeep`) on a design
 * graph's stage or a served preview, written on Save's path by the stage
 * of the artifact's workspace: what it wrote and what it refused. A
 * refusal of the whole keep throws its sentence.
 */
export async function keepTune(
  instanceId: string,
  id: string,
  keep: TuneKeep
): Promise<TuneWritten> {
  const read = await hubData(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .sheet.post({ tune: keep })
  );
  const kept = "kept" in read ? tuneWrittenOf(read.kept) : null;
  if (!kept) {
    throw new Error(tuneFaceWords.answerUnread);
  }
  return kept;
}

/** The panel's word on Tune for the artifact's session (core stage-tune.ts `TuneTold`), owed to it as a save is. */
export async function tellTune(
  instanceId: string,
  id: string,
  told: TuneTold[]
): Promise<void> {
  await hubDone(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      ["tune-told"].post({ told })
  );
}

/** The draft canvas went out with a send: the session holds it now. */
export async function canvasSent(
  instanceId: string,
  id: string
): Promise<void> {
  await hubDone(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: id })
      .sent.post()
  );
}

/** An artifact by id with the session that made it, and whether its panel shows it now: what a chip of it opens on (artifact-names.svelte.ts). */
export async function findArtifact(
  id: string
): Promise<ArtifactSummary & { instanceId: string; shown: boolean }> {
  return await hubData(
    hub.api.artifacts({ artifact: id }).get(),
    (refused) =>
      new ArtifactRefused(refused.response.status, hubRefusal(refused).message)
  );
}

/**
 * What artifact `id`'s program links to, as the hub read it off the
 * program it checked and keeps (core reference-faces.ts `PageLinks`): the
 * `cawco:` references its words name and the artifacts its pieces show,
 * the whole of what a frame of it is said faces of and may open. Nothing
 * for an artifact that keeps no program.
 */
export async function artifactLinks(id: string): Promise<PageLinks> {
  const links = await hubData(
    hub.api.artifacts({ artifact: id }).links.get(),
    (refused) =>
      new ArtifactRefused(refused.response.status, hubRefusal(refused).message)
  );
  return pageLinksOf(links);
}
