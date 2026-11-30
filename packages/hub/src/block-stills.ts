/**
 * The stills a reply's blocks keep of the designs they show (core
 * block-stills.ts, tsk-599): a block's Preview of a design draws it live
 * while the block is the newest under its name; once a later version
 * replaces it, it stands as the picture its design drew when it was
 * written. A fence is the reply's text, so the hub reads it as the reply
 * lands ({@link createBlockStills} `frame`, called from the agent socket's
 * turn flow beside block-picks.ts) and has the stage draw each drawing of
 * each design a named `openui` fence's Previews show, in either scheme,
 * kept under the artifact by the block version's key (artifacts/service.ts
 * `keepBlockStills`). A design the stage can't draw now keeps no still;
 * the block says so in its place once replaced.
 */

import { blockStillKey } from "@cawco/core/block-stills";
import { detach } from "@cawco/core/detach";
import { inlineBlocksIn } from "@cawco/core/inline-blocks";
import type { NeutralAssistantMessage } from "@cawco/core/session-messages";
import { blockElementsNamed } from "./decision-program";
import { replyBlockText } from "./reply-blocks";

/** One design a block's Preview shows: the block, its program, the design's name and the drawing the Preview names. */
export interface BlockShown {
  block: string;
  frame: string | null;
  named: string;
  source: string;
}

export interface BlockStillsDeps {
  /** Keeps the stills of what `shown` draws; the drawings it could not keep, in words. */
  readonly keep: (instanceId: string, shown: BlockShown) => Promise<string[]>;
}

/** A prop's text, trimmed; null for anything else or an empty one. */
const textOf = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** Every design the named fences of `text` show through a Preview, in the order they stand. */
const shownIn = (text: string): BlockShown[] =>
  inlineBlocksIn(text).flatMap((fence) =>
    blockElementsNamed(fence.source, "Preview").flatMap((node) => {
      const named = textOf(node.props.artifact);
      return named
        ? [
            {
              block: fence.name,
              source: fence.source,
              named,
              frame: textOf(node.props.frame),
            },
          ]
        : [];
    })
  );

export const createBlockStills = (deps: BlockStillsDeps) => {
  /** The Previews asked already, by session and version: a reply read again asks none again. */
  const asked = new Set<string>();

  return {
    /** A session's own assistant frame: keeps a still of each design its blocks show. */
    frame(instanceId: string, message: NeutralAssistantMessage): void {
      const text = replyBlockText(message);
      if (text === null) {
        return;
      }
      for (const shown of shownIn(text)) {
        const once = `${instanceId}\u0000${blockStillKey(shown.block, shown.source, shown.named)}`;
        if (asked.has(once)) {
          continue;
        }
        asked.add(once);
        detach(
          deps.keep(instanceId, shown).then((unkept) => {
            for (const one of unkept) {
              console.warn(
                `[block-stills] ${instanceId} block "${shown.block}" kept no still of ${one}`
              );
            }
          }),
          "block-stills"
        );
      }
    },
  };
};

export type BlockStills = ReturnType<typeof createBlockStills>;
