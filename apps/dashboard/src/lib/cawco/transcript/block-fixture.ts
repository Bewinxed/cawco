/**
 * Fixture for the design graph: where a story's blocks read their media
 * (views/openui/block-media.ts), in place of a session's machine, folder,
 * artifacts and asks: each file the story names by the address the stage
 * serves it from; its page artifacts by name, each framed from its own
 * address; its designs by name, each direction drawn by the graph's
 * stand-in (DirectionStandIn), their pick held as the story's own; and
 * each Pick's question as the story's mock hub holds it (`picks`). A
 * picture opens in the Lightbox, which a story doesn't mount.
 */

import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import type { ChoiceEntry } from "@cawco/core/choices";
import type { BlockPickRecord } from "@cawco/core/inline-blocks";
import type { ArtifactSummary } from "@cawco/core/protocol";
import { type CanvasDirection, canvasPath } from "@cawco/core/stage";
import { lightbox } from "../lightbox/lightbox-state.svelte";
import {
  type BlockPickState,
  type BlockSources,
  type DirectionDrawer,
  fileAt,
} from "../views/openui/block-media";

/** A page artifact a story's conversation made: its name, its title, and where its HTML is served. */
export interface FixturePage {
  name: string;
  src: string;
  /** Its last picture, for its still. */
  still?: string;
  title: string;
}

/** A design a story's conversation made: its name, its title, its ask, and its directions, each a states file. */
export interface FixtureDesign {
  ask: string;
  directions: CanvasDirection[];
  name: string;
  /** The direction picked, by its file; none while none is. */
  picked?: string;
  title: string;
}

/** When a fixture's artifacts were made: one fixed moment, so every frame draws them alike. */
const FIXTURE_AT = "2026-11-01T09:00:00.000Z";

/** A story's artifact `name`, titled `title`, as the session's artifacts list it: a page unless `kind` says. */
export const fixtureArtifact = (
  name: string,
  title: string,
  kind: Extract<ArtifactKind, "page" | "component"> = "page",
  stage?: string
): ArtifactSummary => ({
  ask: "",
  createdAt: FIXTURE_AT,
  does: "judge",
  id: `artifact-${name}`,
  kind,
  ...(stage ? { stage } : {}),
  name,
  pending: null,
  promoted: null,
  sent: false,
  shownAt: null,
  thumbnail: null,
  title,
  updatedAt: FIXTURE_AT,
  waiting: false,
});

/** A design's summary, its stage address naming each direction's states file and the directions themselves. */
const designSummary = (design: FixtureDesign): ArtifactSummary => ({
  ...fixtureArtifact(
    design.name,
    design.title,
    "component",
    canvasPath(
      design.directions.map((one) => one.file),
      { directions: design.directions }
    )
  ),
  ask: design.ask,
});

/** A Pick's question as a story's mock hub holds it, by the block's name and the Pick's id. */
export type FixturePicks = Record<string, Omit<BlockPickState, "refused">>;

/** What a story's blocks read besides files and pages: its designs, a direction's stand-in, its Picks and what a press on one does. */
export interface FixtureMore {
  designs?: () => readonly FixtureDesign[];
  drawer?: DirectionDrawer;
  /** A Pick answered in a block: the mock hub's answer. */
  onanswer?: (key: string, labels: string[]) => void;
  /** A design's direction picked in a block, by the design's name. */
  onpicked?: (design: string, file: string) => void;
  picks?: () => FixturePicks;
}

/** A Pick's key in {@link FixturePicks}. */
export const pickKey = (block: string, pick: string): string =>
  `${block}#${pick}`;

/** A record of a Pick's question as the hub keeps it, for a story. */
export const pickRecord = (
  block: string,
  pick: string,
  record: Partial<BlockPickRecord>
): BlockPickRecord => ({
  askId: `ask_${pick}`,
  block,
  pick,
  state: "open",
  outcome: null,
  answers: [],
  by: null,
  ...record,
});

export const fixtureSources = (
  files: () => Record<string, string>,
  pages: () => readonly FixturePage[],
  more: FixtureMore = {}
): BlockSources => {
  const summary = (page: FixturePage): ArtifactSummary =>
    fixtureArtifact(page.name, page.title);
  const named = (page: ArtifactSummary) =>
    pages().find((one) => one.name === page.name);
  const designs = () => more.designs?.() ?? [];
  return {
    src: (file) => {
      const href = files()[file];
      return href ? fileAt(href) : null;
    },
    open: (shots, index) => {
      lightbox.open({ kind: "image", shots, index });
    },
    pages: {
      ...(more.drawer ? { drawer: more.drawer } : {}),
      list: () => [...pages().map(summary), ...designs().map(designSummary)],
      seek: () => undefined,
      open: () => Promise.resolve(null),
      join: (design, onChoices) => {
        const held = designs().find((one) => one.name === design.name);
        const entry = (file: string): ChoiceEntry => ({
          options: [],
          note: null,
          value: file,
          pageHash: "story",
          at: FIXTURE_AT,
        });
        onChoices(held?.picked ? { picked: entry(held.picked) } : {});
        return {
          keep: (_key, file) => {
            onChoices({ picked: entry(file) });
            more.onpicked?.(design.name, file);
            return null;
          },
          destroy: () => undefined,
        };
      },
      frame: (page) => {
        const found = named(page);
        return Promise.resolve(
          found
            ? { origin: location.origin, src: found.src }
            : { problem: `${page.name} has no address in this story.` }
        );
      },
      still: (page) => named(page)?.still ?? null,
    },
    ...(more.picks
      ? {
          picks: {
            of: (block: string, pick: string): BlockPickState => ({
              open: false,
              record: null,
              ...more.picks?.()[pickKey(block, pick)],
              refused: null,
            }),
            answer: (block: string, pick: string, labels: string[]) => {
              more.onanswer?.(pickKey(block, pick), labels);
              return null;
            },
          },
        }
      : {}),
  };
};
