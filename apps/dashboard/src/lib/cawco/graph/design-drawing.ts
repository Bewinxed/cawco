/**
 * A design graph followed as a view that only shows it draws it (a reply's
 * block, the composer's parked pick): from its build (core stage-build.ts),
 * as a decision page's Previews draw theirs. The hub answers its media
 * (hub artifacts routes.ts `/drawing`: its version, its shapes, its build's
 * state and stories) and makes its build current behind each answer, so a
 * look every {@link LOOK_MS} finds an edit built, as the hub looks at a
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

/** How often a followed design is looked at: the hub's own look at a design an open page shows (hub stage-builds.ts `LOOK_MS`). */
const LOOK_MS = 2000;

/** A design as a view draws it: its media and the origin its frames load from, or why it can't be drawn. */
export type DesignDrawn =
  { media: NonNullable<DecisionMedia>; origin: string } | { problem: string };

interface Followed {
  heard: Set<(drawn: DesignDrawn) => void>;
  last: DesignDrawn | null;
  stop: () => void;
}

const followed = new Map<string, Followed>();

/** Looks at design `artifact` of session `instanceId` every {@link LOOK_MS} while the page is seen, each answer told `tell`; returns its stop. */
function look(
  instanceId: string,
  artifact: string,
  tell: (drawn: DesignDrawn) => void
): () => void {
  let live = true;
  let origin: string | null = null;
  let next: ReturnType<typeof setTimeout> | undefined;
  const once = async (): Promise<void> => {
    if (origin === null) {
      const asked = await artifactAddress(artifact);
      if (!live) {
        return;
      }
      if ("problem" in asked) {
        tell({ problem: asked.problem });
        return;
      }
      origin = previewRoute(asked.address, location)?.origin ?? null;
      if (origin === null) {
        tell({ problem: decisionsWords.noAddress });
        return;
      }
    }
    const read = await hubAsk(
      hub.api
        .instances({ id: instanceId })
        .artifacts({ artifact })
        .drawing.get()
    ).catch(() => null);
    if (!(live && read)) {
      return;
    }
    tell(
      read.ok
        ? { media: read.value, origin }
        : { problem: hubRefusal(read.refused).message }
    );
  };
  const again = async (): Promise<void> => {
    if (document.visibilityState === "visible") {
      await once();
    }
    if (live) {
      next = setTimeout(again, LOOK_MS);
    }
  };
  again();
  return () => {
    live = false;
    clearTimeout(next);
  };
}

/** Follows design `artifact` of session `instanceId`: `heard` hears what it is now and each change; returns its stop. */
export function followDrawing(
  instanceId: string,
  artifact: string,
  heard: (drawn: DesignDrawn) => void
): () => void {
  const key = `${instanceId} ${artifact}`;
  let one = followed.get(key);
  if (!one) {
    const made: Followed = {
      heard: new Set(),
      last: null,
      stop: () => undefined,
    };
    made.stop = look(instanceId, artifact, (drawn) => {
      if (JSON.stringify(drawn) === JSON.stringify(made.last)) {
        return;
      }
      made.last = drawn;
      for (const each of made.heard) {
        each(drawn);
      }
    });
    followed.set(key, made);
    one = made;
  }
  const held = one;
  held.heard.add(heard);
  if (held.last) {
    heard(held.last);
  }
  return () => {
    held.heard.delete(heard);
    if (held.heard.size === 0) {
      held.stop();
      followed.delete(key);
    }
  };
}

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
