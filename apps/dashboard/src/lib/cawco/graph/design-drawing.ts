/**
 * A design graph followed as a view that only shows it draws it (a reply's
 * block, the composer's parked pick): from its build (core stage-build.ts),
 * as a decision page's Previews draw theirs. The hub answers its media
 * (hub artifacts routes.ts `/drawing`: its version, its shapes, its build's
 * state and stories) and makes its build current behind each answer, so a
 * look every two seconds (looked.ts) finds an edit built, as the hub looks at a
 * design an open decision page shows. Its frame loads from the artifact's
 * origin, asked once (page-source.ts `artifactAddress`).
 *
 * One look per session and design however many views follow it: each
 * direction of a pick draws from the same answer.
 */

import { previewRoute } from "@cawco/core/preview/routes";
import type { DecisionMedia } from "@cawco/core/stage";
import { decisionsWords } from "@cawco/core/words/decisions";
import { hub } from "#lib/platform/hub.js";
import { hubAsk, hubReached, hubRefusal } from "#lib/platform/hub-read.js";
import type { ToldShape } from "../decisions/host/page.svelte.js";
import { artifactAddress } from "../preview/page-source";
import { looked } from "./looked";

/** A design as a view draws it: its media and the origin its frames load from, or why it can't be drawn. */
export type DesignDrawn =
  { media: NonNullable<DecisionMedia>; origin: string } | { problem: string };

/** Artifact `id`'s origin as a frame loads it, asked of the hub; or why it has none. */
export async function originOf(
  id: string
): Promise<{ origin: string } | { problem: string }> {
  const asked = await artifactAddress(id, { alone: false });
  if ("problem" in asked) {
    return asked;
  }
  const origin = previewRoute(asked.address, location)?.origin;
  return origin ? { origin } : { problem: decisionsWords.noAddress };
}

const designs = looked<DesignDrawn>();

/** Looks at design `artifact` of session `instanceId`, its origin asked once. */
const reads =
  (instanceId: string, artifact: string) =>
  (): ((afresh: boolean) => Promise<DesignDrawn | null>) => {
    let origin: string | null = null;
    return async (afresh): Promise<DesignDrawn | null> => {
      if (origin === null || afresh) {
        const asked = await originOf(artifact);
        if ("problem" in asked) {
          return asked;
        }
        ({ origin } = asked);
      }
      const read = await hubAsk(
        hub.api
          .instances({ id: instanceId })
          .artifacts({ artifact })
          .drawing.get()
      ).catch(() => null);
      if (!read) {
        return null;
      }
      return read.ok
        ? { media: read.value, origin }
        : { problem: hubRefusal(read.refused).message };
    };
  };

/** Follows design `artifact` of session `instanceId`: `heard` hears what it is now and each change; returns its stop. */
export const followDrawing = (
  instanceId: string,
  artifact: string,
  heard: (drawn: DesignDrawn) => void
): (() => void) =>
  designs(`${instanceId} ${artifact}`, reads(instanceId, artifact), heard);

/** The shape a view heard design `artifact` say at rest, kept for the next view of the same stories, width and args (hub `/drawing/shape`). */
export function tellDrawnShape(
  instanceId: string,
  artifact: string,
  told: ToldShape
): void {
  hubReached(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact })
      .drawing.shape.post(told)
  ).catch(() => undefined);
}
