/**
 * Fixture for the design graph: where a story's blocks read their media
 * (views/openui/block-media.ts), in place of a session's machine, folder,
 * artifacts and asks: each file the story names by the address the stage
 * serves it from; its page artifacts by name, each framed from its own
 * address; its designs by name, each direction its states file's story
 * mounted as the graph's stage mounts it (StatesMount), their pick held as
 * the story's own, and each drawing's still a picture the stage drew of
 * it; and
 * each Pick's question as the story's mock hub holds it (`picks`). A
 * picture opens in the Lightbox, which the story's reply mounts
 * (InlineBlockReply).
 */

import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import type { ChoiceEntry } from "@cawco/core/choices";
import type { BlockPickRecord } from "@cawco/core/inline-blocks";
import type { ArtifactSummary } from "@cawco/core/protocol";
import { type CanvasDirection, canvasPath } from "@cawco/core/stage";
import { fileAt } from "#lib/platform/hub-file.js";
import { lightbox } from "../lightbox/lightbox-state.svelte";
import type {
  BlockPickState,
  BlockSources,
  DirectionDrawer,
} from "../views/openui/block-media";

/** A page artifact a story's conversation made: its name, its title, and where its HTML is served. */
export interface FixturePage {
  name: string;
  src: string;
  /** The picture kept of it, its still once its block is replaced, in either scheme. */
  still?: FixtureStill;
  title: string;
}

/** A picture drawn of a page or a design's drawing, in either scheme. */
interface FixtureStill {
  dark: string;
  light: string;
}

/** A design a story's conversation made: its name, its title, its ask, and its directions, each a states file. */
export interface FixtureDesign {
  ask: string;
  directions: CanvasDirection[];
  name: string;
  /** The story each states file draws, by the file: the graph's live story for it. */
  named?: Record<string, string[]>;
  /** The direction picked, by its file; none while none is. */
  picked?: string;
  /** The picture the stage drew of each drawing, by its states file and story (core block-stills.ts `drawingOf`): its still once its block is replaced. */
  stills?: Record<string, FixtureStill>;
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
  madeBy: null,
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
      {
        directions: design.directions,
        ...(design.named ? { named: design.named } : {}),
      }
    )
  ),
  ask: design.ask,
});

/** A Pick's question as a story's mock hub holds it, by the block's name and the Pick's id. */
export type FixturePicks = Record<string, Omit<BlockPickState, "refused">>;

/** What a story's blocks read besides files and pages: its designs, what mounts a direction's states file, its Picks and what a press on one does. */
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
      // A story's design draws through its drawer: no hub to follow it or keep its shape.
      follow: () => () => undefined,
      tell: () => undefined,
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
      still: (artifact, _block, _source, file) => {
        const kept =
          named(artifact)?.still ??
          designs().find((one) => one.name === artifact.name)?.stills?.[file];
        return kept ?? null;
      },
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
