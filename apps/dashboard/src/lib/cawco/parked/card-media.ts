/**
 * What the canvases and live previews of a parked decision card show now
 * (CardPiece.svelte), as its page's document carries it: the hub's word on
 * each (hub artifacts routes.ts `/card-media`: its version, its build, why
 * it can't be shown), looked at while the page is seen (graph/looked.ts),
 * one look per decision page however many pieces follow it. Each piece's
 * frame loads from its own artifact's origin, asked once per version.
 */
import { hub } from "#lib/platform/hub.js";
import { hubAsk, hubRefusal } from "#lib/platform/hub-read.js";
import type { MediaArtifact } from "../decisions/host/page.svelte";
import { originOf } from "../graph/design-drawing";
import { looked } from "../graph/looked";

/** A piece as its card draws it: its media, its `embed` whole, null once it is gone; or why it can't be drawn. */
export type PieceDrawn = { media: MediaArtifact } | { problem: string };

type PageMedia = { problem: string } | { pieces: Record<string, PieceDrawn> };

const pages = looked<PageMedia>();

/** Looks at the media of decision page `page`, as session `instanceId` shows it. */
const reads = (instanceId: string, page: string) => () => {
  /** Each version's origin, once the hub has said it. */
  const origins = new Map<string, string>();
  const drawnOf = async (held: MediaArtifact): Promise<PieceDrawn> => {
    if (!held?.embed) {
      return { media: held };
    }
    const version = `${held.id} ${held.revision}`;
    let origin = origins.get(version);
    if (origin === undefined) {
      const asked = await originOf(held.id);
      if ("problem" in asked) {
        return asked;
      }
      ({ origin } = asked);
      origins.set(version, origin);
    }
    return { media: { ...held, embed: `${origin}${held.embed}` } };
  };
  return async (afresh: boolean): Promise<PageMedia | null> => {
    if (afresh) {
      origins.clear();
    }
    const read = await hubAsk(
      hub.api
        .instances({ id: instanceId })
        .artifacts({ artifact: page })
        ["card-media"].get()
    ).catch(() => null);
    if (!read) {
      return null;
    }
    if (!read.ok) {
      return { problem: hubRefusal(read.refused).message };
    }
    const pieces = await Promise.all(
      Object.entries(read.value.media).map(
        async ([id, held]) => [id, await drawnOf(held)] as const
      )
    );
    return { pieces: Object.fromEntries(pieces) };
  };
};

/** Follows piece `artifact` of decision page `page` for session `instanceId`: `heard` hears what it is now and each change of its own; returns its stop. */
export function followPiece(
  instanceId: string,
  page: string,
  artifact: string,
  heard: (drawn: PieceDrawn) => void
): () => void {
  let last = "";
  return pages(`${instanceId} ${page}`, reads(instanceId, page), (now) => {
    const drawn =
      "problem" in now ? now : (now.pieces[artifact] ?? { media: null });
    const said = JSON.stringify(drawn);
    if (said !== last) {
      last = said;
      heard(drawn);
    }
  });
}
