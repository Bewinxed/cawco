/**
 * Artifacts (Projects spec §5.10): what the six tools and the panel do to
 * them. A session makes an artifact with `artifact_create`, changes it with
 * `artifact_update`, reads it with `artifact_read`, brings it to the front
 * of its panel with `artifact_show`, in a project keeps it in the
 * project's folder with `artifact_promote`, and removes one it superseded
 * with `artifact_delete`; the person's picks, notes and values
 * live in the artifact's doc (docs.ts). They are never the person's words in
 * the session: when the person sends their picks, the session hears that the
 * artifact has new responses ({@link ArtifactServiceDeps.signal}) and reads
 * them itself with `artifact_read`. The person's pins, replies, resolves and
 * ink go to the session by themselves once quiet (marks.ts `COMMENTS_QUIET_MS`),
 * as one message ({@link ArtifactServiceDeps.deliverMarks}); a sheet's
 * saves and compile errors go the same way once quiet (marks.ts `MARKS_QUIET_MS`).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import {
  ARTIFACT_NAME,
  type ArtifactDoes,
  type ArtifactPick,
  type ArtifactPickAsked,
  ASK_BANNED,
  ASK_PATHLIKE,
  DESK_CAPTURE_WIDTH,
  DESK_CAPTURES_PER_PAGE,
} from "@cawco/core/artifact-kinds";
import {
  type ArtifactNeedsRead,
  type ArtifactPending,
  type ArtifactPlace,
  setupLanding,
} from "@cawco/core/artifact-needs";
import { PICTURE_VIEW } from "@cawco/core/artifact-picture";
import { stops } from "@cawco/core/ask-card";
import { Backoff, type BackoffPolicy } from "@cawco/core/backoff";
import {
  BLOCK_STILL_SCHEMES,
  blockStillKey,
  blockStillWidth,
  designDrawings,
  drawingOf,
  drawnStory,
} from "@cawco/core/block-stills";
import { type CanvasAuthor, canvasOutline } from "@cawco/core/canvas";
import { dataUrlBytes, deskCaptures } from "@cawco/core/captures";
import type { ChangingComment } from "@cawco/core/changing";
import {
  type ArtifactChoices,
  type ChoiceEntry,
  choiceEntryProblem,
  noteText,
  type PickFrom,
  type SettledBy,
  unsentChoices,
} from "@cawco/core/choices";
import { pinsToTell } from "@cawco/core/comments/deliver";
import {
  COMMENT_LIMITS,
  entryBytes,
  type MarkPictures,
  newAnswer,
  type Pin,
  pinSaid,
  pinUnsent,
  readPin,
  readPins,
  SEND_CONTROLS,
  type SendBody,
  seeChanges,
  seePin,
  stampHeard,
  type ThreadEntry,
  threadBytes,
  writeDelivery,
  writeEntry,
  writeResolve,
} from "@cawco/core/comments/model";
import {
  type DecisionCard,
  type ProgramRead,
  pickMade,
  pickOf,
  picksMade,
  type SetupDrawn,
} from "@cawco/core/decisions";
import type { PictureSize } from "@cawco/core/decisions-library";
import {
  type ArtifactAsked,
  type ChangedItem,
  docMeta,
  getMeta,
  type QuestionClose,
  type SentBy,
  setMeta,
} from "@cawco/core/doc-meta";
import {
  boundedWhileLive,
  Gone,
  type Unanswered,
} from "@cawco/core/effect/bounded";
import type { AskedElement } from "@cawco/core/element-asks";
import {
  excerptOf,
  field,
  KIND_WORDS,
  matchOf,
  parse,
} from "@cawco/core/find-match";
import {
  type HeldSends,
  type SendTaken,
  type SentTo,
  waitsStill,
} from "@cawco/core/held-sends";
import type { InkGroup } from "@cawco/core/ink";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { machineLabel } from "@cawco/core/machine-names";
import {
  buildFaultsWith,
  faultsAt,
  faultsDroppedAt,
  faultsWith,
  type PageFaultReport,
} from "@cawco/core/page-faults";
import type {
  ParkedCard,
  ParkedDirection,
  ParkedItem,
  ParkedRead,
  ParkedState,
} from "@cawco/core/parked";
import { pinName } from "@cawco/core/pin-name";
import {
  type FolderWeight,
  type PreviewSource,
  type ServerBack,
  type ShownFailure,
  serverBackOf,
} from "@cawco/core/preview/protocol";
import { placeAtLink } from "@cawco/core/preview/routes";
import type {
  ArtifactHit,
  ArtifactPromotion,
  ArtifactSummary,
  ArtifactThumbnail,
  ConversationArtifacts,
  InstanceRow,
} from "@cawco/core/protocol";
import {
  artifactLink,
  decisionLink,
  sessionLink,
} from "@cawco/core/references";
import { reservedShape } from "@cawco/core/reserved-shape";
import type {
  SessionQuestion,
  SessionQuestionsRead,
} from "@cawco/core/session-questions";
import { shortId } from "@cawco/core/short-id";
import {
  type CanvasDirection,
  type CanvasSpec,
  canvasOf,
  canvasPath,
  type DecisionMedia,
  type DesignQuery,
  type DesignRoot,
  designOf,
  directionKey,
  directionsPut,
  distinctDirections,
  fileStoryRef,
  isEmbedShape,
  type SaidShape,
  STAGE_IDLE_MS,
  type StageFrame,
  type StageState,
  saidKey,
} from "@cawco/core/stage";
import { measureAskRefusal } from "@cawco/core/stage-measure-faults";
import type { TuneAsk, TuneTold } from "@cawco/core/stage-tune";
import { DAY_MS } from "@cawco/core/time";
import { otherStatesName } from "@cawco/core/ui-mocks";
import { withoutUndefined } from "@cawco/core/without-undefined";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { commentsFull } from "@cawco/core/words/comment-lines";
import { decidesWords } from "@cawco/core/words/decides";
import { elementAskWords } from "@cawco/core/words/element-asks";
import { commentAbroad } from "@cawco/core/words-with-files";
import { designArtifactOf, workspaceIdKindOf } from "@cawco/core/workspace-id";
import { pageHash } from "@cawco/preview/proxy";
import { Effect, Option } from "effect";
import { ElysiaStatus, problem } from "elysia";
import type { Doc } from "yjs";
import { z } from "zod";
import { QUESTION_SHAPE, questionInput } from "../ask-fields";
import type { CarriedOf } from "../away-sends";
import type { BlockShown } from "../block-stills";
import type { ArtifactRow, GoneArtifact } from "../db/artifacts";
import {
  type BuiltProgram,
  keptImagePaths,
  keptLinks,
  mergeProgram,
  PROGRAM_FILE,
  readKept,
} from "../decision-program";
import { cardNamed, pinAmong, pinArtifact } from "../handles";
import { boardTitle, sessionLabel } from "../labels";
import type { HubTimer } from "../lifetime";
import { sameStage, stageOfFrame } from "../machine-stages";
import { nextTurn } from "../next-turn";
import {
  type OpenPassed,
  type OpenStop,
  openProblem,
  stopProblem,
} from "../preview-stops";
import {
  changeFolderFiles,
  folderFileNames,
  folderPath,
} from "../project-folder";
import type { AnyProblem } from "../refusal";
import { heldBuild, unbuildable } from "../stage-builds-kept";
import { artifactNamed, boardOf, createAccess, named } from "./access";
import { canvasEntries } from "./canvas";
import { citedSaid, quoteIn } from "./cite";
import {
  type CanvasAsked,
  CREATE_SHAPE,
  canvasChangeProblem,
  designDialsProblem,
  designHint,
  directionsStaged,
  errorsSaid,
  pagesAsked,
  type StateAsk,
  specOf,
  stageSaid,
  storyDirectionsOf,
} from "./component";
import type {
  ArtifactQuestion,
  ArtifactServiceDeps,
  HandedArtifactFile,
} from "./deps";
import type { FolderReader } from "./design-files";
import type { DesignFile } from "./design-folder";
import { metaOf, stateOf } from "./doc-state";
import { drawnInPage } from "./drawn-in-page";
import {
  createFacts,
  directionsOf,
  directionsPutOf,
  stillThere,
} from "./facts";
import { createFolderMove } from "./folder-move";
import { createCanvasKind } from "./kinds/canvas";
import { createComponentKind } from "./kinds/component";
import { createPageKind, newestHash } from "./kinds/page";
import { createPreviewKind } from "./kinds/preview";
import type { LaneRead } from "./lane";
import { createMarks, heardStanding, labelOf, linkOfPin } from "./marks";
import {
  type ArtifactFacts,
  answeredWhole,
  answersUnheard,
  asksPerson,
  heardSeq,
  mayWait,
  movedOn,
  needOf,
  noticeOf,
  pendingOf,
  planHolds,
  readThrough,
  sendsOnChange,
  unheardKeys,
} from "./needs";
import { type NotesSaid, notesSaid } from "./notes-said";
import { pictureNamed, type ShowsReads, showsSent } from "./option-shows";
import { answersReplaced } from "./overwrite";
import { errorsOwed, owedBy } from "./owed";
import { createPageStore } from "./page-store";
import { folderProblem, folderWeight } from "./preview-folder";
import { CARD_KEY, commentedOn, type Question, stillAsked } from "./questions";
import {
  graphBuildOf,
  servedOf,
  serverOf,
  sheetOf,
  stageRefOf,
} from "./served";
import {
  type ArtifactInput,
  type ArtifactList,
  type ArtifactRead,
  type ArtifactStatus,
  type AskedOf,
  type Browsed,
  type CanvasChange,
  type CanvasExport,
  type Cited,
  type CommentRead,
  type ComponentRead,
  type Created,
  type DesignChanged,
  type DesignMapSaid,
  type Making,
  type Opened,
  type PageBroken,
  type PageChange,
  type PageHearer,
  type PanelHand,
  type PictureAsk,
  type Placed,
  type Placement,
  PROMOTED_FILES,
  type Promoted,
  type PromotedFile,
  type QuestionClosed,
  type Removed,
  type ServedMedia,
  type Settled,
  type SheetChange,
  type Shown,
  type ShownAck,
  type ShownTaking,
  type ShowStep,
  type StoryChange,
  type WorkFolder,
} from "./shapes";
import { readSliced } from "./stored-logs";
import { heldFaults, storyThrew } from "./story-errors";
import { routeOf } from "./sync";
import { type ElementAskInput, LIST_PAGE } from "./tools";
import { createUnbuilt } from "./unbuilt";
import { createVersions } from "./versions";
import { warned } from "./warned";

/** `statements` merged into `existing` (decision-program.ts `mergeProgram`), or its refusal; what lang-core could not merge (it throws) is refused, nothing changed. */
/** Each states file (from the place's root) by both its names (core ui-mocks.ts): another folder may stand on the other side of its project's move. */
const bothStatesNames = (
  roots: readonly DesignRoot[],
  files: readonly string[]
): string[] =>
  files.flatMap((file) => {
    const [dir] = roots
      .map((root) => (root.dir === "." ? "" : `${root.dir}/`))
      .filter((one) => file.startsWith(one))
      .sort((a, b) => b.length - a.length);
    return dir === undefined
      ? file
      : [file, `${dir}${otherStatesName(file.slice(dir.length))}`];
  });

const merging = (existing: string, statements: string) => {
  try {
    return mergeProgram(existing, statements);
  } catch (error) {
    return problem(422, {
      code: "artifact-statements-unmerged",
      detail: `The statements did not merge: ${error instanceof Error ? error.message : String(error)}. Nothing was changed.`,
    });
  }
};
/** The fields each kind takes, and what its refusal says it takes. */
const KIND_FIELDS = {
  page: {
    fields: ["program", "html", "dir", "at", "pick", "inline"],
    takes:
      "program, html or dir (read at at), pick with cards, and inline for a reply",
  },
  preview: {
    fields: ["port", "dir", "path", "at", "serve"],
    takes: "port or dir",
  },
  canvas: { fields: ["elements", "mermaid"], takes: "elements or mermaid" },
  component: {
    fields: ["file", "html", "dir", "at", "pick", "inline"],
    takes:
      "file (live stories), or html or dir (an HTML design), pick with directions, and inline for a reply",
  },
} as const;

const INPUT_FIELDS = [
  "program",
  "html",
  "file",
  "dir",
  "port",
  "path",
  "at",
  "serve",
  "elements",
  "mermaid",
  "pick",
  "inline",
] as const;

const strayFields = (input: ArtifactInput): string | null => {
  const own: readonly string[] = KIND_FIELDS[input.kind].fields;
  const stray = INPUT_FIELDS.filter(
    (key) => input[key] !== undefined && !own.includes(key)
  );
  if (stray.length === 0) {
    return null;
  }
  return `A ${input.kind} takes ${KIND_FIELDS[input.kind].takes}; ${stray.join(", ")} ${stray.length === 1 ? "is" : "are"} not for a ${input.kind}.`;
};
/**
 * What pick an artifact puts to the person, by what it holds: a design
 * graph's two or more directions, or a decision page's cards; null for
 * none. Its agent names where it is made (`pick`), and only a quick one
 * parks in the composer ({@link Artifacts.parked}): one unnamed is made in
 * the panel, where any option reads whole.
 */
const pickOpened = (
  directions: number,
  cards: number
): "cards" | "directions" | null => {
  if (directions >= 2) {
    return "directions";
  }
  return cards > 0 ? "cards" : null;
};

/** Why an ask can't head the panel (checks 1 and 2): words the person never uses, or a file or path; null when it can. */
const askProblem = (ask: string): string | null => {
  if (ASK_BANNED.test(ask)) {
    return 'The ask reaches the person: say what they do (pick, pin, try, draw) and to what, without "tap" or "poke".';
  }
  if (ASK_PATHLIKE.test(ask)) {
    return artifactToolWords.askInTheirWords;
  }
  return null;
};

/** A title written as a slug (`title-bars-close`): words joined by dashes, no space. */
const SLUG_TITLE = /^[a-z0-9]+(?:-[a-z0-9]+)+$/u;

/** Why a title can't name it to the person: a slug, a file or path, or words the person never uses; null when it can. */
const titleProblem = (title: string, name: string): string | null => {
  const trimmed = title.trim();
  if (trimmed === "") {
    return artifactToolWords.titleMissing;
  }
  if (trimmed === name || SLUG_TITLE.test(trimmed)) {
    return artifactToolWords.titleSlug(name);
  }
  if (ASK_BANNED.test(trimmed) || ASK_PATHLIKE.test(trimmed)) {
    return artifactToolWords.titleInTheirWords;
  }
  return null;
};

/** Why this kind can't deliver what `does` promises (checks 3, 4 and 4b), before anything is built; null when it can. */
const doesProblem = (
  input: ArtifactInput,
  does: ArtifactDoes
): string | null => {
  const { kind } = input;
  if (input.pick === "none" && kind === "page") {
    return artifactToolWords.pickNonePage;
  }
  if (does === "pick" && kind !== "page") {
    return kind === "canvas"
      ? 'A pick happens on a decision page: kind "page" with a program holding one Decision per question (decision-page skill). A canvas is an option\'s media there: embed it with Canvas inside the Option.'
      : DESIGN_PICKED;
  }
  const program = input.program !== undefined;
  if (
    does === "try" &&
    (kind === "component" || kind === "canvas" || (kind === "page" && program))
  ) {
    return `A try is a flow the person runs: a preview opened at its path, or a page with fields. A ${kind}${program ? " program" : ""} is judged or picked on, not tried.`;
  }
  if (does === "draw" && kind !== "canvas") {
    return 'A drawing is a canvas: kind "canvas", with elements, mermaid or nothing.';
  }
  if (
    kind === "canvas" &&
    (input.elements?.length ?? 0) > 0 &&
    SCREEN_WORDS.test(`${input.ask ?? ""} ${input.title ?? ""}`)
  ) {
    return CANVAS_AS_SCREEN;
  }
  return null;
};

/** Directions of a design to pick between: where they open, and where the pick is made. */
const DESIGN_PICKED =
  'Two or more directions of a design open in one design graph: kind "component", does "judge", directions, each args over one states file, a states file or an html of its own (show skill). They pick one there with its Pick, which artifact_read answers as picked. To ask it in your reply, add inline: true and draw it there with a block\'s Preview("<its name>") (inline-block skill).';

/** Words that name a screen's design, in a drawn canvas's ask or title. */
const SCREEN_WORDS =
  /\b(wireframes?|mock-?ups?|ui|screens?|layouts?|designs?)\b/iu;

/** A canvas drawn as a screen: what it is for instead. */
const CANVAS_AS_SCREEN =
  'A canvas is a drawing of what is not a screen. A design is its real components on the design graph: kind "component", does "judge" (show skill).';

/** A design judged as a preview or an HTML page: where it goes instead, the design graph, which takes an HTML page too. */
const JUDGED_OFF_GRAPH = {
  preview:
    'A design is judged on the design graph, where the person switches its widths and scheme: kind "component", does "judge", with file (a live story of a component in the codebase) or html or dir (an HTML page, for what is not in the codebase yet or a throwaway mockup). A preview is the running app, for a flow they try (does "try").',
  page: 'A design is judged on the design graph, at its widths, light and dark, with pins and dials: send this HTML as kind "component" with html (or dir holding page.html), does "judge". A component in the codebase is shown as its live story (file) instead. To show it in your reply, make it with inline: true and draw it there with a block\'s Preview("<its name>") (inline-block skill).',
} as const;

/** A choice in a page's HTML: a kit choice, or a field the person fills. */
const HTML_CHOICE = /data-cawco-choice=|<(input|select|textarea)[^>]*\sname=/iu;

/** Check 3b: a page for picking that holds no choice (a Decision, a Setup, a kit choice), once built. */
const NO_CHOICE =
  'A page for picking holds a choice: a Decision or a Setup in its program, or a data-cawco-choice in its HTML. This one holds none. Mockups to pick between are one design: kind "component", does "judge", directions [{ name, line, html }], one each, with inline: true to ask it in your reply, drawn there with a block\'s Preview("<its name>") (inline-block skill).';

/** Check 5: a page for judging or picking that is a catalogue of desk captures. */
const capturesRefused = (n: number): string =>
  `${n} captures wider than ${DESK_CAPTURE_WIDTH}px on one page draw at a fraction of their size in the panel. Show one state at a time: the design graph of the real component (kind "component", does "judge").`;
/** A value as a JSON file a session reads. */
const jsonFile = (value: unknown): Buffer =>
  Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
/** A decision page's choice, as the kit marks it (`data-cawco-choice="<id>"`). */
const CHOICE_ATTRIBUTE = /\bdata-cawco-choice="([^"]+)"/gu;
/**
 * The artifact and question key `asked` names (`question_close`): a card's
 * link or `<page>#<card>` (`card:<id>`, handles.ts `cardNamed`), else an
 * artifact's link, name or handle (`judge`).
 */
const questionKeyOf = (asked: string): [artifact: string, key: string] => {
  const card = cardNamed(asked);
  return card ? [card.artifact, `card:${card.card}`] : [asked, "judge"];
};
/** Newest made first; one id before another at the same time, so a cursor stands between any two. */
const newestFirst = (a: ArtifactRow, b: ArtifactRow): number =>
  b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1);

/** Which part of the list a row is in: what sessions made, then their browser tabs, which ask nothing of anyone. */
const partOfList = (row: ArtifactRow): 0 | 1 =>
  row.kind === "browser" ? 1 : 0;

/** The list's order: by its part, newest made first in each. */
const inListOrder = (a: ArtifactRow, b: ArtifactRow): number =>
  partOfList(a) - partOfList(b) || newestFirst(a, b);

/** A cursor: the last row of a page, by its part of the list, when it was made and its id. */
const cursorOf = (row: ArtifactRow): string =>
  `${partOfList(row)}.${row.createdAt.getTime().toString(36)}.${row.id}`;

const CURSOR = /^([01])\.([0-9a-z]{1,12})\.([0-9a-f-]{36})$/u;
/**
 * The {@link LIST_PAGE} rows of `rows` (sorted {@link inListOrder}) after
 * `cursor`, and the cursor after them. Keyed on the last row shown, not a
 * count, so a page made or deleted meanwhile neither repeats nor skips one.
 */
const pageOf = (rows: ArtifactRow[], cursor: string | undefined) => {
  let from = 0;
  if (cursor !== undefined) {
    const parts = CURSOR.exec(cursor);
    if (!parts) {
      return problem(400, {
        code: "artifact-list-cursor",
        detail: artifactToolWords.notListCursor(cursor),
      });
    }
    const [, partText, atText, id] = parts;
    const part = Number(partText);
    const at = Number.parseInt(atText, 36);
    const after = rows.findIndex(
      (row) =>
        partOfList(row) > part ||
        (partOfList(row) === part &&
          (row.createdAt.getTime() < at ||
            (row.createdAt.getTime() === at && row.id < id)))
    );
    from = after === -1 ? rows.length : after;
  }
  const page = rows.slice(from, from + LIST_PAGE);
  const last = page.at(-1);
  const listed: { next: string | null; rows: ArtifactRow[] } = {
    next: last && from + LIST_PAGE < rows.length ? cursorOf(last) : null,
    rows: page,
  };
  return listed;
};
/** No view follows the session, so none could show the artifact. DESIGN.md's error formula. */
const NO_VIEW =
  "No open dashboard is showing this session. The artifact is in the session's panel and opens when one is.";

/** A view follows the session and none said it put the artifact on screen while it waited. */
const NOT_PUT_ON_SCREEN = artifactToolWords.notPutOnScreen;

/** A Not now's notice id (core `notNowId`): the artifact, and the raise it put away. */
const NOT_NOW = /^artifact-not-now:([0-9a-f-]{36}):(\d+)$/u;
const PAGE_HIDDEN = /<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/giu;
const PAGE_TAG = /<[^>]+>/gu;
const PAGE_ENTITY = /&(amp|lt|gt|quot|#39|apos|nbsp);/gu;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
  nbsp: " ",
};
const PAGE_SPACES = /\s+/gu;

/** The words a page's reader sees: its HTML less scripts, styles and tags, its common entities read. */
const pageText = (html: string): string =>
  html
    .replace(PAGE_HIDDEN, " ")
    .replace(PAGE_TAG, " ")
    .replace(PAGE_ENTITY, (_, name: string) => ENTITIES[name] ?? " ")
    .replace(PAGE_SPACES, " ")
    .trim();

/** A PNG's pixels, from its header's IHDR chunk; null when it is too short to say. */
const pngSize = (png: Uint8Array): { width: number; height: number } | null => {
  if (png.length < 24) {
    return null;
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
};

/** A thumbnail's most bytes in each scheme: the pane's capture of a page, as `previewPng` takes it. */
export const THUMBNAIL_BYTES = 3 * 1024 * 1024;

/** A sentence's closing stop and the space after it, taken off where a code in brackets goes before it. */
const TRAILING_STOPS = /[\s.]+$/u;

/** A promote from a session outside a project. DESIGN.md's error formula. */
const NO_PROJECT =
  "This session belongs to no project, so there is nowhere to promote to.";
/** `artifacts/<name>`, inside the project folder; refused for a name that would leave it, or that the folder refuses as a path. */
const promotedFolder = (name: string) => {
  const folder = `artifacts/${name}`;
  const path = ARTIFACT_NAME.test(name) ? folderPath(folder) : undefined;
  if (path instanceof ElysiaStatus || path !== folder) {
    return problem(400, {
      code: "artifact-promote-name",
      detail: `${JSON.stringify(name)} would not stay inside artifacts/: a name is lowercase letters, digits and dashes.`,
    });
  }
  return folder;
};

const TRAILING_DOT = /\.$/u;

/** A promote git refused, in DESIGN.md's error formula: what failed, and git's reason. */
const notCommitted = (name: string, refused: AnyProblem) =>
  problem(
    refused.status === 413 || refused.status === 409 ? refused.status : 503,
    {
      code: "artifact-promote-uncommitted",
      detail: `${name} could not be committed: ${refused.response.detail.replace(TRAILING_DOT, "")}.`,
    }
  );

/** A promoted file's text: JSON, two-space indented, ending on a newline, as a repository keeps it. */
const promotedJson = (value: unknown): string =>
  `${JSON.stringify(value, null, 2)}\n`;
/** A source common practice cites: a web link. */
const WEB_SOURCE = /^https:\/\/\S+$/u;
/** His answer as a session's list shows it: what he picked, joined, or his words (core session-questions.ts). */
const answerShown = (answer: Question["answer"]): SessionQuestion["answer"] =>
  answer
    ? {
        at: answer.at,
        by: answer.by,
        said:
          answer.by === "pick"
            ? (answer.options ?? []).join(", ")
            : answer.said,
      }
    : null;

/**
 * When the person last answered on a page: the newest entry whose last
 * writer was he (`by` "person" in artifact_changes), or that an agent
 * recorded from his own words (`record_pick`'s `from`). An agent's patch,
 * `settle` and any other hub write are not his. Null before any.
 */
const answeredAtOf = (
  state: Record<string, ChoiceEntry>,
  his: ReadonlySet<string>
): string | null =>
  Object.entries(state).reduce<string | null>(
    (latest, [key, entry]) =>
      (his.has(key) || entry.from) && (latest === null || entry.at > latest)
        ? entry.at
        : latest,
    null
  );

/** The words a page's `cawco.send(text)` sent with the person's last send; none when it sent none. */
const sentTextOf = (doc: Doc): string | null =>
  getMeta(doc, "sentText") ?? null;
/** Why two things `ask` asks of a frame are asked in two reads; null where one read answers them. */
const askedApart = ({ layout, measure, state }: PictureAsk): string | null => {
  if (measure && (state?.part !== undefined || state?.strip)) {
    return "A measurement draws no picture: read state.part and state.strip without measure.";
  }
  return layout && state?.strip
    ? "layout reads the frame at rest and state.strip its motion: ask them in two reads."
    : null;
};
/**
 * Why `row` can't be read as `ask` asks, or nothing: a state's link draws a
 * preview or a page, a frame is a component's, and the project's browser
 * has no page the hub can draw (`drawn`: a picture is asked).
 */
const pictureRefusal = (row: ArtifactRow, ask: PictureAsk, drawn: boolean) => {
  if (
    ask.link !== undefined &&
    !(row.kind === "preview" || row.kind === "page")
  ) {
    return problem(400, {
      code: "artifact-read-link-unfit",
      detail:
        row.kind === "component"
          ? `${row.name} is a design graph: its state is a frame, { story, interaction?, scheme?, width? }.`
          : `${row.name} is a ${row.kind}: a state's link draws a preview or a page.`,
    });
  }
  if (ask.layout && !(row.kind === "component" && ask.state)) {
    return problem(400, {
      code: "artifact-read-state-unfit",
      detail:
        row.kind === "component"
          ? "layout lays the alignment guides over one frame: name it, { id, layout: true, state: { story, interaction?, scheme?, width? } }."
          : `${row.name} is a ${row.kind}: layout reads a design graph's frame.`,
    });
  }
  if (ask.measure && row.kind !== "component") {
    return problem(400, {
      code: "artifact-read-state-unfit",
      detail: `${row.name} is a ${row.kind}. A measurement plays a story on a design graph's stage: read a design graph with { state: { story }, measure }.`,
    });
  }
  const apart = askedApart(ask);
  if (apart) {
    return problem(400, {
      code: "artifact-read-state-unfit",
      detail: apart,
    });
  }
  const unmeasurable = ask.measure ? measureAskRefusal(ask.measure) : null;
  if (unmeasurable) {
    return problem(400, {
      code: "artifact-read-state-shape",
      detail: unmeasurable,
    });
  }
  if (ask.state && row.kind !== "component") {
    return problem(400, {
      code: "artifact-read-state-unfit",
      detail: `${row.name} is a ${row.kind}: its state is the query or hash of the state's own link, like "?__state=pairing:asking".`,
    });
  }
  if (row.kind === "browser" && drawn) {
    return problem(409, {
      code: "artifact-browser-undrawn",
      detail: `${row.name} is the project's browser: the hub serves no page of it to draw, so it has no picture. Read it without png.`,
    });
  }
};
/**
 * How often a stage serving the person an artifact waiting on him (a
 * preview's server, a sheet's stage) is asked to stay up
 * ({@link Artifacts.keepWaitingUp}): a third of what sleeps it, so two asks
 * can fail before it does (agent stage.ts `IDLE_MS`, shortened the same way
 * in a probe's scratch fleet).
 */
const KEEP_UP_MS = Number(process.env.CAWCO_STAGE_IDLE_MS || STAGE_IDLE_MS) / 3;
/**
 * A step of a show that takes longer than this is said in the journal. Our
 * call: on a scratch fleet the open read 1-83 ms and the publish 0-3 ms, and
 * a live show spent 8.9 s outside its wait for a view, which the journal
 * named nowhere.
 */
const SLOW_SHOW_STEP_MS = 300;

/** How lately a design was worked on for the hub to build it before anyone opens it (design-backfill.ts). Our call: two weeks. */
const HELD_BUILT_MS = 14 * DAY_MS;

/**
 * How the hub tries again to send a page's answers no session took: one to
 * two minutes in all, our call. A session restarting is back by then; past
 * it, the page tells the person.
 */
const ANSWER_TRIES: BackoffPolicy = {
  firstMs: 5000,
  mostMs: 60_000,
  giveUp: { afterTries: 6 },
};
/**
 * Runs step `step` of a show of `artifact` in session `panel`'s panel, and
 * says it in the journal when it took longer than {@link SLOW_SHOW_STEP_MS},
 * with the step, the artifact and the time. `counts` leaves out an outcome
 * whose own answer says why it took long: a wait no view answered is the
 * known "no dashboard is showing this session", which the show answers.
 */
export const timedShowStep = async <T>(
  step: ShowStep,
  artifact: Pick<ArtifactRow, "id" | "kind" | "name">,
  panel: string | null,
  run: () => T | Promise<T>,
  counts: (value: T) => boolean = () => true
): Promise<T> => {
  const started = performance.now();
  const value = await run();
  const ms = Math.round(performance.now() - started);
  if (ms > SLOW_SHOW_STEP_MS && counts(value)) {
    console.warn(
      artifactToolWords.showStepSlow(labelOf(artifact), step, ms, panel)
    );
  }
  return value;
};
/**
 * One page Send in the journal: which route took it and which control the
 * sender named, then what it carried, or why it was refused. The owner,
 * after a Send no one could trace: "make every page send log one line
 * naming its route and control".
 */
const saySend = (
  row: ArtifactRow,
  body: SendBody,
  route: string,
  outcome: string
) =>
  console.log(
    artifactToolWords.pageSent(
      labelOf(row),
      body.control
        ? SEND_CONTROLS[body.control]
        : artifactToolWords.sendUnnamed,
      route,
      outcome
    )
  );
/** What a create answers beside its row: its stage, its folder's weight and what it left broken, each when it has one. */
const createdExtras = ({
  broken,
  stage,
  weight,
}: {
  broken: PageBroken | undefined;
  stage: StageState | undefined;
  weight: FolderWeight | undefined;
}) => ({
  ...(stage ? { stage: stageSaid(stage) } : {}),
  ...(weight ? { weight } : {}),
  ...(broken ? { broken } : {}),
});

export const createArtifacts = (deps: ArtifactServiceDeps) => {
  const { db, docs } = deps;
  const store = createPageStore(deps.root, deps.lifetime);
  const {
    above,
    beyond,
    deletable,
    embeds,
    holder,
    inItsSession,
    inPanelOf,
    inView,
    leftInProject,
    nameable,
    namedFor,
    namedIn,
    ofLine,
    own,
    panelHeld,
    panelRead,
    projectPage,
    readable,
    readsForOwner,
    revisable,
    sessionOf,
    sharesWith,
    showable,
    takes,
    viewable,
    viewed,
    whole,
  } = createAccess({
    db,
    deps,
    docs,
  });

  /**
   * The session a project's page, or a tree's preview its holder left,
   * moved from when another's create took it (placed): its panel lets it
   * go, closed when it showed it.
   */
  const letGo = (from: string | undefined, row: ArtifactRow): void => {
    if (from === undefined) {
      return;
    }
    if (deps.showing(from) === row.id) {
      deps.close(from);
      return;
    }
    deps.relist(from);
  };

  /** A project's page, the project's by its name and as long-lived as its source there (db/artifacts.ts `projectPage`). */
  const isProjectPage = (
    row: ArtifactRow
  ): row is ArtifactRow & { projectId: string } =>
    row.kind === "page" && row.projectId !== null && row.heldFor === null;

  /** Whether its session's panel shows `row` now. */
  const inPanel = (row: ArtifactRow): boolean =>
    row.instanceId !== null && deps.showing(row.instanceId) === row.id;

  /** Every view of `row`'s session's panel hears its artifacts again; none for a page no session holds. */
  const relistOf = (row: ArtifactRow): void => {
    if (row.instanceId !== null) {
      deps.relist(row.instanceId);
    }
  };

  /**
   * Each artifact's kept thumbnail (`<root>/<id>/thumbnail.json` beside its
   * PNGs), read from its file once and kept here as it changes.
   */
  const thumbnails = new Map<string, ArtifactThumbnail | null>();
  const keptThumbnail = (id: string): ArtifactThumbnail | null => {
    if (!thumbnails.has(id)) {
      let kept: ArtifactThumbnail | null = null;
      try {
        kept = store.thumbnailRecord(id);
      } catch {
        kept = null;
      }
      thumbnails.set(id, kept);
    }
    return thumbnails.get(id) ?? null;
  };
  /** Each canvas's picture's size, by the moment it was drawn. */
  const pictureSizes = new Map<
    string,
    { at: string; width: number; height: number }
  >();
  /**
   * `light` and `dark` kept as an artifact's thumbnail, the latest only; one
   * of them alone stands for both (`single`) until the other is kept.
   */
  const keepShot = (
    id: string,
    shot: { light: Uint8Array | null; dark: Uint8Array | null }
  ) => {
    const light = shot.light ?? shot.dark;
    const size = light ? pngSize(light) : null;
    if (!(light && size)) {
      return problem(422, {
        code: "artifact-thumbnail-empty",
        detail: "A thumbnail needs a picture.",
      });
    }
    const single = !(shot.light && shot.dark);
    store.keepThumbnail(id, "light", light);
    if (single || !shot.dark) {
      store.dropDark(id);
    } else {
      store.keepThumbnail(id, "dark", shot.dark);
    }
    const kept: ArtifactThumbnail = {
      at: new Date().toISOString(),
      single,
      ...size,
    };
    store.keepThumbnail(id, "json", JSON.stringify(kept));
    thumbnails.set(id, kept);
    return kept;
  };

  /** Each artifact's latest thumbnail draw asked here: a draw that ends after a newer one began keeps nothing. */
  const thumbnailDraws = new Map<string, number>();

  /**
   * Page `row`'s thumbnail drawn here in each of `schemes`: its first
   * screen, at the width the pane shows it at a desk ({@link PICTURE_VIEW}),
   * greeted in that scheme, in the hub machine's Chromium as artifact_read's
   * `png` draws it (`deps.picture`). Each scheme drawn is kept beside the
   * one kept already; the record answered, or the refusal of the first
   * scheme that could not be drawn.
   */
  const drawThumbnail = async (
    owner: InstanceRow,
    row: ArtifactRow,
    schemes: readonly ("light" | "dark")[]
  ) => {
    const draw = (thumbnailDraws.get(row.id) ?? 0) + 1;
    thumbnailDraws.set(row.id, draw);
    const drawn: { light: Uint8Array | null; dark: Uint8Array | null } = {
      light: null,
      dark: null,
    };
    for (const scheme of schemes) {
      const picture = await deps.picture(
        owner,
        row,
        { width: PICTURE_VIEW.width, scheme, screen: true },
        new AbortController().signal
      );
      if (picture instanceof ElysiaStatus) {
        return picture;
      }
      drawn[scheme] = Buffer.from(picture.png, "base64");
    }
    if (thumbnailDraws.get(row.id) !== draw) {
      return keptThumbnail(row.id);
    }
    const kept = (scheme: "light" | "dark") => {
      const record = keptThumbnail(row.id);
      if (!record || (record.single && scheme === "dark")) {
        return null;
      }
      try {
        return store.thumbnail(row.id, scheme);
      } catch {
        return null;
      }
    };
    return keepShot(row.id, {
      light: drawn.light ?? kept("light"),
      dark: drawn.dark ?? kept("dark"),
    });
  };

  /** {@link drawThumbnail} once the pane's own keep is answered: what it can't draw stays as the pane kept it. */
  const drawSoon = (
    owner: InstanceRow,
    row: ArtifactRow,
    schemes: readonly ("light" | "dark")[]
  ): void => {
    drawThumbnail(owner, row, schemes).catch((error: unknown) => {
      console.error(`[artifacts] ${row.name}'s thumbnail wasn't drawn`, error);
    });
  };

  /** A canvas's own picture, else the thumbnail a screen took. */
  const thumbnailOf = (row: ArtifactRow): ArtifactThumbnail | null => {
    if (row.kind !== "canvas") {
      return keptThumbnail(row.id);
    }
    const at = getMeta(docs.doc(row.id), "pictureAt");
    if (typeof at !== "string") {
      return null;
    }
    let size = pictureSizes.get(row.id);
    if (size?.at !== at) {
      const png = pictureBytes(row.id);
      const read = png ? pngSize(png) : null;
      if (!read) {
        return null;
      }
      size = { at, ...read };
      pictureSizes.set(row.id, size);
    }
    return { at, single: true, width: size.width, height: size.height };
  };

  /**
   * Whether it was sent since the session last changed it, by the person
   * or by the hub (`meta.sentBy`): the doc's `meta.sentAt` newer than its
   * `meta.revisedAt`, which every revision
   * and every new ask moves ({@link stampMeta}, {@link askNow}).
   */
  const sentOf = (row: ArtifactRow): boolean => {
    const meta = docMeta(docs.doc(row.id));
    const sentAt = meta.get("sentAt");
    const revisedAt = meta.get("revisedAt");
    return !!sentAt && (!revisedAt || sentAt > revisedAt);
  };

  /**
   * Whether `row` waits on the person now, read by what keeps the stage
   * serving it up for him (preview.ts `waitingStages`) and by what rests a
   * maker's item on him (`madeWaiting`): Needs you lists it (needs.ts
   * `needOf`, so an ask of an ended session waits on no one), or it is a
   * `try` its session put before him ({@link putBeforePerson}: not handed
   * up or held, its session neither ended nor moved on) that he hasn't sent
   * since its last revision ({@link sentOf}), the owner's rule of
   * 2026-11-04 that a preview he hasn't sent is still his to judge. One
   * with a question off his list while it is changed waits on him still: it
   * is back as the change ends (changing.ts). No
   * artifact holds its workspace: one opened after its workspace went
   * brings it back (workspaces.ts `revive`). What refuses a workspace's
   * archive or discard on purpose (`waitingOnPerson`).
   */
  const waitsOnPerson = (row: ArtifactRow): boolean => {
    if (
      (row.does === "try" && !sentOf(row) && putBeforePerson(row)) ||
      deps.changing.keysOn(row.id).size > 0
    ) {
      return true;
    }
    const kept = withMedia(row, factsOf(row));
    return (
      mayWait(row, kept) &&
      needOf(
        row,
        { ...kept, asked: askOf(row, kept) },
        sessionsOf(row, kept)
      ) !== null
    );
  };

  /**
   * Each decision page that may wait on the person, by the artifact each of
   * its Canvas and Preview pieces shows: in the version the panel stands at
   * and in a next version held for its parent to open. Only those are asked
   * whether they wait ({@link waitsOnPerson}), and every page's doc was read
   * for it, each minute, however long it had been answered. Read off the shown version alone, a page a
   * delegate rebuilt on new canvases showed none of them until its parent
   * opened the new version, so the delegate's workspace serving them
   * retired the moment its work was over, and the page the person was
   * reading said "its workspace is gone" (stage-notices, 2026-11-12).
   */
  const pagesShowing = (): Map<string, ArtifactRow[]> => {
    const shown = new Map<string, ArtifactRow[]>();
    for (const page of db.pagesMayWait()) {
      for (const id of piecesShown(page)) {
        shown.set(id, [...(shown.get(id) ?? []), page]);
      }
    }
    return shown;
  };

  /** Every artifact but a held next version, a few at a time by key and a turn of the loop between: what a start's sweeps read ({@link ArtifactsDb.walk}). */
  async function* everyArtifact(): AsyncGenerator<ArtifactRow> {
    let rows = db.walk(null);
    while (rows.length > 0) {
      yield* rows;
      await nextTurn();
      rows = db.walk(rows.at(-1)?.id ?? null);
    }
  }

  /** The artifacts decision page `page` shows as Canvas and Preview pieces, its held next version's among them ({@link pagesShowing}); none for any other row. */
  const piecesShown = (page: ArtifactRow): Set<string> => {
    if (page.kind !== "page") {
      return new Set();
    }
    const held = db.heldOf(page.id);
    return new Set([...mediaOf(page), ...(held ? mediaOf(held) : [])]);
  };
  const {
    keptUpAt,
    letGoMoved,
    letGoServer,
    makingFor,
    makingFrom,
    makingIn,
    previewSource,
    serveFirst,
    waitingStages,
    wakeAhead,
    warmPreviews,
  } = createPreviewKind({
    above,
    get actsNoMore() {
      return actsNoMore;
    },
    db,
    deps,
    holder,
    get mediaSeen() {
      return mediaSeen;
    },
    ofLine,
    get ownerFor() {
      return ownerFor;
    },
    pagesShowing,
    waitsOnPerson,
  });

  /**
   * The shape an embed of design graph `id` said at rest for the
   * stories a Preview names at the width it names (core `saidKey`), as
   * a decision page's Preview heard it, kept in the canvas's doc
   * (`meta.viewShapes`) with who drew it and the build it drew: the
   * page's media carries it from then on, so the next Preview of it in a
   * browser like it waits at that shape from its first paint. Changed only
   * when it differs. False for an artifact that is no design graph.
   */
  const keepSaidShape = (
    id: string,
    key: string,
    { built, by, h, w }: SaidShape
  ): boolean => {
    const row = db.get(id);
    if (row?.kind !== "component") {
      return false;
    }
    const meta = docMeta(docs.doc(id));
    const had = meta.get("viewShapes") ?? {};
    const said = { built, by, h, w };
    if (Bun.deepEquals(had[key], said)) {
      return true;
    }
    docs.transact(id, "hub", (doc) => {
      setMeta(doc, "viewShapes", { ...had, [key]: said });
    });
    return true;
  };

  /** A component's stage page on its origin (core `ArtifactSummary.stage`): its source's path, as its parked pick frames it. */
  const stageOf = (row: ArtifactRow): { stage?: string } =>
    row.kind === "component" && "path" in row.source && row.source.path
      ? { stage: row.source.path }
      : {};
  const summaryOf = (row: ArtifactRow): ArtifactSummary => {
    const pending = pendingFor(row);
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      title: row.title,
      does: row.does,
      ask: row.ask,
      sent: sentOf(row),
      waiting: pending !== null,
      pending,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      shownAt: row.shownAt?.toISOString() ?? null,
      madeBy: row.madeBy ?? row.instanceId,
      ...(isProjectPage(row) ? { project: row.projectId } : {}),
      promoted: getMeta(docs.doc(row.id), "promoted") ?? null,
      thumbnail: thumbnailOf(row),
      ...stageOf(row),
      ...stoodOn(
        row,
        row.madeBy ?? row.instanceId,
        getMeta(docs.doc(row.id), "step")
      ),
    };
  };

  /** The step of `session`'s plan `kept` still stands on, as an answer carries it: what `row` was stamped with as it was made or asked, while the plan has it. */
  const stoodOn = (
    row: ArtifactRow,
    session: string | null,
    kept: string | undefined
  ): { step?: string } => {
    const step =
      session === null || kept === undefined
        ? undefined
        : deps.stepAt(session, { artifact: row.id, over: true }, kept);
    return step === undefined ? {} : { step };
  };

  /**
   * The words on an artifact's page, for Files' search: a page's text (its
   * HTML less its scripts, styles and tags), a canvas's outline; a preview
   * or a component has none of its own. Read once per change of the row.
   */
  const wordsKept = new Map<string, { at: number; words: string }>();
  const wordsOnPage = (row: ArtifactRow): string => {
    const at = row.updatedAt.getTime();
    const kept = wordsKept.get(row.id);
    if (kept?.at === at) {
      return kept.words;
    }
    let words = "";
    if (row.kind === "page") {
      try {
        words = pageText(store.html(row.id));
      } catch {
        words = "";
      }
    } else if (row.kind === "canvas") {
      words = canvasOutline(
        canvasEntries(docs, row.id).map((entry) => entry.el)
      );
    }
    wordsKept.set(row.id, { at, words });
    return words;
  };

  /**
   * The question an agent's reply on a pin carries (`comment_reply`'s
   * `question`), read as `ask` takes it (ask-fields.ts) for its `asker`:
   * undefined for a reply that asks nothing, or why it can't be asked.
   */
  const replyQuestion = async (
    asker: InstanceRow | undefined,
    given: unknown
  ) => {
    if (given === undefined || !asker) {
      return;
    }
    const read = QUESTION_SHAPE.safeParse(given);
    if (!read.success) {
      return problem(422, {
        code: "artifact-shape",
        detail: `The reply's question doesn't read as ask takes it, so nothing was sent: ${z.prettifyError(read.error)}`,
      });
    }
    const question = questionInput(read.data);
    const unread = await deps.questionUnread(asker, question.questions);
    return unread
      ? problem(422, { code: "artifact-shape", detail: unread })
      : question;
  };

  /**
   * What an `artifact_read` of `id` reads: with no id, the session's
   * newest; one it made, else one it may read ({@link readable}). Its maker
   * reads what it changed: the next version held for its parent.
   */
  const readTarget = (instance: InstanceRow, asked: string | undefined) => {
    const id = asked === undefined ? undefined : whole(instance, asked);
    if (id instanceof ElysiaStatus) {
      return id;
    }
    const row =
      id === undefined
        ? db.ofInstance(instance.id)[0]
        : madeOrRead(instance, id);
    if (row instanceof ElysiaStatus) {
      return row;
    }
    if (!row) {
      return problem(404, {
        code: "artifact-none-made",
        detail: "This session has made no artifact yet.",
      });
    }
    return row.instanceId !== instance.id && row.madeBy === instance.id
      ? newestVersion(row)
      : row;
  };
  /** Artifact `id` (whole) as session `instance` reads it: one it made as it stands, else one it may read ({@link readable}). */
  const madeOrRead = (instance: InstanceRow, id: string) => {
    const handed = db.get(id);
    return handed?.madeBy === instance.id ? handed : readable(instance, id);
  };
  const {
    changedBy,
    handOver,
    handing,
    heldAnswer,
    heldId,
    holdNext,
    holdsChange,
    newestVersion,
    nextNewest,
    openNextFirst,
    promote,
  } = createVersions({
    db,
    deps,
    get discard() {
      return discard;
    },
    docs,
    holder,
    get letGoHeadless() {
      return letGoHeadless;
    },
    namedFor,
    parks: (row) => parkedOn(row).length > 0,
    get programOf() {
      return programOf;
    },
    sharesWith,
    get show() {
      return show;
    },
    store,
    get folderStamped() {
      return folderStamped;
    },
    get versionMoved() {
      return versionMoved;
    },
    get warmPreviews() {
      return warmPreviews;
    },
    get writeStage() {
      return writeStage;
    },
  });

  /** A decision page's program, for a whole read: a revision re-emits a statement of it. Nothing for any other artifact. */
  const programRead = (row: ArtifactRow): { program?: string } => {
    const program = programOf(row);
    return program === undefined ? {} : { program };
  };

  /**
   * THE ONE RULE OF WHOSE PANEL A CREATE PUTS AN ARTIFACT IN: the session
   * its maker reports to, unopened, for that session's own artifact_show
   * to put before the person ({@link ArtifactServiceDeps.artifactsTo}); its
   * maker's own when it reports to no one. A draft is the person's
   * composer canvas, a reading its maker's own, and one made for a block
   * of its maker's reply (`inline`) the Preview in that reply's: each stays
   * in its own session's. The owner's pick of
   * 2026-11-15 (page-route card): "A delegate's page goes to its
   * orchestrator, which passes on only what needs you."
   */
  const ownerFor = (maker: InstanceRow, input: ArtifactInput): InstanceRow =>
    (input.draft || input.reading || input.inline
      ? undefined
      : deps.artifactsTo(maker)) ?? maker;

  /** Whether `row` was made by a session other than `holderId` whose work item is live. */
  const makerWorks = (row: ArtifactRow, holderId: string): boolean => {
    const maker =
      row.madeBy && row.madeBy !== holderId
        ? deps.instance(row.madeBy)
        : undefined;
    return !!maker && deps.itemLive(maker);
  };

  /**
   * A create into another session's panel ({@link ownerFor}) that would
   * land on an artifact of that kind and name: refused when it is its
   * holder's own reading (`meta.reading`), or its maker is still at work
   * outside the holder's line, so two trees sharing one panel (a project's
   * Caw's) never write over each other's. It lands on one this maker made,
   * one made by any session that stands in the holder's line as the
   * creating session does (siblings writing to their parent's panel), at
   * work or ended ({@link sharesWith}: the later write wins, and the
   * earlier writer hears it on its next read, {@link movedSince}), one
   * whose maker acts no more ({@link actsNoMore}), or a project's page
   * (the project's by its name); a name is the artifact's identity in a
   * panel (schema.ts `artifacts_instance_name`). Landing on one its holder
   * opened, the change waits as its next version ({@link holdNext}), as
   * its own maker's would.
   */
  const nameTaken = ({ lands, maker, owner }: Making, input: ArtifactInput) => {
    if (lands || owner.id === maker.id) {
      return;
    }
    const found = namedFor(owner, input.kind, input.name);
    if (!found || found.madeBy === maker.id || isProjectPage(found)) {
      return;
    }
    const by = deps.instance(found.madeBy ?? owner.id);
    if (factsOf(found).reading) {
      return problem(409, {
        code: "artifact-name-taken",
        detail: artifactToolWords.nameReading(
          named(found),
          sessionNamed(found.madeBy ?? owner.id)
        ),
      });
    }
    const holders = deps.line(owner);
    if (
      !by ||
      actsNoMore(by) ||
      (holders.has(by.id) && holders.has(maker.id))
    ) {
      return;
    }
    return problem(409, {
      code: "artifact-name-taken",
      detail: artifactToolWords.nameTaken(named(found), sessionNamed(by.id)),
    });
  };

  /**
   * Whether session `instance` will never take a turn on what it holds:
   * it takes no input ({@link ArtifactServiceDeps.ended}), its work item
   * ended, or it is stranded.
   */
  const actsNoMore = (instance: InstanceRow): boolean =>
    deps.ended(instance) || deps.itemEnded(instance) || deps.stranded(instance);

  /**
   * The pins a `comment_read` answered, stamped heard as they were read
   * (core `pinHeard`), by its `reader`: what the person writes after it still goes out.
   */
  const readHeard = (
    id: string,
    answered: Pin[],
    at: string,
    reader: InstanceRow
  ) => {
    const owed = answered.filter(pinUnsent);
    if (owed.length === 0) {
      return;
    }
    docs.transact(id, "hub", (live) => {
      for (const pin of owed) {
        const now = readPin(live, pin.id);
        if (now) {
          stampHeard(live, now, pin, at, { to: sentToOf(reader.id) });
        }
      }
    });
  };

  /**
   * Pin `pinId` on an artifact the session reads, and that artifact: the
   * one rule `comment_read`, `comment_reply` and `comment_resolve` share
   * ({@link readable}), so a pin the session reads is one it answers.
   * Refused when none holds it.
   */
  const pinOf = (instance: InstanceRow, asked: string) => {
    // A pin's link names its artifact, which is read as any artifact named to a tool is.
    const artifact = pinArtifact(asked);
    if (artifact !== undefined) {
      const row = readable(instance, artifact);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const pin = pinAmong(asked, row, [
        ...readPins(docs.doc(row.id)).values(),
      ]);
      return pin
        ? { pin, row }
        : problem(404, {
            code: "artifact-pin-unknown",
            detail: artifactToolWords.pinNotOn(asked, row.name),
          });
    }
    const among = (rows: ArtifactRow[]) => {
      for (const row of rows) {
        const pin = pinAmong(asked, row, [
          ...readPins(docs.doc(row.id)).values(),
        ]);
        if (pin) {
          const read = readable(instance, row.id);
          return read instanceof ElysiaStatus ? read : { pin, row: read };
        }
      }
    };
    // What it was granted and its project's cold writers left is searched only when nothing nearer holds the pin.
    return (
      among(nameable(instance)) ??
      among(beyond(instance)) ??
      problem(404, {
        code: "artifact-pin-unknown",
        detail: artifactToolWords.noPin(asked),
      })
    );
  };

  /**
   * The one way an artifact goes: its live doc let go and every socket on it
   * ended, its row taken out (its log, and so its pins and comments, and a
   * panel's shown row with it: schema.ts's cascades), and its files (a
   * page's HTML, a picture). A promoted copy in the project's folder is the
   * project's and stays. A next version held for it goes first.
   */
  const discard = (row: ArtifactRow, by: string | null = null) => {
    const next = db.heldOf(row.id);
    if (next) {
      discard(next);
    }
    // A held version's cards are its artifact's, which stands.
    const page = row.heldFor === null ? pageCards(row.id, []) : undefined;
    // Its Canvases and Previews stay its pictures once it is gone (needs.ts).
    const media = mediaOf(row);
    keptAsMedia(row, media);
    letGoHeadless(row.id);
    docs.drop(row.id);
    tryNoMore(row.id);
    db.remove(row.id);
    deps.removed();
    // Its build goes with it, on the hub and on its machine (stage-builds.ts `remove`).
    if (row.kind === "component") {
      deps.removeBuild(row);
    }
    // A design's stage stops with the artifact whose folder holds it (core workspace-id.ts `designTreeId`); a held version of it serves from that folder too.
    const design = designOf(row);
    if (design && designArtifactOf(design.tree) === row.id) {
      deps.dropDesign(design.tree);
    }
    store.remove(row.id);
    if (page) {
      deps.decides.pageDeleted(page, by);
    }
    if (row.heldFor !== null) {
      versionMoved(row);
    }
  };

  /**
   * Folder preview `id` marked as one whose files can't be shown again,
   * `gone` its reason in the person's words (doc `meta.sourceGone`), or
   * that mark taken off (null): it leaves Needs you and stays in Files
   * (needs.ts).
   */
  const sourceSeen = (id: string, gone: string | null): void => {
    if (!db.get(id)) {
      return;
    }
    const meta = docMeta(docs.doc(id));
    const was = meta.get("sourceGone")?.why;
    if ((was ?? null) === gone) {
      return;
    }
    docs.transact(id, "hub", () => {
      if (gone === null) {
        meta.delete("sourceGone");
      } else {
        meta.set("sourceGone", { at: new Date().toISOString(), why: gone });
      }
    });
    deps.needsMoved();
    deps.previewsMoved([id]);
  };
  const folderMove = createFolderMove({
    db,
    lifetime: deps.lifetime,
    folderFiles: deps.folderFiles,
    gone: sourceSeen,
    keepPins: deps.keepPins,
    kept: (id) => store.hasFolder(id),
    machineHome: deps.machineHome,
    machineName: (machineId) => machineOf({ machineId }),
    write: (id, files) => {
      store.writeFolder(id, files);
      folderStamped(id);
      // Its files kept now: every surface showing it frames it.
      deps.previewsMoved([id]);
    },
  });

  /**
   * Artifact `row`'s version moved (a next version held, opened or let go,
   * or it was made again): every decision page of its holder's line or
   * its project that shows it as a Canvas or Preview piece hears it (doc
   * `meta.mediaAt`), and one open takes its media again in place,
   * its picks and notes kept (preview overlay/page.ts).
   */
  const versionMoved = (row: ArtifactRow): void => {
    versionsMoved([row]);
  };

  /**
   * {@link versionMoved} of every row of `rows`, the decision pages read
   * once for all of them: which artifacts each shows, and only for one
   * shown on some page its holder's line. A machine's register told every
   * artifact it serves (1,857 on buildpc), and each read every artifact of
   * its project and of its holder's line again: 5.3 s of one register on a
   * copy of the live database (2026-12-10).
   */
  const versionsMoved = (rows: readonly ArtifactRow[]): void => {
    if (rows.length === 0) {
      return;
    }
    const shownOn = new Map<string, ArtifactRow[]>();
    for (const page of db.pages()) {
      for (const id of new Set(mediaOf(page))) {
        shownOn.set(id, [...(shownOn.get(id) ?? []), page]);
      }
    }
    for (const id of new Set(rows.map((row) => row.heldFor ?? row.id))) {
      const showing = shownOn.get(id);
      if (showing) {
        mediaMoved(id, showing);
      }
    }
  };

  /**
   * Artifact `id` moved, told to each of `showing` (the decision pages
   * that show it) of its holder's line or its project ({@link versionsMoved}).
   */
  const mediaMoved = (id: string, showing: readonly ArtifactRow[]): void => {
    const artifact = db.get(id);
    if (!artifact) {
      return;
    }
    const writer = holder(artifact);
    const line = writer ? deps.line(writer) : new Set<string>();
    const pages = showing.filter(
      (page) =>
        (page.instanceId !== null && line.has(page.instanceId)) ||
        (artifact.projectId !== null && page.projectId === artifact.projectId)
    );
    if (pages.length === 0) {
      return;
    }
    // The version it stands at now, and whether it can be shown
    // (preview-unavailable.ts), so a move told twice is heard once.
    const now = newestVersion(artifact);
    const at = `${id}@${now.id}:${now.revision}:${serverSaid(now).server}:${JSON.stringify(deps.unavailable(now))}:${JSON.stringify(deps.builtMedia(now.id) ?? null)}`;
    for (const page of pages) {
      const meta = docMeta(docs.doc(page.id));
      if (meta.get("mediaAt") !== at) {
        docs.transact(page.id, "hub", () => meta.set("mediaAt", at));
      }
    }
  };
  const {
    answeredHere,
    createdPage,
    decisionsOf,
    keepPublishedSources,
    keptAsMedia,
    markChanges,
    markRevision,
    markedLinks,
    pageChanged,
    pageChanges,
    pageHashOf,
    pageNow,
    programOf,
    programRevised,
    writePage,
  } = createPageKind({
    get answersHad() {
      return answersHad;
    },
    get brokenBy() {
      return brokenBy;
    },
    get cardLinks() {
      return cardLinks;
    },
    get choicesAsked() {
      return choicesAsked;
    },
    db,
    deps,
    docs,
    holder,
    holdsChange,
    get mediaBuilt() {
      return mediaBuilt;
    },
    get mediaHeld() {
      return mediaHeld;
    },
    namedFor,
    get read() {
      return read;
    },
    get routedOn() {
      return routedOn;
    },
    get stampMeta() {
      return stampMeta;
    },
    store,
    warmPreviews,
    whole,
  });

  const {
    canvasFile,
    canvasNow,
    createCanvas,
    createDraft,
    letGoHeadless,
    updateCanvas,
  } = createCanvasKind({
    get askedOf() {
      return askedOf;
    },
    db,
    deps,
    discard,
    docs,
    handOver,
    handing,
    heldId,
    holdNext,
    markRevision,
    markedLinks,
    openNextFirst,
    get openedOf() {
      return openedOf;
    },
    get personChangedAfter() {
      return personChangedAfter;
    },
    get pictureOf() {
      return pictureOf;
    },
    get readTo() {
      return readTo;
    },
    get stampMeta() {
      return stampMeta;
    },
  });

  /**
   * A made page's files written for `row`: one made again under its name
   * is its next revision, and what that changed is marked
   * ({@link markChanges}).
   */
  const writeMade = async (
    row: ArtifactRow,
    html: string,
    program: BuiltProgram | undefined
  ): Promise<ChangedItem[]> => {
    const was = await store.revision(row.id);
    const placed = await writePage(row.id, html, program);
    return was
      ? markChanges(row, pageChanges(row.id, was, { html, placed, program }))
      : [];
  };

  /** A create's answer with the artifact's link, which the agent names it by. */
  const linked = (made: Created): Created => ({
    ...made,
    link: artifactLink(made.id, made.title),
  });

  /** A decision page's cards' links, by id: what the agent names each by. */
  const cardLinks = (
    id: string,
    cards: readonly DecisionCard[]
  ): Record<string, string> =>
    Object.fromEntries(
      cards.map((card) => [card.id, decisionLink(id, card.id, card.question)])
    );

  /**
   * The artifacts a program's Canvas and Preview pieces name, each one the
   * panel owner may draw ({@link embeds}) of the kind it shows: refused,
   * every reason at once, when one is not.
   */
  const mediaHeld = (owner: InstanceRow, program: BuiltProgram) => {
    const problems = program.read.artifacts.flatMap(({ component, id }) => {
      const held = db.get(id);
      const kinds: ArtifactKind[] =
        component === "Canvas" ? ["canvas"] : ["page", "preview", "component"];
      if (!(held && embeds(owner, held))) {
        return [artifactToolWords.noMediaArtifact(component, id)];
      }
      return kinds.includes(held.kind)
        ? []
        : [
            `${component}("${id}") is ${named(held)}: a ${component} shows ${component === "Canvas" ? "a canvas" : "a page, a preview or a sheet"}.`,
          ];
    });
    if (problems.length > 0) {
      return problem(422, {
        code: "artifact-media-unfit",
        detail:
          problems.length === 1
            ? (problems[0] ?? "")
            : `The program has ${problems.length} problems:\n- ${problems.join("\n- ")}`,
      });
    }
  };

  /**
   * What `piece` of a page draws of design `row`: the stories a decision
   * page's Preview names (none: every one), or each drawing a kept block's
   * shows, as the block showed it (core block-stills.ts `designDrawings`),
   * with the args its direction sets.
   */
  const drawnBy = (
    { frame, stories = [] }: ProgramRead["artifacts"][number],
    row: ArtifactRow
  ): { args?: ParkedDirection["args"]; stories: string[] }[] => {
    const stage = sheetOf(row) && "path" in row.source && row.source.path;
    if (frame === undefined || !stage) {
      return [{ stories }];
    }
    return designDrawings(stage, row.title, frame).drawings.map((drawing) => ({
      args: drawing.args,
      stories: [drawnStory(drawing, deps.builtMedia(row.id))],
    }));
  };

  /**
   * Why a page of `read` can't show a design its Previews name from that
   * design's build, once each one's build is held or failed and the stories
   * they name are read (unbuilt.ts `shownBuilt`): refused, every reason at once. Undefined when it can.
   */
  const mediaBuilt = async ({ artifacts }: Pick<ProgramRead, "artifacts">) => {
    // Each Preview its own: one that names no story shows every one of its design's.
    const designs = artifacts.flatMap((piece) => {
      const shown = db.get(piece.id);
      const row = shown && newestVersion(shown);
      return row?.kind === "component"
        ? drawnBy(piece, row).map(({ stories }) => ({ row, stories }))
        : [];
    });
    const problems = await unbuilt.shownBuilt(designs);
    return problems.length > 0
      ? problem(422, {
          code: "artifact-media-unbuilt",
          detail: problems.join("\n"),
        })
      : undefined;
  };

  /** Why `row`'s pick can't go to the composer, which draws a design from its build alone, once that is known; undefined when it can. */
  const composerUnbuilt = async (row: ArtifactRow) => {
    const standing = await unbuilt.asQuick(row);
    return standing.built
      ? undefined
      : problem(409, {
          code: "artifact-pick-unbuilt",
          detail: artifactToolWords.mediaUnbuilt(named(row), standing.why),
        });
  };

  /**
   * Why artifact `row` can't be put before the person yet for a design it
   * shows with no build (a page made before pages waited on them, a design
   * whose build failed), once that is known; null when it can. A page alone:
   * a design's own hand-over waits itself ({@link unbuilt}).
   */
  const pageUnbuilt = async (row: ArtifactRow): Promise<string | null> => {
    const program = programOf(row);
    const refused =
      program === undefined ? undefined : await mediaBuilt(readKept(program));
    return refused ? refused.response.detail : null;
  };

  /**
   * Artifact `id` as decision page `page` draws it now, at its newest
   * version ({@link newestVersion}): one its session may draw
   * ({@link embeds}), as {@link mediaHeld} let it in; a project's page
   * whose session is gone, another such page. Undefined once the hub no
   * longer holds it.
   */
  const mediaSeen = (
    page: ArtifactRow,
    id: string
  ): ArtifactRow | undefined => {
    const shown = db.get(id);
    const owner = holder(page);
    if (!shown) {
      return undefined;
    }
    const seen = owner
      ? embeds(owner, shown)
      : page.instanceId === null && shown.instanceId === null;
    return seen ? newestVersion(shown) : undefined;
  };

  /** What media say of the server `row` is served by; nothing for one no port serves. */
  const serverSaid = (row: ArtifactRow): { server?: ServerBack } =>
    "port" in row.source ? { server: serverBackOf(row.source) } : {};

  /** What page `page`'s media say of the artifact `piece` shows; null once the page may show it no longer ({@link mediaSeen}). */
  const pieceServed = (
    page: ArtifactRow,
    { frame, id }: ProgramRead["artifacts"][number]
  ): ServedMedia | null => {
    const row = mediaSeen(page, id);
    if (!row) {
      return null;
    }
    const served = {
      id: row.id,
      kind: row.kind,
      revision: row.revision,
      ...serverSaid(row),
    };
    return row.kind === "component"
      ? {
          ...served,
          shapes: shapesOf(row),
          build: deps.builtMedia(row.id),
          ...(frame === undefined ? {} : { asks: row.ask || row.title }),
        }
      : served;
  };

  /**
   * The pieces of `pieces` page `page` may draw in itself, each with the
   * stories it draws ({@link drawnBy}): all but a drawing whose direction
   * sets args, which stands in a frame, its story's read at rest being of it
   * without them.
   */
  const barePieces = (
    page: ArtifactRow,
    pieces: ProgramRead["artifacts"]
  ): { id: string; stories: string[] }[] =>
    pieces.flatMap((piece) => {
      const row = mediaSeen(page, piece.id);
      return row?.kind === "component"
        ? drawnBy(piece, row)
            .filter(({ args }) => !args)
            .map(({ stories }) => ({ id: piece.id, stories }))
        : [];
    });

  /**
   * Writes the doc's meta for the artifact as the hub keeps it: what the
   * person does there and its ask, which every open view's head reads, and
   * when the session last changed it (`revisedAt`), which a Send answers.
   * A page that asks choices (a decision page: a program's, or a kit page's
   * `[data-cawco-choice]`) carries its own Send at its foot, `ownSend`: the
   * panel's head stands none for it (the owner's pick, "Only the page's own
   * Send").
   */
  const stampMeta = (row: ArtifactRow, given: string | null) => {
    const ownSend = row.kind === "page" && choicesAsked(row).length > 0;
    const hash = given ?? componentHash(row);
    docs.transact(row.id, "hub", (doc) => {
      const meta = docMeta(doc);
      meta.set("ownSend", ownSend);
      meta.set("kind", row.kind);
      meta.set("name", row.name);
      meta.set("does", row.does);
      meta.set("ask", row.ask);
      meta.set("title", row.title);
      meta.set("revision", row.revision);
      meta.set("revisedAt", new Date().toISOString());
      if (hash !== null) {
        meta.set("pageHash", hash);
      }
    });
  };
  /** The designs that wait for their build before anyone is handed them (unbuilt.ts). */
  const unbuilt = createUnbuilt({
    db,
    deps,
    docs,
    handOver,
    holder,
    marked: (id) => marked(id),
  });
  const {
    argDialsRefused,
    askVerify,
    comparedStill,
    componentHash,
    componentWritten,
    createDesign,
    createSheet,
    readSheet,
    shapesOf,
    tellTune,
    traceTune,
    updateDesign,
    writeSheet,
    writeStage,
  } = createComponentKind({
    get askedOf() {
      return askedOf;
    },
    db,
    deps,
    discard,
    docs,
    handOver,
    heldId,
    holder,
    inPanel,
    get marked() {
      return marked;
    },
    onceBuilt: unbuilt.onceBuilt,
    get openedOf() {
      return openedOf;
    },
    openNextFirst,
    get read() {
      return read;
    },
    relistOf,
    stampMeta,
    store,
  });
  /**
   * A doc that says a stage runs, or failed, which its machine doesn't hold
   * (machine-stages.ts) says it sleeps: its next open starts it again as it
   * does a sleeping one (agent stage.ts `wakeSource`). `doc` is `row`'s, as
   * its reader holds it.
   */
  const stageSettled = (row: ArtifactRow, doc: Doc): void => {
    const ref = stageRefOf(row);
    const last = getMeta(doc, "stage");
    if (!(ref && last) || last.status === "asleep" || deps.stageHeld(ref)) {
      return;
    }
    const { message: _over, ...kept } = last;
    writeStage(row, {
      ...kept,
      status: "asleep",
      errors: [],
      at: new Date().toISOString(),
    });
  };

  /** A new ask in the doc, as a revision is: every open view's head morphs to it, and a Send before it is answered. */
  const askNow = (id: string, ask: string) => {
    docs.transact(id, "hub", (doc) => {
      const meta = docMeta(doc);
      meta.set("ask", ask);
      meta.set("revisedAt", new Date().toISOString());
    });
  };

  /**
   * The seq a read of `row` that returned the keys of its state `returned`
   * names counts as its session's read through (needs.ts `readThrough`).
   */
  const readTo = (
    row: ArtifactRow,
    state: Record<string, ChoiceEntry>,
    returned: (key: string) => boolean
  ): number =>
    readThrough(
      row,
      db.changes(row.id, { after: heardSeq(row), by: "person" }),
      state,
      returned
    );

  /**
   * An error design `row`'s build threw as it was drawn (story-errors.ts):
   * kept with it (`meta.faults`) and owed to its agent, told once the burst
   * is quiet as its stage's errors are; one kept already that no session has
   * heard is offered again. One met in a build the hub no longer holds is
   * let go.
   */
  const storyFault = (row: ArtifactRow, report: PageFaultReport): void => {
    const { build, fault } = report;
    if (
      build === undefined ||
      heldBuild(row.id)?.built.key !== build ||
      !storyThrew(fault)
    ) {
      return;
    }
    const kept = buildFaultsWith(
      getMeta(docs.doc(row.id), "faults"),
      build,
      row.revision,
      fault
    );
    if (kept) {
      docs.transact(row.id, "hub", (doc) => {
        setMeta(doc, "faults", kept);
      });
    }
    if (errorsOwed(row, docs.doc(row.id)).length > 0) {
      marked(row.id);
    }
  };

  /** What a browser met drawing `row` at its revision now (`meta.faults`, {@link pageFault}), a design's in the build held; nothing when it met nothing. */
  const faultsOf = (
    row: ArtifactRow,
    doc: Doc
  ): Pick<ArtifactRead, "faults" | "faultsDropped"> => {
    const had = getMeta(doc, "faults");
    const kept =
      row.kind === "component" ? (heldFaults(row.id, had) ?? undefined) : had;
    const at = kept?.build === undefined ? row.revision : kept.revision;
    const faults = faultsAt(kept, at);
    const dropped = faultsDroppedAt(kept, at);
    return faults.length > 0
      ? { faults, ...(dropped > 0 ? { faultsDropped: dropped } : {}) }
      : {};
  };

  /** A served preview's server as a read says it: as its doc keeps it, or, its machine away or paused or its workspace gone for good, why it can't be reached, as the doc's last word is none of now. */
  const serverRead = (
    row: ArtifactRow,
    doc: Doc
  ): Pick<ArtifactRead, "stage" | "unreached"> => {
    const last = servedOf(row) ? getMeta(doc, "stage") : undefined;
    if (!last) {
      return {};
    }
    const away = deps.unavailable(row);
    return away?.why
      ? { unreached: { down: away.down, why: away.why } }
      : { stage: stageSaid(last) };
  };
  /**
   * A page or preview as the session reads it, which counts as its read
   * when `ownersRead`: its owner's. A maker's read leaves the owner's unread.
   * It counts only for what it shows: a read `since` a seq shows only what
   * changed after, so an answer of the person's the session hadn't had
   * before it stays unread (needs.ts `readThrough`).
   */
  const read = (
    row: ArtifactRow,
    since?: number,
    ownersRead = true
  ): ArtifactRead => {
    const doc = docs.doc(row.id);
    const state = stateOf(doc);
    const meta = metaOf(doc);
    const sentText = sentTextOf(doc);
    const current = meta.pageHash ?? newestHash(state);
    const changed =
      since === undefined
        ? null
        : new Set(db.changes(row.id, { after: since }).map(({ key }) => key));
    if (ownersRead) {
      db.update(row.id, {
        readSeq: readTo(row, state, (key) => !changed || changed.has(key)),
      });
      untakenRead(row.id);
    }
    const keys = Object.keys(state).filter(
      (key) => !changed || changed.has(key)
    );
    const removed = changed
      ? [...changed].filter((key) => !(key in state))
      : [];
    // Every card the page asks, with or without `since`: a read since a
    // seq is the changed state, never a page whose cards are gone, which
    // listed every pick as a loose value (the owner's read of a program
    // page: no "Choices", its note under "set beside them").
    return {
      ...decisionsOf(row, state, current),
      id: row.id,
      kind: row.kind,
      name: row.name,
      title: row.title,
      revision: row.revision,
      pageHash: meta.pageHash,
      sentAt: meta.sentAt,
      ...(meta.sentBy ? { sentBy: meta.sentBy } : {}),
      answeredAt: answeredAtOf(
        state,
        new Set(db.changes(row.id, { by: "person" }).map(({ key }) => key))
      ),
      seq: row.seq,
      state: Object.fromEntries(
        keys.map((key) => [
          key,
          {
            ...state[key],
            // Kept before notes were trimmed where they are written.
            note: noteText(state[key].note),
            ...(current && state[key].pageHash !== current
              ? { earlierRevision: true as const }
              : {}),
          },
        ])
      ),
      ...(removed.length > 0 ? { removed } : {}),
      ...(sentText ? { sentText } : {}),
      ...("workspace" in row.source && row.source.workspace
        ? { workspace: row.source.workspace }
        : {}),
      ...serverRead(row, doc),
      ...faultsOf(row, doc),
    };
  };

  /**
   * The agent's closes of a page's cards (`question_close`), by card id:
   * a card taken or withdrawn asks no one, a member in Decision rules
   * included.
   */
  const cardCloses = (doc: Doc): Record<string, QuestionClose> =>
    Object.fromEntries(
      Object.entries(closesOf(doc)).flatMap(([key, close]) =>
        key.startsWith(CARD_KEY) ? [[key.slice(CARD_KEY.length), close]] : []
      )
    );

  /** Page `artifactId`'s cards, those of `cards` still open apart; undefined when it is gone or asks none. */
  const pageCards = (artifactId: string, cards: readonly string[]) => {
    const row = db.get(artifactId);
    const program = row ? programOf(row) : undefined;
    if (!(row && program !== undefined)) {
      return;
    }
    const all = readKept(program).cards;
    const doc = docs.doc(row.id);
    const state = stateOf(doc);
    const closes = cardCloses(doc);
    return {
      row,
      all,
      closes,
      state,
      cards: all.filter(
        (card) =>
          cards.includes(card.id) &&
          !closes[card.id] &&
          !pickMade(card, state[card.id])
      ),
    };
  };

  /**
   * The refusal of an agent's pick on `card` of page `row`, which a session
   * withdrew (`question_close`): it asks no one, and the withdrawal is what
   * its record shows. Read with no await before the pick is written, so none
   * lands behind it. `words`: when the person said what the pick rests on;
   * said after the withdrawal, they are him taking the card up again.
   */
  const withdrawnRefusal = (
    row: ArtifactRow,
    card: DecisionCard,
    words?: Date
  ) => {
    const close = cardCloses(docs.doc(row.id))[card.id];
    return close?.as === "withdrawn" && !(words && words > new Date(close.at))
      ? problem(410, {
          code: "artifact-card-withdrawn",
          detail: decidesWords.withdrawnAlready(card.question, close.why),
        })
      : undefined;
  };

  /**
   * Each of `cards` (of all `all` on artifact `id`), routed by Decision rules
   * and said as a line ({@link ArtifactServiceDeps.decides}). A reading's
   * cards (`meta.reading`) are its maker's own: none is routed, so none
   * reaches a member's session or anyone's queue.
   */
  const routedOn = async (
    asker: InstanceRow,
    id: string,
    cards: DecisionCard[],
    all: DecisionCard[]
  ) => {
    const row = db.get(id);
    const none: Record<string, string> = {};
    if (!row) {
      return none;
    }
    const doc = docs.doc(id);
    if (getMeta(doc, "reading") === true) {
      return none;
    }
    return await deps.decides.routed(asker, row, {
      all,
      cards,
      closes: cardCloses(doc),
      state: stateOf(doc),
    });
  };

  /** What a create answers of a decision page's cards' routes ({@link routedOn}); nothing when none is said. */
  const routesOf = async (
    asker: InstanceRow,
    id: string,
    program: BuiltProgram | undefined
  ) => {
    const none: Pick<Created, "routes"> = {};
    if (!program) {
      return none;
    }
    const { cards } = program.read;
    const routes = await routedOn(asker, id, cards, cards);
    if (routes instanceof ElysiaStatus) {
      return routes;
    }
    return Object.keys(routes).length > 0 ? { routes } : none;
  };

  /**
   * Card `asked.card` of decision page `page` and its option
   * `asked.option`, as `settle` names them; refused in words when the page
   * asks no such card or the card offers no such option. A held next
   * version is settled on its artifact.
   */
  const cardToSettle = (
    instance: InstanceRow,
    page: string,
    asked: { card: string; option: string }
  ) => {
    const found = readable(instance, page);
    if (found instanceof ElysiaStatus) {
      const gone = artifactNamed(page, () =>
        deps.decides.gonePages().map((id) => ({ id, kind: "page", name: "" }))
      );
      return typeof gone === "string"
        ? problem(404, {
            code: "artifact-settle-card-unknown",
            detail: decidesWords.settlePageDeleted,
          })
        : found;
    }
    const row = found.heldFor ? (db.get(found.heldFor) ?? found) : found;
    const program = programOf(row);
    if (program === undefined) {
      return problem(409, {
        code: "artifact-settle-no-cards",
        detail: `${named(row)} asks no decision cards: settle takes a decision page's card.`,
      });
    }
    const { cards } = readKept(program);
    const card = cards.find((one) => one.id === asked.card);
    if (!card) {
      return problem(404, {
        code: "artifact-settle-card-unknown",
        detail: `${row.name} asks no card “${asked.card}”. Its cards: ${cards.map((one) => one.id).join(", ") || "none"}.`,
      });
    }
    const option = card.options.find((one) => one.id === asked.option);
    if (!option) {
      return problem(422, {
        code: "artifact-settle-option-unknown",
        detail: `“${asked.option}” is not an option of ${card.id}. Its options: ${card.options.map((one) => one.id).join(", ")}.`,
      });
    }
    return { row, card, option };
  };

  /**
   * A pick the hub writes on card `card` of page `id` for the person, with
   * its record (`settle`'s `settled`, `record_pick`'s `from`): the same
   * `state` entry his own pick is, his note and value kept, written as one
   * transaction. Why it does not fit the bridge's bounds, and nothing
   * written, else undefined.
   */
  const pickWritten = (
    id: string,
    card: string,
    pick: { options: string[] } & ({ from: PickFrom } | { settled: SettledBy })
  ): string | undefined => {
    const doc = docs.doc(id);
    const before = stateOf(doc)[card];
    const entry: ChoiceEntry = {
      note: before?.note ?? null,
      value: before?.value ?? null,
      pageHash: metaOf(doc).pageHash ?? before?.pageHash ?? "0".repeat(64),
      at: new Date().toISOString(),
      ...pick,
    };
    const misfit = choiceEntryProblem(card, entry);
    if (misfit) {
      return `${misfit} Nothing was changed.`;
    }
    docs.transact(id, "agent", (live) => live.getMap("state").set(card, entry));
  };

  /** Card `card`'s options `asked` names, in order (`record_pick`); refused in words when one is not its, one is named twice, or a card of one option is given more. */
  const citedOptions = (card: DecisionCard, asked: readonly string[]) => {
    const unknown = asked.find(
      (id) => !card.options.some((option) => option.id === id)
    );
    if (unknown !== undefined) {
      return problem(422, {
        code: "artifact-settle-option-unknown",
        detail: `“${unknown}” is not an option of ${card.id}. Its options: ${card.options.map((one) => one.id).join(", ")}.`,
      });
    }
    if (new Set(asked).size !== asked.length) {
      return problem(422, {
        code: "artifact-cite-option-twice",
        detail: artifactToolWords.citeOptionTwice,
      });
    }
    if (!card.multiple && asked.length > 1) {
      return problem(422, {
        code: "artifact-cite-one-option",
        detail: artifactToolWords.citeOneOption(card.id),
      });
    }
    return asked.flatMap((id) =>
      card.options.filter((option) => option.id === id)
    );
  };

  /**
   * The person's words `asked` cites for a card of page `row`
   * (`record_pick`): his pin on that page, by id or handle, its thread's
   * entries he wrote joined; or a message he sent (cite.ts `citedSaid`: a
   * find hit's ref, or the message's id) to a session of the page's
   * project, or with no project, to the citing session or the page's
   * own. Refused in words when it names none of his.
   */
  const citedWords = (
    instance: InstanceRow,
    row: ArtifactRow,
    asked: { message?: string; pin?: string; quote: string }
  ) => {
    if ((asked.pin === undefined) === (asked.message === undefined)) {
      return problem(422, {
        code: "artifact-cite-one-source",
        detail: artifactToolWords.citeOneSource,
      });
    }
    if (asked.pin !== undefined) {
      const pin = pinAmong(asked.pin, row, [
        ...readPins(docs.doc(row.id)).values(),
      ]);
      if (!pin) {
        return problem(404, {
          code: "artifact-cite-no-pin",
          detail: artifactToolWords.citeNoPin(asked.pin, row.name),
        });
      }
      const his = pin.thread.filter((entry) => entry.by === "person");
      return {
        source: "pin" as const,
        id: pin.id,
        at: his.map((entry) => new Date(entry.at)).at(-1),
        text: his.map((entry) => entry.text).join("\n\n"),
      };
    }
    const ref = asked.message ?? "";
    const said = citedSaid(ref, asked.quote, deps.personSaidBy);
    if (said === "unquoted") {
      return problem(422, {
        code: "artifact-cite-quote-missing",
        detail: artifactToolWords.citeQuoteMissing("message"),
      });
    }
    if (said === "unsaid") {
      return problem(404, {
        code: "artifact-cite-no-message",
        detail: artifactToolWords.citeNoMessage(ref),
      });
    }
    const to = deps.instance(said.instanceId);
    const inPlace = row.projectId
      ? to?.projectId === row.projectId
      : said.instanceId === instance.id || said.instanceId === row.instanceId;
    if (!inPlace) {
      return problem(403, {
        code: "artifact-cite-other-project",
        detail: artifactToolWords.citeOtherProject(ref),
      });
    }
    return {
      source: "message" as const,
      id: said.uuid,
      at: said.acceptedAt,
      text: said.text,
    };
  };

  /**
   * What a pick `record_pick` records came from ({@link citedWords}), its
   * quote trimmed and signed by the citing session; refused in words when
   * `card` was withdrawn after he said them ({@link withdrawnRefusal}), or
   * the quote does not stand in his words.
   */
  const citedFrom = (
    instance: InstanceRow,
    row: ArtifactRow,
    card: DecisionCard,
    asked: { message?: string; pin?: string; quote: string }
  ) => {
    const said = citedWords(instance, row, asked);
    if (said instanceof ElysiaStatus) {
      return said;
    }
    const withdrawn = withdrawnRefusal(row, card, said.at);
    if (withdrawn) {
      return withdrawn;
    }
    if (!quoteIn(asked.quote, said.text)) {
      return problem(422, {
        code: "artifact-cite-quote-missing",
        detail: artifactToolWords.citeQuoteMissing(said.source),
      });
    }
    const quote = asked.quote.trim();
    const from: PickFrom =
      said.source === "pin"
        ? { pin: said.id, quote, session: instance.id }
        : { message: said.id, quote, session: instance.id };
    return from;
  };

  /** What a create answers of a decision page: its decisions, and the components it dropped. */
  const programAnswer = (
    id: string,
    program: BuiltProgram | undefined
  ): Pick<Created, "cards" | "decisions" | "dropped"> => {
    if (!program) {
      return {};
    }
    return {
      decisions: program.read.cards.map((card) => card.id),
      cards: cardLinks(id, program.read.cards),
      ...(program.dropped.length > 0 ? { dropped: program.dropped } : {}),
    };
  };

  /**
   * The cards among `cards` that page `id` does not ask now whose key in its
   * `state` holds a pick an agent wrote (its last change not the person's)
   * with neither `settle`'s record nor `record_pick`'s: written as a plain
   * choice of an HTML page, or beside the cards, and so a pick the person
   * never made, which the card would open holding. Each card's pick enters
   * only by his own act, settle or his cited words.
   */
  const agentPicked = (
    id: string,
    state: Record<string, ChoiceEntry>,
    cards: readonly DecisionCard[]
  ): string[] => {
    const row = db.get(id);
    const program = row ? programOf(row) : undefined;
    const asked = new Set(
      program === undefined
        ? []
        : readKept(program).cards.map((card) => card.id)
    );
    const byAgent = new Set(
      db.changes(id, { by: "agent" }).map((change) => change.key)
    );
    return cards
      .filter((card) => {
        const entry = state[card.id];
        return (
          !asked.has(card.id) &&
          byAgent.has(card.id) &&
          entry !== undefined &&
          entry.options.length > 0 &&
          !entry.settled &&
          !entry.from
        );
      })
      .map((card) => card.id);
  };

  /**
   * What decision page `name` drawn with `cards` leaves broken, for its
   * writer: the person's picks (artifact `id`'s state, none for a new page)
   * on a decision or option it no longer has, and in a project the `after`s
   * naming no decision and the decisions it lacks that other pages come
   * after. Undefined when nothing is. Refused when a card it adds names a
   * key holding a pick an agent wrote ({@link agentPicked}).
   */
  const brokenBy = async (
    page: { id: string | undefined; name: string; projectId: string | null },
    cards: DecisionCard[]
  ) => {
    const state = page.id ? stateOf(docs.doc(page.id)) : {};
    const forged = page.id ? agentPicked(page.id, state, cards) : [];
    if (forged.length > 0) {
      return problem(422, {
        code: "program-ids-unfit",
        detail: artifactToolWords.cardsHoldAgentPicks(forged),
      });
    }
    const has = (id: string) => cards.some((card) => card.id === id);
    const picked = Object.entries(state)
      .filter(([key, entry]) => !has(key) && (entry.options ?? []).length > 0)
      .map(([key]) => key);
    const options = Object.fromEntries(
      cards.flatMap((card) => {
        const { gone } = pickOf(card, state[card.id]);
        return gone.length > 0 ? [[card.id, gone] as const] : [];
      })
    );
    const links = page.projectId
      ? await deps.afterLinks(page.projectId, page.name, cards)
      : { unlinked: [], dependents: {} };
    if (links instanceof ElysiaStatus) {
      return links;
    }
    const after = Object.fromEntries(
      Object.entries(links.dependents).filter(([id]) => !has(id))
    );
    const broken: PageBroken = {
      ...(picked.length > 0 ? { picked } : {}),
      ...(Object.keys(options).length > 0 ? { options } : {}),
      ...(Object.keys(after).length > 0 ? { after } : {}),
      ...(links.unlinked.length > 0 ? { unlinked: links.unlinked } : {}),
    };
    return Object.keys(broken).length > 0 ? broken : undefined;
  };

  /*
   * A view's word that it has an artifact on screen. Each show publishes a
   * fresh revision and waits for a view to say it loaded that revision; a
   * word that came before the wait began (a fast page) is kept here for it,
   * by artifact, until a show of its revision takes it or a show of a newer
   * revision of that artifact begins.
   */
  const heard = new Map<string, ShownAck>();
  /** Each show waiting, by artifact and revision: its view's words go to it. */
  const waiting = new Map<
    string,
    { alive: () => void; answer: (ack: ShownAck) => void }
  >();
  const shownKey = (id: string, revision: string) => `${id}:${revision}`;

  /**
   * The first view's word on `revision` of artifact `id`, waited on while a
   * view that follows `panel`'s session takes it in (each `taking` word,
   * `taking`, is its sign of life) and let go a quiet
   * spell after the last, failing with `Unanswered`; "dead" when no view
   * follows `panel` or once the last lets it go. A word heard already is
   * taken as it starts, before anything else runs.
   */
  const shownBy = Effect.fnUntraced(function* (
    id: string,
    revision: string,
    panel: string
  ): Effect.fn.Return<ShownAck, Unanswered> {
    const early = heard.get(id);
    heard.delete(id);
    if (early?.revision === revision) {
      return early;
    }
    const key = shownKey(id, revision);
    return yield* boundedWhileLive<ShownAck, never, never>((alive) =>
      Effect.callback<ShownAck, Gone>((resume) => {
        const waiter = {
          alive,
          answer: (ack: ShownAck) => {
            waiting.delete(key);
            resume(Effect.succeed(ack));
          },
        };
        const gone = () =>
          resume(
            Effect.fail(new Gone({ what: "the last view of its session" }))
          );
        // No view follows the session: none can put it on screen.
        if (!deps.followed(panel)) {
          gone();
          return;
        }
        waiting.set(key, waiter);
        const stop = deps.unfollowed(panel, gone);
        // Let go unanswered: a later show's wait on the key stays.
        return Effect.sync(() => {
          stop();
          if (waiting.get(key) === waiter) {
            waiting.delete(key);
          }
        });
      })
    );
  });

  /**
   * What is known of `revision` of artifact `id` on the person's screen:
   * {@link shownBy}'s word, else the page's own. Only a view that follows
   * the session answers for its panel; one that frames the artifact
   * elsewhere (the Decisions tab, its own tab) follows none, and its page,
   * joined to the artifact's doc and shown, says it. None when nothing does.
   */
  const onScreen = (id: string, revision: string, panel: string) =>
    shownBy(id, revision, panel).pipe(
      Effect.option,
      Effect.map((answered): Option.Option<Pick<ShownAck, "error" | "ok">> =>
        Option.isNone(answered) && docs.onScreen(id)
          ? Option.some({ ok: true })
          : answered
      )
    );

  /** Why a view could not load the artifact, in DESIGN.md's error formula: what failed, and why. */
  const notLoaded = (row: Placed, failure: ShownFailure): string => {
    const { source } = row;
    const machine = machineOf(row);
    const subject =
      "port" in source
        ? artifactToolWords.serverOnPort(
            source.port,
            source.workspace && workspaceIdKindOf(source.workspace) !== "place"
              ? `in workspace ${shortId(source.workspace)}`
              : `on ${machine}`
          )
        : `${named(row)[0]?.toUpperCase()}${named(row).slice(1)}`;
    switch (failure) {
      case "server":
        return artifactToolWords.notListening(subject);
      case "workspace":
        return `${subject} did not answer: the workspace isn't running.`;
      case "machine":
        return `${subject} did not answer: ${machine} isn't answering the hub.`;
      case "hub":
        return `${subject} did not answer: the hub's preview server couldn't reach the hub.`;
      case "reach":
        return `${subject} did not answer: ${machine} couldn't open the way to it.`;
      case "closed":
        return `${subject} did not show: the panel was closed or showed something else first.`;
      case "gone":
        return artifactToolWords.workspaceGone(subject);
      case "error":
        return artifactToolWords.pageErrored(subject);
      case "crashed":
        return artifactToolWords.pageCrashed(subject);
      case "page":
        break;
    }
    return `${subject} answered, but not with a page the panel can show.`;
  };
  const machineOf = (row: Pick<ArtifactRow, "machineId">): string => {
    const machine = deps
      .machines()
      .find((one) => one.machineId === row.machineId);
    return machine ? machineLabel(machine.hostname) : "its machine";
  };

  /**
   * Where the person goes to artifact `row`, a project's setup page, at
   * `card` when one is named (core `setupLanding`), and why no panel opened
   * it: its project's board while the project is not set up, its Decisions
   * tab at the page once it is. Null for any other artifact, which opens in
   * a panel.
   */
  const landingOf = (
    row: ArtifactRow,
    card: string | null
  ): { href: string; why: string } | null => {
    const project = boardOf(row);
    if (!project) {
      return null;
    }
    const setUp = deps.setUp(project);
    return {
      href: setupLanding(project, setUp, card),
      why: setUp ? artifactToolWords.onDecisions : artifactToolWords.onBoard,
    };
  };

  /** An open that published nothing, as its show answers it: `passed` failed at nothing, the panel having gone on to a newer show, so the artifact stands as made; any other stop did not start. */
  const notPublished = (why: string, stop: OpenPassed | OpenStop) =>
    stop.kind === "passed"
      ? ({ opened: false, started: true, why, passed: true } as const)
      : ({ opened: false, started: false, why, stop } as const);

  /**
   * Publishes the artifact to session `panel`'s panel (its own session's
   * unless named) and waits for a view to have it on screen; `started` is
   * false when its server could not even be started, and nothing was
   * published. Only its own session's show marks it opened (handed, shown
   * at): another session of the tree showing it changes nothing of it.
   * `again`: an update's re-show, the same show ({@link ArtifactServiceDeps.open}).
   */
  const show = async (
    row: ArtifactRow,
    panel = row.instanceId,
    card: string | null = null,
    again = false
  ): Promise<
    | { opened: true; started: true }
    | {
        opened: false;
        started: true;
        why: string;
        href?: string;
        passed?: true;
      }
    | { opened: false; started: false; why: string; stop: OpenStop }
  > => {
    const landing = landingOf(row, card);
    if (landing) {
      return { opened: false, started: true, ...landing };
    }
    const published = await timedShowStep("open", row, panel, () =>
      deps.open(row, panel, again)
    );
    if (!published.ok) {
      return notPublished(published.error, published.stop);
    }
    const owns = panel === row.instanceId;
    const meta = docMeta(docs.doc(row.id));
    if (owns && meta.get("handed") === true) {
      docs.transact(row.id, "hub", () => meta.delete("handed"));
    }
    const shown = await timedShowStep(
      "shown wait",
      row,
      panel,
      () =>
        deps.lifetime.run(onScreen(row.id, published.revision, panel ?? "")),
      Option.isSome
    );
    if (Option.isNone(shown)) {
      // Not known yet, not failed: it is in the panel. Said as it stands:
      // no view follows the session, or one does and drew nothing of it.
      return {
        opened: false,
        why: deps.followed(panel ?? "") ? NOT_PUT_ON_SCREEN : NO_VIEW,
        started: true,
      };
    }
    const ack = shown.value;
    if (!ack.ok) {
      return {
        opened: false,
        why: notLoaded(row, ack.error ?? "page"),
        started: true,
      };
    }
    if (owns) {
      db.update(row.id, { shownAt: new Date() });
    }
    return { opened: true, started: true };
  };
  /** A show's answer, as the tools and the panel's Show give it. */
  const openedOf = (shown: Opened): Opened => {
    if (shown.opened) {
      return { opened: true };
    }
    return {
      opened: false,
      why: shown.why,
      ...(shown.href ? { href: shown.href } : {}),
      ...(shown.passed ? { passed: true } : {}),
    };
  };

  /*
   * A canvas (Projects spec §5.10, D24–D25). Its `deliveredSeq` is the seq
   * the session last read it through (a canvas delivers no picks; `readCanvas`):
   * what "changed since your last read" and "changed under you" are measured from.
   */

  /** The canvas's latest picture as base64; null until a screen drew one. */
  const pictureOf = (id: string): string | null =>
    pictureBytes(id)?.toString("base64") ?? null;

  /** The artifact's latest picture's bytes: a canvas's, or a page's from its last send; null when it has none. */
  const pictureBytes = (id: string): Buffer | null => {
    try {
      return store.picture(id);
    } catch {
      return null;
    }
  };

  /**
   * An artifact's latest picture, light where it keeps two: a canvas's own;
   * a page's or preview's kept thumbnail, else its ink picture; null when it
   * has none.
   */
  const latestPicture = (row: ArtifactRow): Buffer | null => {
    if (row.kind !== "canvas" && keptThumbnail(row.id)) {
      try {
        return store.thumbnail(row.id, "light");
      } catch {
        // Its file went since it was kept: its ink picture, when it has one.
      }
    }
    return pictureBytes(row.id);
  };
  const {
    askAgain,
    bursts,
    coming,
    delivering,
    errorsSendMoved,
    held,
    marked,
    personMarked,
    retry,
    resumeOwed,
  } = createMarks({
    get addressOf() {
      return addressOf;
    },
    db,
    deps,
    docs,
    holder,
    get notSent() {
      return notSent;
    },
    get sendAnswered() {
      return sendAnswered;
    },
    questionsUnder: (row, pins) => questionsUnder(row, pins),
    store,
    takenBy: (outcome) => takenBy(outcome),
  });

  /** Session `id` as a send it heard, or a reply it wrote, is stamped with it (core held-sends.ts). */
  const sentToOf = (id: string): SentTo => {
    const session = deps.instance(id);
    return { id, name: session ? boardTitle(session) : shortId(id) };
  };

  /** What came of a send that went, as it is stamped: the session that heard it, or its project holding it. */
  const takenBy = (came: { by: string } | { held: unknown }): SendTaken =>
    "by" in came ? { to: sentToOf(came.by) } : { held: true };

  /**
   * What a Send carries of an artifact's doc: every pick since the last
   * Send, and the note; a page holding a project's Setup carries the Setup
   * whole, every time, as drawn and as the person changed it: Caw's draft
   * is in its program, not its picks, so a Setup the person left as he
   * drew it holds no pick at all. The person's marks are not its to carry:
   * they go by themselves ({@link marked}). Refused when it would carry
   * nothing.
   */
  const sendOwes = (
    doc: Doc,
    state: Record<string, ChoiceEntry>,
    setup: SetupDrawn | null,
    body: SendBody
  ) => {
    const { sentAt } = metaOf(doc);
    const picked =
      setup !== null ||
      Object.values(state).some((entry) => !sentAt || entry.at > sentAt);
    const note = body.text?.trim() || null;
    if (!(picked || note)) {
      // Agents and the API hear it as the 409 it is; the page's own Send
      // reads it as sent (page-posts.ts `artifactSend`), since what he asked for
      // already holds.
      return problem(409, {
        code: "artifact-nothing-new",
        detail: "Nothing new to send: every pick here has gone to the session.",
      });
    }
    return { picked, note };
  };

  /** Page `id`'s Send stamped now, `by` whom and with `note`; `taken`: by which session, or held on its project for one (core held-sends.ts); null when it told no one. */
  const stampSent = (
    id: string,
    by: SentBy,
    note: string | null,
    taken: SendTaken | null
  ): void => {
    const at = new Date().toISOString();
    docs.transact(id, "hub", (live) => {
      const meta = docMeta(live);
      meta.set("sentAt", at);
      meta.set("sentBy", by);
      meta.set("sentText", note);
      meta.delete("notSent");
      if (taken && "held" in taken) {
        meta.set("sentWaited", true);
      } else {
        meta.delete("sentWaited");
      }
      if (taken && "to" in taken) {
        meta.set("sentTo", taken.to);
      } else {
        meta.delete("sentTo");
      }
      // His Send is a look at everything on this revision: every change and every answer. The hub's is none.
      const changes = by === "person" ? meta.get("changes") : undefined;
      if (changes) {
        seeChanges(
          live,
          changes.revision,
          changes.items.map((item) => item.anchor)
        );
      }
      for (const pin of by === "person" ? readPins(live).values() : []) {
        if (newAnswer(pin)) {
          seePin(live, pin.id, at);
        }
      }
    });
  };

  /**
   * A Send of artifact `row`'s picks and note, heard by `to`: what it owes
   * ({@link sendOwes}, refused when nothing), applied (`sending`: a
   * decision page decided, a setup page's Setup applied), then heard
   * (`signal`), the page's Send time stamped. Every Send of a page comes
   * here: its own and the panel's ({@link send}), and the Decisions tab's
   * and the board's Set up (`sendPage`), whether its session stands or has
   * ended. Answers the session that heard it, or why its project holds it
   * (core held-sends.ts), said on the page until a session has it. The hub's
   * own Send of answers its session already read (`tell` false) settles the
   * page the same way and tells no one: `sentBy` "hub" keeps that it settled.
   */
  const sendInTurn = async (
    row: ArtifactRow,
    body: SendBody,
    route: string,
    to: PageHearer,
    by: SentBy,
    tell: boolean
  ) => {
    const doc = docs.doc(row.id);
    const state = stateOf(doc);
    const program = programOf(row);
    const setup = program === undefined ? null : readKept(program).setup;
    const owes = sendOwes(doc, state, setup, body);
    if (owes instanceof ElysiaStatus) {
      saySend(
        row,
        body,
        route,
        artifactToolWords.sendRefused(owes.response.detail)
      );
      return owes;
    }
    const { picked, note } = owes;
    const { sentAt } = metaOf(doc);
    saySend(
      row,
      body,
      route,
      tell
        ? artifactToolWords.sendCarried(
            unsentChoices(state, metaOf(doc).sentAt),
            note !== null
          )
        : artifactToolWords.sendSettled
    );
    const unsent = picked
      ? await deps.sending(to, row, {
          state,
          sentAt,
          revisedAt: getMeta(doc, "revisedAt") ?? null,
          setup,
        })
      : undefined;
    if (unsent) {
      return unsent;
    }
    const came = tell
      ? await deps.signal(to, row, {
          notes: (since) => notesOf(row, since),
          since: row.deliveredSeq,
        })
      : null;
    if (came instanceof ElysiaStatus) {
      return came;
    }
    stampSent(row.id, by, note, came && takenBy(came));
    db.update(row.id, { deliveredSeq: stillThere(db.get(row.id), row.id).seq });
    tryNoMore(row.id);
    // What it answered leaves Needs you, and with it the writer's plan (core `planWaitsOf`).
    deps.needsMoved();
    return came;
  };

  /** What the person wrote on artifact `row`'s questions after seq `since`, as its Send says it (notes-said.ts). */
  const notesOf = (row: ArtifactRow, since: number): NotesSaid => {
    const asked = new Map(
      choicesAsked(row).map(({ card, id }) => [id, card?.question])
    );
    return notesSaid(
      stateOf(docs.doc(row.id)),
      db.changes(row.id, { after: since, by: "person" }).map(({ key }) => key),
      (key) => {
        const question = asked.get(key);
        return question ? `“${question}” (${key})` : key;
      }
    );
  };

  const pageSends = makeKeyedLock();
  /** A page's Send ({@link sendInTurn}), one at a time for each page: one that waited while another went finds nothing new, so no answer goes twice. */
  const sendPage = (
    row: ArtifactRow,
    body: SendBody,
    route: string,
    to: PageHearer,
    by: SentBy = "person",
    tell = true
  ) =>
    pageSends.run(row.id, () =>
      sendInTurn(stillThere(db.get(row.id), row.id), body, route, to, by, tell)
    );

  /**
   * A delivery no one took, said on each pin it carried (core `Pin.notSent`):
   * the pin says why, wherever it is shown, and offers Try again until a
   * delivery carries it (marks.ts `stampDelivered` clears it).
   */
  const notSent = (id: string, owed: Pin[], why: string) => {
    if (owed.length === 0) {
      return;
    }
    const at = new Date().toISOString();
    docs.transact(id, "hub", (live) => {
      for (const pin of owed) {
        const now = readPin(live, pin.id);
        if (now) {
          writeDelivery(live, pin.id, {
            heard: now.heard,
            sentAt: now.sentAt,
            sentTo: now.sentTo,
            waitedAt: now.waitedAt,
            notSent: { at, why },
          });
        }
      }
    });
  };

  /** Where the person marked artifact `id`: the page's address the page last said, else the last delivery's, else its own route. */
  const addressOf = (id: string, doc: Doc): string =>
    held.url(id) ?? getMeta(doc, "sentUrl") ?? routeOf(id);

  /** What `artifacts/<name>/` holds for the artifact now, by file name. */
  const promotedFiles = (
    instance: InstanceRow,
    row: ArtifactRow,
    at: string
  ): Partial<Record<PromotedFile, string | Uint8Array>> => {
    const doc = docs.doc(row.id);
    const files: Partial<Record<PromotedFile, string | Uint8Array>> = {
      "artifact.json": promotedJson({
        kind: row.kind,
        name: row.name,
        title: row.title,
        id: row.id,
        promotedAt: at,
        session: instance.id,
      }),
      "pins.json": promotedJson(Object.fromEntries(readPins(doc))),
      "ink.json": promotedJson(doc.getMap("ink").toJSON()),
    };
    if (row.kind === "page") {
      files["index.html"] = store.htmlBytes(row.id);
      files["state.json"] = promotedJson(stateOf(doc));
    } else if (row.kind === "canvas") {
      const { file, outline } = canvasFile(row.id);
      files["canvas.excalidraw"] = promotedJson(file);
      files["outline.md"] = outline ? `${outline}\n` : "";
    } else {
      files["preview.json"] = promotedJson({
        ...row.source,
        machine: machineOf(row),
      });
    }
    const picture = pictureBytes(row.id);
    if (picture) {
      files["picture.png"] = picture;
    }
    return files;
  };

  /** The elements the person changed after `since` that the canvas still holds. */
  const personChangedAfter = (
    row: ArtifactRow,
    since: number,
    present: Set<string>
  ): string[] =>
    db
      .changes(row.id, { after: since, by: "person" })
      .map(({ key }) => key)
      .filter((id) => present.has(id));

  /**
   * Whether a built page or a weighed folder holds what its `does` promises
   * (checks 3b and 5): a page for picking holds a choice, and a page or
   * folder for judging or picking is no catalogue of desk captures.
   */
  const deliversItsAsk = async (
    input: Pick<ArtifactInput, "does">,
    made: {
      html: string | null;
      program: BuiltProgram | undefined;
      weight: FolderWeight | undefined;
    }
  ) => {
    const { html, program, weight } = made;
    if (input.does === "pick") {
      // A project's setup page holds its Setup alone, Caw's questions going
      // through `ask` (the project-setup skill): the Setup is its choice.
      const holds = program
        ? program.read.cards.length > 0 || program.read.setup !== null
        : HTML_CHOICE.test(html ?? "");
      if (!holds) {
        return problem(400, {
          code: "artifact-pick-no-choice",
          detail: NO_CHOICE,
        });
      }
    }
    if (!(input.does === "judge" || input.does === "pick")) {
      return;
    }
    const captures =
      html !== null && !program
        ? await deskCaptures(html, dataUrlBytes)
        : (weight?.captures ?? 0);
    if (captures > DESK_CAPTURES_PER_PAGE) {
      return problem(400, {
        code: "artifact-desk-captures",
        detail: capturesRefused(captures),
      });
    }
  };

  /**
   * Checks 1 to 4b, before anything is built or started: a create says what
   * the person does there, in their words, on a kind that can deliver it.
   * The person's own composer canvas (`draft`) asks them nothing.
   */
  const asksFirst = (input: ArtifactInput) => {
    if (input.draft) {
      return;
    }
    const asked = askedOf(input);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    const { does, ask, title } = asked;
    const misfit =
      titleProblem(title, input.name) ??
      askProblem(ask) ??
      doesProblem(input, does);
    if (misfit) {
      return problem(400, { code: "artifact-ask-unfit", detail: misfit });
    }
  };

  /** What a create names the person does there, its ask and its title, as its row keeps them; refused with the tool's shape when it names any not. */
  const askedOf = (
    input: Pick<ArtifactInput, "does" | "ask" | "title" | "pick">
  ) => {
    if (
      input.does === undefined ||
      input.ask === undefined ||
      input.title === undefined
    ) {
      return problem(422, {
        code: "artifact-create-shape",
        detail: CREATE_SHAPE,
      });
    }
    const asked: {
      ask: string;
      does: ArtifactDoes;
      pick: ArtifactPick | null;
      title: string;
    } = {
      does: input.does,
      ask: input.ask,
      // `none` is the design's own (its spec's), said beside its directions.
      pick: input.pick === "none" ? null : (input.pick ?? null),
      title: input.title.trim(),
    };
    return asked;
  };

  /** A canvas (or the composer's draft) and a sheet are each made their own way; a page or preview is null here, made by `create` itself. */
  const madeOwnWay = (making: Making, input: ArtifactInput) => {
    if (input.kind === "canvas") {
      return input.draft
        ? Promise.resolve(createDraft(making.owner, input))
        : createCanvas(making, input);
    }
    if (input.kind !== "component") {
      return null;
    }
    return pagesAsked(input)
      ? createDesign(making, input)
      : createSheet(making, input);
  };

  /**
   * A decision page's choices: its program's decisions with their cards,
   * or the choice ids its HTML declares; empty for any other page.
   */
  const choicesAsked = (
    row: ArtifactRow
  ): { card?: DecisionCard; id: string }[] => {
    if (row.kind !== "page") {
      return [];
    }
    const program = programOf(row);
    if (program !== undefined) {
      return readKept(program).cards.map((card) => ({ id: card.id, card }));
    }
    let html: string;
    try {
      html = store.html(row.id);
    } catch {
      return [];
    }
    return [
      ...new Set([...html.matchAll(CHOICE_ATTRIBUTE)].map((match) => match[1])),
    ].map((id) => ({ id }));
  };

  /** Artifact `id` made `owner`'s: a new holder, which can take what none before it did. */
  const takenOver = (id: string, owner: string): ArtifactRow => {
    const row = stillThere(db.update(id, { instanceId: owner }), id);
    marked(id);
    return row;
  };
  /**
   * A page or preview put in the owner's panel: the one of that kind and
   * name it has, its source moved and its revision with it, or a new one;
   * the maker becomes its maker either way. A maker's re-create of one the
   * parent's panel shows goes to its next version (`held`,
   * {@link holdNext}). Answers it, and what was there.
   */
  const placed = (
    { lands, owner, maker }: Making,
    input: Pick<
      ArtifactInput,
      "kind" | "name" | "does" | "ask" | "title" | "pick"
    >,
    at: { machineId: string | null; source: PreviewSource }
  ) => {
    const asked = askedOf(input);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    const now = new Date();
    // Read again: opening its held version first (openNextFirst) moved it.
    const found = lands
      ? db.get(lands.id)
      : namedFor(owner, input.kind, input.name);
    // The project's page another session wrote, one whose session is gone,
    // or a tree's preview whose holder acts no more (lands): made again
    // here, it is this panel's, its doc and picks kept.
    const moved = found && found.instanceId !== owner.id;
    const before = moved ? takenOver(found.id, owner.id) : found;
    const movedFrom = moved ? (found.instanceId ?? undefined) : undefined;
    if (before) {
      const holding = holdNext(maker, before);
      const target = holding?.next ?? before;
      db.resource(target.id, at);
      const row = stillThere(
        db.update(target.id, {
          ...asked,
          madeBy: maker.id,
          revision: target.revision + 1,
          updatedAt: now,
        }),
        target.id
      );
      // Made again where it stands: a held one is told once it is written (heldOver).
      if (!holding) {
        versionMoved(row);
      }
      const remade: Placement = {
        before,
        holding,
        movedFrom,
        row,
        was: holding?.fresh ? undefined : target,
      };
      return remade;
    }
    const row = db.create({
      id: crypto.randomUUID(),
      instanceId: owner.id,
      madeBy: maker.id,
      heldFor: null,
      projectId: owner.projectId ?? null,
      kind: input.kind,
      name: input.name,
      ...asked,
      ...at,
      revision: 1,
      seq: 0,
      deliveredSeq: 0,
      readSeq: 0,
      openedRevision: null,
      createdAt: now,
      updatedAt: now,
      shownAt: null,
    });
    const made: Placement = { before, holding: null, row, was: undefined };
    return made;
  };

  /**
   * Folder preview `id`'s files as they stand now told to every page of it
   * open: its doc's `folderKey` set to their key (page-store.ts
   * `folderKey`), and each open page that joined its doc loads again when
   * it moves (preview overlay/page.ts `filesMoved`): a panel's, an artifact
   * tab's, and one opened alone at its `artifact_browse` address. A decision
   * page's Preview of it loads again from its revision (service
   * `versionMoved`).
   */
  const folderStamped = (id: string): void => {
    deps.lifetime.fork(
      "telling a folder preview's pages its files moved",
      Effect.tryPromise(() =>
        store.folderKey(id).then((key) => {
          if (key !== null && getMeta(docs.doc(id), "folderKey") !== key) {
            docs.transact(id, "hub", (doc) =>
              docMeta(doc).set("folderKey", key)
            );
          }
        })
      )
    );
  };

  /**
   * Folder preview `row`'s files written where the hub serves them, in
   * place (preview-folder.ts), and every open page of it told
   * ({@link folderStamped}). A held next version's are its own, under its
   * own id: they reach the artifact's pages when it is opened (versions.ts
   * `promote`).
   */
  const folderWritten = (
    row: ArtifactRow,
    files: readonly DesignFile[]
  ): void => {
    store.writeFolder(row.id, files);
    folderStamped(row.id);
  };

  /**
   * A create's server started in its author's workspace or place, the one
   * the person is served live ({@link serveFirst}), a held next version
   * opened first ({@link openNextFirst}), then its row placed on its source
   * ({@link placed}) and a folder preview's files written where the hub
   * serves them ({@link folderWritten}); its workspace held from the
   * create's start until the row names it ({@link makingFrom}), as a
   * retirement in between would end its source under the create. A refusal
   * before the row is placed touches nothing the person is served.
   */
  const servedAndPlaced = async (
    making: Making,
    input: ArtifactInput,
    at: {
      folder: readonly DesignFile[] | undefined;
      machineId: string | null;
      source: PreviewSource;
    }
  ) => {
    const madeFrom = makingFrom(at.source);
    try {
      const authors = await serveFirst(at.source);
      if (authors instanceof ElysiaStatus) {
        return authors;
      }
      const unopened = await openNextFirst(making, input.kind, input.name);
      if (unopened) {
        return unopened;
      }
      const placement = placed(making, input, {
        machineId: at.machineId,
        source: at.source,
      });
      if (placement instanceof ElysiaStatus) {
        return placement;
      }
      if (at.folder) {
        folderWritten(placement.row, at.folder);
      }
      const served: { placement: Placement; stage: StageState | undefined } = {
        stage: authors,
        placement,
      };
      return served;
    } finally {
      madeFrom();
    }
  };

  /**
   * A create's placement let go, as if it was never made: a row it made (a
   * new artifact, a fresh next version) discarded, its served server with
   * it; one it made again put back as it was, its machine and source
   * through their one write, so the preview of its origin follows it back
   * and the server it moved to is let go (server.ts `onSourceMoved`).
   */
  const unplace = ({
    before,
    holding,
    movedFrom,
    row,
    was,
  }: Placement): void => {
    if (before && movedFrom !== undefined) {
      db.update(before.id, { instanceId: movedFrom });
    }
    if (!was) {
      discard(row);
      return;
    }
    db.resource(row.id, { machineId: was.machineId, source: was.source });
    const back = stillThere(
      db.update(row.id, {
        madeBy: was.madeBy,
        ask: was.ask,
        title: was.title,
        does: was.does,
        revision: was.revision,
        updatedAt: was.updatedAt,
      }),
      row.id
    );
    if (!holding) {
      versionMoved(back);
    }
  };

  /**
   * A preview handed to a parent, loaded first on its own origin as the
   * parent will open it (server.ts `reachable`): no panel loads it to say
   * it failed, so one with a hop down, or whose page answers an error
   * status (a render that throws answers 500), is refused here with the
   * status and the error's first line, its placement let go
   * ({@link unplace}), and it never reaches the parent. A page its server
   * is still making goes up as it does to a panel. Nothing for a page
   * artifact, nor a folder preview, whose files the hub holds and whose
   * start page its create found among them (preview-folder.ts
   * `folderProblem`).
   */
  const answersFirst = async (placement: Placement) => {
    const { row } = placement;
    if (!(row.kind === "preview" && row.machineId && "port" in row.source)) {
      return;
    }
    const down = await deps.reachable(row);
    if (!down) {
      return;
    }
    unplace(placement);
    // The why is a code before the sentence's stop (DESIGN.md Voice, the
    // error formula: "nixbox stopped answering (timeout)."); `show` says
    // the `notLoaded` sentence alone.
    const failed = notLoaded(row, down.failure);
    const said = down.why
      ? `${failed.replace(TRAILING_STOPS, "")} (${down.why.replace(TRAILING_STOPS, "")}).`
      : failed;
    return stopProblem(
      down.stop,
      "artifact-unanswered-unhanded",
      `${said} ${artifactToolWords.notHanded}`
    );
  };

  /** A session by its link, labelled by its title, as `artifact_list` names it. */
  const sessionNamed = (id: string): string => {
    const session = deps.instance(id);
    return sessionLink(
      id,
      session ? sessionLabel(session).name : "a session since removed"
    );
  };

  /** The delegate that put it in its owner's panel, and its link, as `artifact_list` names it; nothing when the owner made it. */
  const handedBy = (
    row: ArtifactRow
  ): { madeBy?: string; madeByLink?: string } =>
    row.madeBy && row.madeBy !== row.instanceId
      ? { madeBy: row.madeBy, madeByLink: sessionNamed(row.madeBy) }
      : {};

  /**
   * `artifact_read` of `row` for `instance`, its picture drawn when `drawn`:
   * a canvas's latest; a preview or a page now, at its state's link when
   * `ask` names one; a component's frames by its stage. What it is (its
   * picture, program, outline, server) is its newest version's
   * ({@link newestVersion}); what the person did on it is the version's
   * they have before them ({@link canvasNow}, {@link pageNow}).
   */
  const readOf = async (
    instance: InstanceRow,
    row: ArtifactRow,
    since: number | undefined,
    drawn: boolean,
    { link, ...ask }: PictureAsk,
    signal: AbortSignal
  ) => {
    const ownersRead = readsForOwner(instance, row);
    const now = newestVersion(row);
    if (row.kind === "canvas") {
      return heldAnswer(await canvasNow(row, now, since, drawn, ownersRead));
    }
    if (row.kind !== "component") {
      return await pageReadOf(
        instance,
        row,
        now,
        since,
        ownersRead,
        { drawn, link, width: ask.width },
        signal
      );
    }
    return await sheetReadOf(
      instance,
      row,
      since,
      ownersRead,
      { ...ask, png: drawn },
      signal
    );
  };

  /**
   * A page's or a preview's picture for `instance`'s read: the person's view
   * of it, on its own preview origin with his pins (`deps.picture`); its
   * author's of a served preview, the server its row names as it has it
   * now (`deps.servedPicture`), a held next version's among them, which no
   * origin serves until it is opened.
   */
  const pictureFor = (
    instance: InstanceRow,
    row: ArtifactRow,
    width: number,
    link: string | undefined,
    /** Its asker's: the picture's draw is let go once it aborts. */
    signal: AbortSignal
  ) => {
    const served = servedOf(row);
    if (
      served &&
      row.madeBy === instance.id &&
      "port" in row.source &&
      row.source.serve
    ) {
      return deps.servedPicture(
        served.workspace,
        {
          name: row.name,
          path:
            link === undefined
              ? (row.source.path ?? "/")
              : placeAtLink(row.source.path ?? "/", link),
          serve: { ...row.source.serve, port: row.source.port },
          width,
        },
        signal
      );
    }
    return deps.picture(
      instance,
      row,
      { width, ...(link === undefined ? {} : { link }) },
      signal
    );
  };

  /** A page's or a preview's read ({@link pageNow}), its picture drawn first when `drawn`, which the read then says it shows. */
  const pageReadOf = async (
    instance: InstanceRow,
    row: ArtifactRow,
    now: ArtifactRow,
    since: number | undefined,
    ownersRead: boolean,
    {
      drawn,
      link,
      width,
    }: { drawn: boolean; link: string | undefined; width: number | undefined },
    signal: AbortSignal
  ) => {
    const picture = drawn
      ? await pictureFor(
          instance,
          now,
          width ?? PICTURE_VIEW.width,
          link,
          signal
        )
      : undefined;
    return picture instanceof ElysiaStatus
      ? picture
      : heldAnswer({
          ...pageNow(row, now, since, ownersRead),
          ...(since === undefined ? programRead(now) : {}),
          ...(picture === undefined
            ? {}
            : {
                png: picture.png,
                ...(picture.cut ? { pictureCut: picture.cut } : {}),
              }),
        });
  };

  /**
   * A design folder's read ({@link readSheet}): its pins, dials, pick and
   * compile errors, and with `png` the picture of its first page drawn as a
   * preview's is ({@link pictureFor}), on its own origin at the address
   * `artifact_browse` opens. Its pages are no states file, so a story, a
   * frame's state, a render of its frames and a design system round are
   * refused, naming the reads that serve a page.
   */
  const designReadOf = async (
    instance: InstanceRow,
    row: ArtifactRow,
    since: number | undefined,
    ownersRead: boolean,
    ask: Omit<PictureAsk, "link"> & { png: boolean },
    signal: AbortSignal
  ) => {
    if (ask.render || ask.state || ask.story || ask.verify) {
      return problem(400, {
        code: "artifact-read-state-unfit",
        detail: artifactToolWords.designFolderRead(row.name),
      });
    }
    const answer = await readSheet(
      row,
      since,
      ownersRead,
      { ...ask, png: false },
      signal
    );
    if (answer instanceof ElysiaStatus || !ask.png) {
      return answer;
    }
    const picture = await pictureFor(
      instance,
      newestVersion(row),
      ask.width ?? PICTURE_VIEW.width,
      undefined,
      signal
    );
    if (picture instanceof ElysiaStatus) {
      return picture;
    }
    return {
      ...answer,
      png: picture.png,
      ...(picture.cut ? { pictureCut: picture.cut } : {}),
    };
  };

  /** A design graph's read ({@link readSheet}), with the verdict a round asks when `ask.verify`. */
  const sheetReadOf = async (
    instance: InstanceRow,
    row: ArtifactRow,
    since: number | undefined,
    ownersRead: boolean,
    ask: Omit<PictureAsk, "link"> & { png: boolean },
    signal: AbortSignal
  ) => {
    if (designOf(row)) {
      return await designReadOf(instance, row, since, ownersRead, ask, signal);
    }
    const answer = await readSheet(row, since, ownersRead, ask, signal);
    if (answer instanceof ElysiaStatus || !ask.verify) {
      return answer;
    }
    const verify = await askVerify(instance, row);
    return verify instanceof ElysiaStatus ? verify : { ...answer, verify };
  };

  /** Keeps `drawn`'s picture as still `key` of `row` in `scheme`; why it can't, in words, else null. */
  const stillKept = (
    row: ArtifactRow,
    key: string,
    scheme: "light" | "dark",
    drawn: object
  ): string | null => {
    if (drawn instanceof ElysiaStatus) {
      return `${scheme}: ${JSON.stringify(drawn.response)}`;
    }
    if ("png" in drawn && typeof drawn.png === "string" && drawn.png) {
      store.keepStill(row.id, key, scheme, Buffer.from(drawn.png, "base64"));
      return null;
    }
    return `${scheme}: no picture`;
  };

  /** A reply's block `shown` showing page `row`: its picture as artifact_read draws it, kept once for both schemes (a page draws as itself in either). */
  const pageStills = async (
    instance: InstanceRow,
    row: ArtifactRow,
    shown: BlockShown
  ): Promise<string[]> => {
    const key = blockStillKey(shown.block, shown.source, row.name);
    if (store.hasStill(row.id, key, "light")) {
      return [];
    }
    const drawn = await pictureFor(
      instance,
      newestVersion(row),
      blockStillWidth(true),
      undefined,
      new AbortController().signal
    );
    return BLOCK_STILL_SCHEMES.flatMap((scheme) => {
      const why = stillKept(row, key, scheme, drawn);
      return why ? [`${row.name} (${why})`] : [];
    });
  };

  /** The state a still of a design's drawing is drawn at: its story, in its direction where that is arg values, in `scheme`, in its own window (core stage.ts `storyWindow`) as the live block drew it; none for a drawing that names no story. */
  const stillState = (drawing: ParkedDirection, scheme: "light" | "dark") =>
    drawing.story
      ? {
          state: {
            story: `${drawing.file}:${drawing.story}`,
            scheme,
            ...(drawing.args ? { direction: drawing.key } : {}),
          },
        }
      : {};

  /** A reply's block `shown` showing design `row`: each drawing it shows, as the stage draws its story in each scheme. */
  const designStills = async (
    instance: InstanceRow,
    row: ArtifactRow,
    shown: BlockShown
  ): Promise<string[]> => {
    const { alone, drawings } = designDrawings(
      summaryOf(row).stage ?? "",
      row.title,
      shown.frame
    );
    const width = blockStillWidth(alone);
    const unkept: string[] = [];
    for (const drawing of drawings) {
      const key = blockStillKey(shown.block, shown.source, drawingOf(drawing));
      for (const scheme of BLOCK_STILL_SCHEMES) {
        if (store.hasStill(row.id, key, scheme)) {
          continue;
        }
        const state = designOf(row) ? {} : stillState(drawing, scheme);
        const drawn = await sheetReadOf(
          instance,
          row,
          undefined,
          false,
          { render: true, png: true, width, ...state },
          new AbortController().signal
        );
        const why = stillKept(row, key, scheme, drawn);
        if (why) {
          unkept.push(`${row.name} ${drawing.name} (${why})`);
        }
      }
    }
    return unkept;
  };

  /** The picture read `told` answered for `row`, kept at `save` in `instance`'s workspace: the path written. */
  const keptIn = (
    instance: InstanceRow,
    row: ArtifactRow,
    save: string,
    told: ArtifactRead
  ) => {
    if (typeof told.png !== "string") {
      return problem(409, {
        code: "artifact-no-picture-saved",
        detail: `${row.name} has no picture yet, so nothing was saved.`,
      });
    }
    return deps.keepPicture(instance, save, told.png);
  };

  /**
   * Refuses `instance`'s change of `row`'s state from `before` to `after`
   * when it replaces an answer of the person's the session hasn't had
   * (overwrite.ts `answersReplaced`): one he changed on the artifact after
   * its last read or notice, counted only for a session whose read the
   * page keeps ({@link readsForOwner}), else after none; on a held next
   * version, his answers on the opened one. Its words name each answer.
   */
  const answersHad = (
    instance: InstanceRow,
    row: ArtifactRow,
    change: {
      after: Record<string, unknown>;
      before: Record<string, unknown>;
      tested: ReadonlySet<string>;
    }
  ) => {
    const live = (row.heldFor === null ? row : db.get(row.heldFor)) ?? row;
    const owners = readsForOwner(instance, live);
    const had = owners ? heardSeq(live) : 0;
    const standing = stateOf(docs.doc(live.id));
    const replaced = answersReplaced({
      ...change,
      standing,
      unheard: unheardKeys(
        had,
        db.changes(live.id, { after: had, by: "person" })
      ),
    });
    if (replaced.length === 0) {
      return;
    }
    const said = replaced.map((key) => {
      const his = standing[key];
      return artifactToolWords.answerSaid(key, {
        ...his,
        note: noteText(commentAbroad(his.note ?? "")),
      });
    });
    let how: "held" | "read" | "test" = owners ? "read" : "test";
    if (live !== row) {
      how = "held";
    }
    return problem(409, {
      code: "artifact-answers-stand",
      detail: artifactToolWords.answersStand(said, how),
    });
  };
  const {
    askOf,
    closesOf,
    factsKept,
    factsOf,
    mediaCards,
    mediaOf,
    questionsFrom,
    readsOtherwise,
    sessionsOf,
    sessionsReader,
    withMedia,
  } = createFacts({
    choicesAsked,
    db,
    deps,
    docs,
    holder,
    programOf,
  });

  /**
   * The questions on the person's list that comments on `pins` of `row` are
   * work on (changing.ts): its own that each stands on (questions.ts
   * `commentedOn`), and the card of each decision page that shows it.
   */
  const questionsUnder = (
    row: ArtifactRow,
    pins: readonly Pin[]
  ): ArtifactQuestion[] => {
    const openOn = (of: ArtifactRow): Question[] =>
      asksPerson(of) && pendingFor(of)
        ? questionsAsked(of).filter((one) => one.state === "open")
        : [];
    const asQuestion = (of: ArtifactRow) => (one: Question) => ({
      artifactId: of.id,
      key: one.key,
      link: one.link,
    });
    return [
      ...commentedOn(
        { cards: choicesAsked(row), media: mediaCards(row) },
        openOn(row),
        pins
      ).map(asQuestion(row)),
      ...(pagesShowing().get(row.id) ?? []).flatMap((page) => {
        const card = mediaCards(page).get(row.id);
        return openOn(page)
          .filter((one) => one.key === `${CARD_KEY}${card}`)
          .map(asQuestion(page));
      }),
    ];
  };

  /** What `row` waits on the person for now; null when nothing. */
  const pendingFor = (row: ArtifactRow): ArtifactPending | null => {
    const facts = withMedia(row, factsOf(row));
    if (!mayWait(row, facts)) {
      return null;
    }
    return pendingOf(
      row,
      { ...facts, asked: askOf(row, facts) },
      sessionsOf(row, facts)
    );
  };

  /* ── Files: what reached the person ─────────────────────────────────── */

  /**
   * Whether `row`'s session put it in front of the person: not handed up,
   * not held for a parent, not a design check's verifier's working
   * material (needs.ts `mayWait`), not its maker's own reading; a try only while its session can still run
   * it (not ended, not moved on from), since a try nobody saw is nothing to
   * keep. Whether it asks anything is Needs you's rule (needs.ts), not this.
   */
  const putBeforePerson = (row: ArtifactRow): boolean => {
    const kept = factsOf(row);
    if (
      kept.draft ||
      kept.handed ||
      kept.verifier ||
      kept.reading ||
      row.heldFor !== null
    ) {
      return false;
    }
    if (row.does !== "try") {
      return true;
    }
    const sessions = sessionsOf(row, kept);
    return !(
      sessions.ended || movedOn(row.id, askOf(row, kept), sessions.steps)
    );
  };

  /**
   * Whether `row` reached the person, so Files lists it: a view of theirs
   * had it on screen at least once (`openedRevision`, `shownAt`), its
   * session put it in front of them ({@link putBeforePerson}), or they made
   * it (their composer canvas, the one create that writes `meta.draft`). A
   * browser is listed as soon as it is the session's (browsers.ts `listed`):
   * Files is where the person finds it, opens it in the panel and takes it
   * over (Projects spec §5.11, "The view": "listed in the panel of every
   * session of the project"), whatever started the session. Nothing is
   * deleted by it: the panel's menu ({@link Artifacts.list}) and
   * `artifact_list` keep every artifact, and one that reaches the person
   * later is listed from then on.
   */
  const reachedPerson = (row: ArtifactRow): boolean =>
    row.kind === "browser" ||
    row.openedRevision !== null ||
    row.shownAt !== null ||
    docMeta(docs.doc(row.id)).has("draft") ||
    // Made for a block of its maker's reply: the reply shows it.
    getMeta(docs.doc(row.id), "inline") === true ||
    putBeforePerson(row);

  /**
   * Whether `row`, held by a session under the Library's own, is its
   * tree's work for the Library: it reached the person ({@link
   * reachedPerson}), and is not that session's own conversation's (its
   * browser, the person's canvas in its composer, a block of its reply).
   */
  const treeWork = (row: ArtifactRow): boolean => {
    const meta = docMeta(docs.doc(row.id));
    return (
      row.kind !== "browser" &&
      !meta.has("draft") &&
      meta.get("inline") !== true &&
      reachedPerson(row)
    );
  };

  /**
   * Library's list of a conversation's artifacts, newest first: every one
   * made for it, by it or by its delegation tree (the owner, 2026-12-18:
   * "many artifacts belonging to this session aren't attributed in the
   * library"). Its own panel's that reached the person ({@link
   * reachedPerson}), a delegate's handed up to it among them, and those
   * the sessions under it, at any depth, hold in their own panels
   * ({@link treeWork}): one a delegate kept is still the work it was
   * started for. Each names its maker (`madeBy`), and each stays its
   * holder's, listed in that session's own Library too. Every one opens in
   * this conversation's own panel (access.ts `inPanelOf`). Less a listed
   * decision page's embedded media (its Canvases and Previews), which are
   * reached through their page and get no row of their own.
   */
  const filesOf = (
    instance: InstanceRow,
    under = underOf(instance)
  ): ArtifactRow[] => {
    // The browser the session uses gets its artifact here too, made the
    // first time: a session whose panel never opened lists it in Files.
    deps.listing(instance);
    const rows = [
      ...db.ofInstance(instance.id).filter(reachedPerson),
      ...under,
    ].sort(newestFirst);
    const embedded = new Set(rows.flatMap(mediaOf));
    return rows.filter((row) => !embedded.has(row.id));
  };

  /** The work of the sessions under `instance`, at any depth ({@link treeWork}), newest first. */
  const underOf = (instance: InstanceRow): ArtifactRow[] =>
    db
      .ofInstances([...deps.under(instance)].filter((id) => id !== instance.id))
      .filter(treeWork);

  /**
   * The artifacts a conversation's replies find by name: every one its own
   * panel holds, then its tree's work, each newest first, so its own wins a
   * name both use. Never Library's list ({@link filesOf}), which leaves out
   * what a decision page shows as its own piece: a design is no less the
   * conversation's for standing on a page too.
   */
  const namedOf = (
    instance: InstanceRow,
    under = underOf(instance)
  ): ArtifactRow[] => [...db.ofInstance(instance.id), ...under];

  /**
   * `writer`'s create, revision or show of artifact `id`: its ask stands
   * again from now, and when it asks a pick or a judgement made while the
   * writer is at work on its plan, the step it was asked at is kept in its
   * ask (plans.ts `stepAt`): its plan holds it until it is answered or
   * deleted (needs.ts `planHolds`, rule 2). Its maker's write also keeps the
   * step it was made at (`meta.step`), once, while the plan has that step.
   */
  const askedNow = (writer: InstanceRow, id: string): void => {
    const row = db.get(id);
    // The person's own composer canvas asks nothing until it is sent.
    if (
      !row ||
      row.heldFor !== null ||
      getMeta(docs.doc(row.id), "draft") === true
    ) {
      return;
    }
    const step = asksPick(row)
      ? deps.stepAt(writer.id, { artifact: row.id })
      : undefined;
    const asked: ArtifactAsked = {
      by: writer.id,
      at: new Date().toISOString(),
      ...(step ? { step } : {}),
    };
    const kept = getMeta(docs.doc(row.id), "step");
    const made =
      (row.madeBy ?? row.instanceId) === writer.id
        ? (deps.stepAt(writer.id, { artifact: row.id, over: true }, kept) ??
          deps.stepAt(writer.id, { artifact: row.id }))
        : undefined;
    docs.transact(row.id, "hub", (doc) => {
      setMeta(doc, "asked", asked);
      if (made !== undefined && made !== kept) {
        setMeta(doc, "step", made);
      }
    });
    deps.needsMoved();
  };

  /** Moves artifact `row` of `writer`'s to the step its plan now says it was asked at, and made at ({@link placeOnSteps}); whether either moved. */
  const placeOnStep = (writer: InstanceRow, row: ArtifactRow): boolean => {
    const doc = docs.doc(row.id);
    const asked = getMeta(doc, "asked");
    const kept = getMeta(doc, "step");
    const at =
      asked?.by === writer.id && asksPick(row)
        ? deps.stepAt(writer.id, { artifact: row.id }, asked.step)
        : undefined;
    const made =
      (row.madeBy ?? row.instanceId) === writer.id
        ? deps.stepAt(writer.id, { artifact: row.id, over: true }, kept)
        : undefined;
    const asks = asked && at !== undefined && at !== asked.step;
    const makes = made !== undefined && made !== kept;
    if (!(asks || makes)) {
      return false;
    }
    docs.transact(row.id, "hub", (written) => {
      if (asks) {
        setMeta(written, "asked", { ...asked, step: at });
      }
      if (makes) {
        setMeta(written, "step", made);
      }
    });
    return true;
  };

  /**
   * Session `writer` wrote its plan: what it put to the person moves to the
   * open step that waits on it, and what it made while its plan had no step
   * for it goes to the step that names it (plans.ts `stepAt`).
   */
  const placeOnSteps = (writer: InstanceRow): void => {
    const moved = [...db.ofInstance(writer.id), ...db.ofMaker(writer.id)]
      // Read off the plan alone: only one a step names has its doc opened.
      .filter(
        (row) =>
          deps.stepAt(writer.id, { artifact: row.id, over: true }) !== undefined
      )
      .filter((row) => placeOnStep(writer, row));
    if (moved.length > 0) {
      deps.needsMoved();
    }
  };

  /** Whether `row` asks the person a pick or a judgement: what its asker's plan waits on. */
  const asksPick = (row: ArtifactRow): boolean =>
    row.does === "pick" || row.does === "judge";

  /**
   * Session `writer` wrote artifact `id` (a create of its kind and name, an
   * update, a revision): its write is the newest it knows of (doc
   * `meta.writers`), so a later write by another session of its tree is
   * one its next read hears ({@link movedSince}).
   */
  const wroteNow = (writer: InstanceRow, id: string): void => {
    const row = db.get(id);
    if (!row) {
      return;
    }
    const root = row.heldFor ?? row.id;
    const at = new Date().toISOString();
    docs.transact(root, "hub", (doc) =>
      setMeta(doc, "writers", {
        ...getMeta(doc, "writers"),
        [writer.id]: at,
      })
    );
  };

  /**
   * What `reader`'s read of `row` hears of the artifact's version moving
   * under it: the newest write by another session after the newest one
   * the reader knows of (doc `meta.writers`), said once. Nothing for a
   * session that never wrote it, or when nothing moved since. Sessions of
   * one line write one artifact in turn (access.ts `sharesWith`): the later
   * write wins, and the earlier writer hears of it here before it writes
   * again.
   */
  const movedSince = (
    reader: InstanceRow,
    row: ArtifactRow
  ): { movedBy?: { at: string; by: string } } => {
    const root = row.heldFor ?? row.id;
    const writers = getMeta(docs.doc(root), "writers") ?? {};
    const known = writers[reader.id];
    if (known === undefined) {
      return {};
    }
    const newest = Object.entries(writers)
      .filter(([writer, wrote]) => writer !== reader.id && wrote > known)
      .reduce<[string, string] | undefined>(
        (best, one) => (best && best[1] >= one[1] ? best : one),
        undefined
      );
    if (!newest) {
      return {};
    }
    const [by, at] = newest;
    docs.transact(root, "hub", (doc) =>
      setMeta(doc, "writers", {
        ...getMeta(doc, "writers"),
        [reader.id]: at,
      })
    );
    return { movedBy: { at, by: sessionNamed(by) } };
  };

  /** Reading `row` goes ({@link discard}), and its maker's panel hears it: closed when it showed it, its list again otherwise. */
  const dropReading = (row: ArtifactRow): void => {
    const shown = inPanel(row);
    discard(row);
    if (shown && row.instanceId !== null) {
      deps.close(row.instanceId);
    } else {
      relistOf(row);
    }
  };

  /**
   * Whether `row` is put to the person to pick or judge and holds no pick:
   * no card, and fewer than two directions to pick between. It waits on no one (needs.ts),
   * and its create or show says so to the agent.
   */
  const asksNothing = (row: ArtifactRow): boolean =>
    (row.does === "pick" || row.does === "judge") &&
    choicesAsked(row).length === 0 &&
    directionsPutOf(row).length < 2;

  /** An agent's show's answer, marked when what it showed holds no pick ({@link asksNothing}). */
  const markPickless = (
    row: ArtifactRow,
    shown: Shown,
    by: PanelHand
  ): Shown =>
    by === "agent" && asksNothing(row)
      ? { ...shown, asksNothing: true }
      : shown;

  /** A create's answer, marked when what it made holds no pick ({@link asksNothing}). */
  const pickless = <Made extends { id: string }>(
    made: Made
  ): Made | (Made & { asksNothing: true }) => {
    const row = db.get(made.id);
    return row && asksNothing(row) ? { ...made, asksNothing: true } : made;
  };

  /** A preview's create refused (its folder missing, a home folder its copy refuses, a server that didn't start), said once in the journal. */
  const previewRefused = (
    instance: InstanceRow,
    input: ArtifactInput,
    why: string
  ): void => {
    if (input.kind === "preview") {
      console.warn(
        `[artifacts] preview ${input.name} of session ${shortId(instance.id)} (${sessionLabel(instance).name}) refused: ${why}`
      );
    }
  };

  /**
   * Whether what the person wrote on `row` goes to its session by itself
   * (needs.ts `answeredWhole`): its facts read only of a row that asks him
   * (needs.ts `asksPerson`), as no other row can.
   */
  const sendsItself = (row: ArtifactRow): boolean =>
    asksPerson(row) && answeredWhole(row, withMedia(row, factsOf(row)));

  /**
   * The pages whose answers no session took when the hub sent them
   * ({@link sendAnswered}): how the next try waits, and its timer. One is
   * here until its answers go, or are the person's to change again.
   */
  const untaken = new Map<string, { backoff: Backoff; timer?: HubTimer }>();

  /** Page `id`'s answers are no longer the hub's to try again: they went, or he changed them. */
  const tryNoMore = (id: string): void => {
    deps.lifetime.cancel(untaken.get(id)?.timer);
    untaken.delete(id);
  };

  /** A session read page `id` by itself: answers none had taken ({@link answersUntaken}) are had now, and the page settles. */
  const untakenRead = (id: string): void => {
    if (untaken.has(id)) {
      sendIfWhole(stillThere(db.get(id), id), "agent");
    }
  };

  /**
   * No session took page `id`'s answers, with why: tried again
   * ({@link ANSWER_TRIES}); past its last try the page says so
   * (`meta.notSent`), which brings it back to Needs you with his answers as
   * he gave them, his to send (needs.ts `undelivered`).
   */
  const answersUntaken = (
    id: string,
    why: string,
    tried: string | null
  ): void => {
    const { backoff, timer } = untaken.get(id) ?? {
      backoff: new Backoff(ANSWER_TRIES),
    };
    deps.lifetime.cancel(timer);
    const step = backoff.failed();
    console.warn(
      artifactToolWords.answersUntaken(
        id,
        why,
        step.kind === "wait" ? step.ms : null
      )
    );
    if (step.kind === "wait") {
      untaken.set(id, {
        backoff,
        timer: deps.lifetime.after("artifact answers again", step.ms, () =>
          answersNow(id)
        ),
      });
      return;
    }
    untaken.set(id, { backoff });
    // No more tries: a start leaves these answers until they change.
    db.answersTried(id, tried);
    if (getMeta(docs.doc(id), "notSent")?.why !== why) {
      const at = new Date().toISOString();
      docs.transact(id, "hub", (doc) => setMeta(doc, "notSent", { at, why }));
    }
    deps.needsMoved();
  };

  /**
   * Asking page `id`, its answers judged and kept on its row, when they are
   * whole to send ({@link sendsItself}); else the hub's tries for it end,
   * and a start leaves them until they change.
   */
  const wholeToSend = (
    id: string
  ): { judged: string | null; row: ArtifactRow } | undefined => {
    const row = db.get(id);
    if (!(row && asksPerson(row))) {
      tryNoMore(id);
      return;
    }
    const { answers: judged } = judge(row);
    if (sendsItself(row)) {
      return { judged, row };
    }
    tryNoMore(id);
    db.answersTried(id, judged);
  };

  /**
   * The hub's own Send of `row` once the person's changes stand quiet
   * ({@link marked}), when it sends itself ({@link sendsItself}): the same
   * Send as his (`sendPage`: a decision page decided, the session told to
   * read), taken as no look of his, whoever wrote it: it goes to whoever
   * holds the page now, the one his marks go to (`answersTo`: its writer,
   * else the session that delegated it, which lists it in open_items, else
   * the project's Caw). That one is told only of answers not read yet
   * ({@link unheardAnswers}; a read by any of them counts, `readsForOwner`);
   * with none, the page settles and nothing goes to it. Decided either way.
   * One no session took is tried again ({@link answersUntaken}). Held while
   * he is writing on the page, a note begun after the last pick: it goes once
   * he has left the field or been still in it ({@link wroteLast}).
   */
  const sendAnswered = async (id: string): Promise<void> => {
    if (docs.writing(id)) {
      return;
    }
    const sendable = wholeToSend(id);
    if (!sendable) {
      return;
    }
    const { row, judged } = sendable;
    const tell = unheardAnswers(row);
    const to = deps.answersTo(holder(row), row);
    if ("nobody" in to) {
      if (tell) {
        answersUntaken(id, to.nobody, judged);
        return;
      }
      // Read by a session that has ended since: nothing is left to send.
      tryNoMore(id);
      db.answersTried(id, judged);
      if (getMeta(docs.doc(id), "notSent")) {
        docs.transact(id, "hub", (doc) => docMeta(doc).delete("notSent"));
        deps.needsMoved();
      }
      return;
    }
    try {
      const sent = await sendPage(
        row,
        { control: "answered" },
        "hub",
        to,
        "hub",
        tell
      );
      // Nothing new: his own Send took them while this one waited its turn.
      if (
        sent instanceof ElysiaStatus &&
        sent.response.code !== "artifact-nothing-new"
      ) {
        answersUntaken(id, sent.response.detail, judged);
      } else {
        tryNoMore(id);
      }
    } catch (error) {
      answersUntaken(
        id,
        error instanceof Error ? error.message : String(error),
        judged
      );
    }
  };

  /** What `row` owes, read from its doc now and kept on it. */
  const judge = (row: ArtifactRow) => {
    const owes = owedBy(row, docs.doc(row.id), docs.pins(row.id).values());
    db.setOwed(row.id, owes);
    return owes;
  };

  /** The person writes on page `id` no more: what it held back goes once quiet ({@link sendAnswered}). */
  const wroteLast = (id: string): void => {
    const row = db.get(id);
    if (row && sendsItself(row)) {
      personMarked(id);
    }
  };

  /** Whether `row` holds a pick, note or value of the person's its session has not had (needs.ts `answersUnheard`). */
  const unheardAnswers = (row: ArtifactRow): boolean =>
    answersUnheard(
      row,
      db.changes(row.id, { by: "person" }),
      stateOf(docs.doc(row.id))
    );

  /**
   * Any change of artifact `row`'s doc, by anyone (a pick, a note, a value,
   * a pin's reply or resolve, the agent's close, the hub's own bookkeeping),
   * `by` whom: only his change moves when what he wrote goes by itself
   * (what it answered leaves Needs you, and with it the writer's plan, by
   * the doc's own write: `needsMoved`): his own pushes the
   * quiet delivery back ({@link personMarked}, which then sends it,
   * {@link sendAnswered}); anyone else's that leaves every question
   * answered sends it now, unless a delivery of his changes is already
   * coming, whose timer it never moves.
   */
  const answersMoved = (row: ArtifactRow, by: CanvasAuthor): void => {
    // Only a pick or a judgement sends itself.
    if (row.does !== "pick" && row.does !== "judge") {
      return;
    }
    // Changed, they are his again, and the tries start over with them.
    if (by === "person") {
      tryNoMore(row.id);
    }
    sendIfWhole(row, by);
  };

  /**
   * What the person wrote on `row` goes now, after a change `by` someone
   * not him, when every question has his answer and no delivery of his
   * changes is coming (needs.ts `sendsOnChange`), whose timer this never
   * moves: a doc change ({@link answersMoved}), or the hub's own sweep
   * after a restart ({@link resumeMarks}). Answers no session took wait
   * their own next try ({@link answersUntaken}), whatever else moves on the
   * page, unless a session has read them since.
   */
  const sendIfWhole = (row: ArtifactRow, by: CanvasAuthor): void => {
    if (
      sendsOnChange(by, {
        coming:
          bursts.has(row.id) ||
          delivering.has(row.id) ||
          (untaken.has(row.id) && unheardAnswers(row)),
        whole: sendsItself(row),
      })
    ) {
      answersNow(row.id);
    }
  };

  /** Page `id`'s answers sent now ({@link sendAnswered}), unless a delivery of his changes is on its way, which sends them as it ends. */
  const answersNow = (id: string): void => {
    if (bursts.has(id) || delivering.has(id)) {
      return;
    }
    delivering.add(id);
    deps.lifetime.fork(
      "artifact answers sent",
      warned(
        () => sendAnswered(id),
        `[artifacts] ${id}: the person's answers did not go by themselves`
      ).pipe(Effect.ensuring(Effect.sync(() => delivering.delete(id))))
    );
  };

  /**
   * The Not now's in the person's acknowledgements, by artifact: the
   * latest `raisedAt` each was put away at. Raised again later, it is back.
   */
  const parkedNow = (acknowledged: readonly string[]): Map<string, number> => {
    const parked = new Map<string, number>();
    for (const id of acknowledged) {
      const match = NOT_NOW.exec(id);
      if (match) {
        const [, artifact = "", at = "0"] = match;
        parked.set(artifact, Math.max(parked.get(artifact) ?? 0, Number(at)));
      }
    }
    return parked;
  };

  /**
   * Artifact `row`'s item in Needs you and its notice, from `kept` (its
   * facts, its media read), its sessions by `reader`; the person's
   * acknowledgements in `marks`. Neither when it could not wait at all.
   */
  const laneEntryOf = (
    row: ArtifactRow,
    kept: ArtifactFacts,
    reader: ReturnType<typeof sessionsReader>,
    marks: { parked: ReadonlyMap<string, number>; seen: ReadonlySet<string> }
  ): {
    need?: ArtifactNeedsRead["needs"][number];
    notice?: ArtifactNeedsRead["notices"][number];
  } => {
    if (!mayWait(row, kept)) {
      return {};
    }
    const facts = { ...kept, asked: askOf(row, kept) };
    const sessions = reader.of(row, kept);
    const need = needOf(row, facts, sessions);
    const notice = noticeOf(row, facts, sessions);
    const parts = notice?.parts.filter((part) => !marks.seen.has(part.id));
    return {
      ...(need
        ? {
            need: {
              ...need,
              parked: (marks.parked.get(row.id) ?? -1) >= need.raisedAt,
            },
          }
        : {}),
      ...(notice && parts && parts.length > 0
        ? { notice: { ...notice, parts } }
        : {}),
    };
  };

  /** One artifact as `artifact_list` answers it, read for `caller`. */
  const statusOf = (caller: InstanceRow, row: ArtifactRow): ArtifactStatus => {
    const doc = docs.doc(row.id);
    const state = stateOf(doc);
    const { sentAt, sentBy } = metaOf(doc);
    const unread = db.changes(row.id, { after: row.readSeq, by: "person" });
    const picksAwaiting = unread.filter(
      ({ key, seq }) => key in state && seq <= row.deliveredSeq
    ).length;
    const pins = [...readPins(doc).values()].filter(
      (pin) => !pin.resolvedAt
    ).length;
    const { asked, made } = picksMade(choicesAsked(row), state);
    const picks =
      asked > 0
        ? {
            asked,
            made,
            unsent: unsentChoices(state, sentAt),
          }
        : undefined;
    const shown = inPanel(row);
    const opened = row.openedRevision === row.revision;
    const draft = getMeta(doc, "draft") === true;
    // Handed up and not opened, a maker's change held for the parent to open, or a design whose build its session has to mend.
    const { handed } = factsOf(row);
    const waitingOn: ArtifactStatus["waitingOn"] = [];
    // The person's move: what Needs you lists it for (needs.ts), its asks retired by their rules.
    if (pendingFor(row)) {
      waitingOn.push("person");
    }
    // The session's move: what is handed to it, what the person sent or drew and it hasn't read, every answer or dismissal of his it hasn't taken (question_close), and a question off his list while it is changed.
    if (
      !draft &&
      (handed ||
        picksAwaiting > 0 ||
        (row.kind === "canvas" && unread.length > 0) ||
        questionsAsked(row).some(
          (one) =>
            one.state === "answered" ||
            one.state === "changing" ||
            one.state === "dismissed"
        ))
    ) {
      waitingOn.push("session");
    }
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      title: row.title,
      does: row.does,
      ask: row.ask,
      ...(row.instanceId === null || row.instanceId === caller.id
        ? {}
        : {
            session: row.instanceId,
            sessionLink: sessionNamed(row.instanceId),
          }),
      ...handedBy(row),
      shown,
      opened,
      sent: sentOf(row),
      ...(sentBy ? { sentBy } : {}),
      updatedAt: row.updatedAt.toISOString(),
      pins,
      unread: unread.length,
      picksAwaiting,
      ...(picks ? { picks } : {}),
      waitingOn,
    };
  };

  /**
   * Artifact `row`'s questions as the session that asked reads them: put
   * to the person only while it is his (not a draft, not handed up or held,
   * not an option's media, not a check's verifier's, its folder not gone;
   * needs.ts `asks`, `mayWait`), open or
   * answered, never one taken or withdrawn.
   */
  const questionsAsked = (row: ArtifactRow): Question[] => {
    if (row.heldFor !== null) {
      return [];
    }
    const facts = withMedia(row, factsOf(row));
    const mine = !(
      facts.draft ||
      facts.handed ||
      facts.media ||
      facts.verifier
    );
    const doc = docs.doc(row.id);
    return stillAsked(
      questionsFrom(
        row,
        doc,
        pinsToTell(readPins(doc).values()).sort((a, b) => a.number - b.number),
        {
          asked:
            mine &&
            facts.gone === null &&
            (row.does === "pick" || row.does === "judge") &&
            row.ask.trim() !== "",
        }
      )
    );
  };

  /**
   * Every question `instance`'s delegation tree put to the person
   * ({@link questionsAsked}): its own artifacts first (those it holds and those it
   * made into another's panel), then those the sessions under it hold
   * (delegation-tree.ts `sessionsUnder`: its delegates and theirs, an ended
   * one's included, its parent taking them up), each part newest first.
   * Never a session's above it, nor its project's other sessions': a
   * conversation shows what it and its tree asked, and no others (the
   * owner's pick of 2026-12-06, ask_87676f36, "Only this chat's").
   */
  const askedBy = (instance: InstanceRow): AskedOf[] => {
    const mine = [...db.ofInstance(instance.id), ...db.ofMaker(instance.id)];
    const under = [...deps.under(instance)].filter((id) => id !== instance.id);
    const seen = new Set<string>();
    const rows = [
      ...mine.sort(newestFirst),
      ...db.ofInstances(under).sort(newestFirst),
    ].filter((row) => {
      const first = !seen.has(row.id);
      seen.add(row.id);
      return first;
    });
    return rows.flatMap((row) => {
      const questions = questionsAsked(row);
      if (questions.length === 0) {
        return [];
      }
      const owner = holder(row);
      return [
        {
          artifact: {
            id: row.id,
            kind: row.kind,
            name: row.name,
            does: row.does,
            link: artifactLink(row.id, row.title),
            title: row.title,
          },
          session:
            row.instanceId === null || row.instanceId === instance.id
              ? null
              : {
                  id: row.instanceId,
                  link: sessionNamed(row.instanceId),
                  title: owner
                    ? sessionLabel(owner).name
                    : "a session since removed",
                  ended: !owner || deps.finished(owner),
                },
          questions,
        },
      ];
    });
  };

  /**
   * The question `asked` names for `instance` (`question_close`): a card's
   * link or `<page>#<card>`, an artifact's link, name or handle (its
   * judgement), on an artifact it reads ({@link readable}).
   * Refused in words when it names none of its questions.
   */
  const questionNamed = (instance: InstanceRow, asked: string) => {
    const [artifact, key] = questionKeyOf(asked);
    const row = readable(instance, artifact);
    if (row instanceof ElysiaStatus) {
      return row;
    }
    const doc = docs.doc(row.id);
    const pins = [...readPins(doc).values()];
    const questions = questionsFrom(row, doc, pins, { asked: true });
    const question = questions.find((one) => one.key === key);
    if (!question) {
      return problem(404, {
        code: "artifact-question-unknown",
        detail: `${named(row)} asks no such question. Its questions: ${questions.map((one) => one.link).join(", ") || "none"}.`,
      });
    }
    return { question, row };
  };

  /**
   * Design graph `row`'s files and the spec an `artifact_update` of its
   * edges, groups, dials or directions makes, or why it can't: a row that
   * is no design graph, or a spec that does not hold (a design folder's
   * dials set CSS variables alone).
   */
  const canvasAsked = (row: ArtifactRow, input: CanvasAsked) => {
    const design = designOf(row);
    const canvas = sheetOf(row) ?? design;
    if (!(canvas?.spec && "port" in row.source && row.source.path)) {
      return problem(409, {
        code: "artifact-canvas-spec-not-sheet",
        detail: `${row.name} is a ${row.kind}: edges, group, dials and directions are a design graph's.`,
      });
    }
    const { files } = canvasOf(row.source.path);
    // Each direction names its file as the stage does, from the toolchain
    // root (one that sets args and names none, the design's one states
    // file); a design folder's, its page as the design names it.
    const taken = storyDirectionsOf(input.directions, files);
    if (typeof taken === "string") {
      return problem(400, {
        code: "artifact-canvas-spec-unfit",
        detail: taken,
      });
    }
    const directions =
      taken && (design ? taken : directionsStaged(taken, [], files));
    const misfit =
      (design && input.dials && designDialsProblem(input.dials)) ||
      canvasChangeProblem(canvas.spec, { ...input, directions }, files);
    if (misfit) {
      return problem(400, {
        code: "artifact-canvas-spec-unfit",
        detail: misfit,
      });
    }
    const spec = {
      ...specOf(row.name, {
        edges: input.edges ?? canvas.spec.edges,
        group: input.group ?? canvas.spec.group,
        dials: input.dials ?? canvas.spec.dials,
        directions: directions ?? canvas.spec.directions,
        pick: input.pick ?? canvas.spec.pick,
      }),
      // The stories its agent named for the person stay the ones it loads; a design folder's page is named by its title where no direction names it.
      ...withoutUndefined({
        named: canvas.spec.named,
        title: canvas.spec.title,
      }),
    };
    return { files, spec };
  };

  /**
   * `artifact_update` of a design graph's edges, groups, dials, directions,
   * or whether those are a pick (`pick`): its page's address changes, so the
   * panel draws it again at the next revision. Answers what changed and the
   * canvas's new spec.
   */
  const canvasUpdate = async (
    instanceId: string,
    id: string,
    input: CanvasAsked
  ) => {
    const revising = revisableBy(instanceId, id);
    if (revising instanceof ElysiaStatus) {
      return revising;
    }
    const { instance, row } = revising;
    const asked = canvasAsked(row, input);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    // An arg dial a story's component doesn't take would never draw: refused naming it.
    const unset = await argDialsRefused(row, input.dials);
    if (unset) {
      return unset;
    }
    const { files, spec } = asked;
    // Its new address on the same live stage (served.ts `sheetOf`).
    const answer = await changedBy(instance, row, async (target) => {
      const { next, ...unshown } = await canvasMoved(target, {
        machineId: target.machineId,
        source: { ...target.source, path: canvasPath(files, spec) },
      });
      const changed: {
        held?: string;
        id: string;
        revision: number;
        spec: CanvasSpec;
        /** Why the person isn't shown it as it is now: its build failed. */
        unbuilt?: string;
      } = {
        ...heldId(next),
        revision: next.revision,
        spec,
        ...unshown,
      };
      return changed;
    });
    if (!(answer instanceof ElysiaStatus)) {
      askedNow(instance, row.id);
      wroteNow(instance, row.id);
    }
    return answer;
  };

  /** The panel of `was` once its pick is made at `pick`: made quick, a panel showing it closes, the composer holding it; made enlarged from quick, its panel shows it. */
  const panelForPick = async (
    was: ArtifactRow,
    pick: ArtifactPick
  ): Promise<void> => {
    const panel = was.instanceId;
    const updated = stillThere(db.get(was.id), was.id);
    const showing = panel !== null && deps.showing(panel) === was.id;
    if (pick === "quick" && showing && parkedOn(updated).length > 0) {
      deps.close(panel);
    } else if (
      pick === "enlarged" &&
      was.pick === "quick" &&
      !showing &&
      putToPerson(updated)
    ) {
      await show(updated);
    }
  };

  /**
   * Whether `row`'s directions are a pick, as `pick` says it: the design's
   * own, in its spec beside them (core `CanvasSpec` `pick`), so its address
   * changes only where that does. Refused on a page, whose cards ask.
   */
  const comparedUpdate = async (
    instanceId: string,
    row: ArtifactRow,
    pick: ArtifactPickAsked
  ) => {
    if (pick === "none" && row.kind === "page") {
      return problem(409, {
        code: "artifact-pick-page",
        detail: artifactToolWords.pickNonePage,
      });
    }
    const spec = (sheetOf(row) ?? designOf(row))?.spec;
    if (pick !== "none" && spec?.pick !== "none") {
      return;
    }
    const moved = await canvasUpdate(instanceId, row.id, { pick });
    return moved instanceof ElysiaStatus ? moved : undefined;
  };

  /**
   * A design judged as a preview or an HTML page (no program) in a project,
   * refused with where it goes: the design graph, which opens a live story
   * of a component in the codebase, or an HTML page the hub keeps for what
   * is not (the owner's pick on design-workspace-release#html, 2026-11-22).
   */
  const judgedOffGraph = (
    instance: InstanceRow,
    input: ArtifactInput,
    program: BuiltProgram | undefined
  ) => {
    const kind =
      input.kind === "preview" || (input.kind === "page" && !program)
        ? input.kind
        : null;
    if (input.does === "judge" && kind !== null && instance.projectId) {
      return problem(400, {
        code: "artifact-ask-unfit",
        detail: JUDGED_OFF_GRAPH[kind],
      });
    }
  };

  /**
   * Artifact `id` as session `instance` may revise it
   * ({@link revisable}), or, made by another session of its project, that
   * project's page (`peer`), which any session of the project revises:
   * `statements` and `pick` reach the same artifacts.
   */
  const pageRevisable = (instance: InstanceRow, id: string) => {
    const wholeId = whole(instance, id);
    if (wholeId instanceof ElysiaStatus) {
      return wholeId;
    }
    const asked = db.get(wholeId);
    const peer =
      asked && asked.instanceId !== instance.id && asked.madeBy !== instance.id
        ? projectPage(instance, wholeId)
        : undefined;
    const found = peer ?? revisable(instance, wholeId);
    return found instanceof ElysiaStatus ? found : { found, peer };
  };

  /**
   * A folder preview's files ({@link folderRead}), read as the place its
   * create named reads them (preview.ts `previewSource`), else as
   * `instance` reads its own machine; none for a source that is no folder.
   */
  const folderOf = (
    instance: InstanceRow,
    previewed: Awaited<ReturnType<typeof previewSource>> | undefined,
    source: PreviewSource,
    machineId: string | null
  ) => {
    if (!("dir" in source && machineId)) {
      return Promise.resolve(undefined);
    }
    const readsThere =
      previewed && !(previewed instanceof ElysiaStatus)
        ? previewed.reader
        : undefined;
    return folderRead(readsThere ?? { instance, machineId }, source);
  };

  /**
   * What a page's or a preview's create is made from: its page built
   * ({@link createdPage}) or its source named ({@link previewSource}), a
   * folder's files read off its machine and weighed ({@link folderRead}),
   * and checked against what it asks ({@link deliversItsAsk}).
   */
  const createdFrom = async (
    instance: InstanceRow,
    making: Making,
    input: ArtifactInput
  ) => {
    const previewed =
      input.kind === "page" ? undefined : await previewSource(instance, input);
    const from = previewed ?? (await createdPage(making, input));
    if (from instanceof ElysiaStatus) {
      return from;
    }
    const page = "html" in from ? from : undefined;
    const machineId = "machineId" in from ? from.machineId : null;
    const source: PreviewSource =
      "source" in from ? from.source : { page: input.name };
    const html = page?.html ?? null;
    const program = page?.program;
    const offGraph = judgedOffGraph(instance, input, program);
    if (offGraph) {
      return offGraph;
    }
    const folder = await folderOf(instance, previewed, source, machineId);
    if (folder instanceof ElysiaStatus) {
      return folder;
    }
    const weight = folder?.weight;
    const undelivered = await deliversItsAsk(input, { html, program, weight });
    if (undelivered) {
      return undelivered;
    }
    const made: {
      broken: PageBroken | undefined;
      folder: readonly DesignFile[] | undefined;
      html: string | null;
      machineId: string | null;
      program: BuiltProgram | undefined;
      source: PreviewSource;
      weight: FolderWeight | undefined;
      work: WorkFolder | undefined;
    } = {
      broken: page?.broken,
      folder: folder?.files,
      html,
      machineId,
      program,
      source,
      weight,
      work: page?.work,
    };
    return made;
  };

  /**
   * A folder preview's files as `reader` reads them from its `dir`
   * (design-files.ts), with their weight; refused in words when they can't
   * be read, or hold no page at its `path`.
   */
  const folderRead = async (
    reader: FolderReader,
    source: { dir: string; path?: string }
  ) => {
    const files = await deps.folderFiles(reader, source.dir);
    if (files instanceof ElysiaStatus) {
      return files;
    }
    const misfit = folderProblem(files, source.path);
    if (misfit) {
      return problem(400, { code: "artifact-folder-unfit", detail: misfit });
    }
    const kept: { files: DesignFile[]; weight: FolderWeight } = {
      files,
      weight: await folderWeight(files, source.path),
    };
    return kept;
  };

  /**
   * A page's or a preview's create (`create`): built or sourced, weighed,
   * checked against its ask, served and placed, handed or shown, and what
   * it answers.
   */
  const createShown = async (
    instance: InstanceRow,
    making: Making,
    input: ArtifactInput
  ) => {
    const from = await createdFrom(instance, making, input);
    if (from instanceof ElysiaStatus) {
      return from;
    }
    const { broken, folder, html, machineId, program, source, weight, work } =
      from;
    const served = await servedAndPlaced(making, input, {
      folder,
      source,
      machineId,
    });
    if (served instanceof ElysiaStatus) {
      return served;
    }
    const { stage, placement } = served;
    const { before, holding, movedFrom, row } = placement;
    const unanswered = handing(making)
      ? await answersFirst(placement)
      : undefined;
    if (unanswered) {
      return unanswered;
    }
    letGo(movedFrom, row);
    const made = await writtenPlaced(row, making, work, {
      html,
      program,
      stage,
    });
    const shown = await handOver(making, before, row, undefined, holding);
    if (!(shown.started || before) && input.kind === "preview") {
      // A preview nothing could start shows nothing: it is not kept. One
      // whose server did not answer stays in the panel, its failure on it.
      discard(row);
      return openProblem(shown.stop, "artifact-preview-unstarted", shown.why);
    }
    const said = heldId(row);
    askedNow(instance, said.id);
    wroteNow(instance, said.id);
    const routes = await routesOf(instance, said.id, program);
    if (routes instanceof ElysiaStatus) {
      return routes;
    }
    const created: Created = {
      ...said,
      kind: row.kind,
      name: row.name,
      title: row.title,
      route: routeOf(said.id),
      ...routes,
      link: artifactLink(said.id, row.title),
      ...openedOf(shown),
      ...programAnswer(said.id, program),
      ...markedLinks(said.id, made),
      ...createdExtras({ broken, stage, weight }),
    };
    return created;
  };

  /**
   * A placed page's or preview's files and marks written: a page's HTML
   * and program, what it changed marked; its hash stamped; its published
   * sources kept; a served preview's stage. The server it moved off is let
   * go by the preview that serves it (server.ts `onSourceMoved`); a held
   * next version's moves off none, its artifact still showing it until it
   * is opened (promote).
   */
  const writtenPlaced = async (
    row: ArtifactRow,
    making: Making,
    work: WorkFolder | undefined,
    {
      html,
      program,
      stage,
    }: {
      html: string | null;
      program: BuiltProgram | undefined;
      stage: StageState | undefined;
    }
  ) => {
    const made = html === null ? [] : await writeMade(row, html, program);
    stampMeta(row, pageHashOf(html, program));
    keepPublishedSources(row, program, work, making.maker);
    if (stage) {
      writeStage(row, stage);
    }
    return made;
  };

  /** The questions session `instance`'s delegation tree put to the person, as its own screen lists them (core session-questions.ts). */
  const sessionQuestionsOf = (instance: InstanceRow): SessionQuestionsRead => ({
    questions: askedBy(instance).flatMap((of) =>
      of.questions.flatMap((question): SessionQuestion[] =>
        question.state === "open" || question.state === "answered"
          ? [
              {
                key: question.key,
                kind: question.kind,
                words: question.words,
                state: question.state,
                answer:
                  question.state === "answered"
                    ? answerShown(question.answer)
                    : null,
                stop: question.stop,
                artifact: {
                  id: of.artifact.id,
                  kind: of.artifact.kind,
                  title: of.artifact.title,
                },
                session: of.session
                  ? {
                      id: of.session.id,
                      title: of.session.title,
                      ended: of.session.ended,
                    }
                  : null,
              },
            ]
          : []
      )
    ),
  });

  /**
   * What session `instance` put to the person outside a tool call (core
   * parked.ts), its own artifacts alone, oldest first: each design graph it
   * opened with two or more directions to judge, and each card of its
   * decision pages that Decision rules give the person, where its agent
   * judged the pick quick (`pick`), or every pick (`every`: the composer of
   * the conversation above it parks its enlarged ones too, tsk-521) (a card
   * the hub sent to
   * another member is that member's: settling.ts). Each is read whatever its
   * state, so the transcript can keep an answered one where it was opened;
   * one not put to the person (a draft, handed up or held, an option's
   * media, its folder gone) is none.
   */
  const parkedOf = (instance: InstanceRow, every = false): ParkedRead => {
    const seen = new Set<string>();
    const rows = [...db.ofInstance(instance.id), ...db.ofMaker(instance.id)]
      .filter((row) => {
        const first = !seen.has(row.id);
        seen.add(row.id);
        return first && row.heldFor === null;
      })
      .sort((a, b) => -newestFirst(a, b));
    return { items: rows.flatMap((row) => parkedOn(row, every)) };
  };

  /**
   * `artifact_ask`'s questions as the agent gave them, checked: every
   * option a set or none, no set on the whole layout, and each element on
   * the artifact's page as the panel draws it now (deps `findOn`), where
   * one it doesn't have is refused in words the agent asks again from.
   * Where each found element stands (`nearOf`), for a question to ask
   * there should the page no longer have it; none where the page can't be
   * read now, the question asked unchecked.
   */
  const elementsChecked = async (
    instance: InstanceRow,
    row: ArtifactRow,
    asked: ElementAskInput
  ) => {
    const mixed = asked.questions.find(
      (one) =>
        new Set(one.options.map((option) => option.set === undefined)).size > 1
    );
    if (mixed) {
      return problem(400, {
        code: "artifact-ask-mixed",
        detail: `"${mixed.question}" gives some options a set and some none: give every option a set, or none.`,
      });
    }
    const wholeWithSets = asked.questions.find(
      (one) => !one.element && one.options.some((option) => option.set)
    );
    if (wholeWithSets) {
      return problem(400, {
        code: "artifact-ask-set-whole",
        detail: `"${wholeWithSets.question}" asks about the whole layout, which takes no set: name its element, or give its options as words.`,
      });
    }
    // Each element looked for on the page as the panel draws it now: one
    // it doesn't have is the agent's to name again, and where each stands
    // is kept, for the question to ask there if it goes later.
    const elements = asked.questions.flatMap((one) =>
      one.element ? [one.element] : []
    );
    const found =
      elements.length > 0
        ? await deps.findOn(
            instance,
            row,
            elements,
            new AbortController().signal
          )
        : null;
    const missing = elements.flatMap((element, at) => {
      const one = found?.found[at];
      return one && "like" in one ? [{ ...element, like: one.like }] : [];
    });
    if (missing.length > 0) {
      return problem(409, {
        code: "artifact-ask-no-element",
        detail: elementAskWords.noSuchElement(row.name, missing),
      });
    }
    const nearOf = (element: AskedElement) => {
      const one = found?.found[elements.indexOf(element)];
      return one && "near" in one && one.near.length > 0
        ? { near: one.near }
        : {};
    };
    return { nearOf };
  };

  /** `artifact_show`'s show ({@link show}), the agent's once every design it shows is built: a quick pick waits in the composer alone, so the agent's show of one leaves the panel as it is. */
  const shownOrParked = async (
    row: ArtifactRow,
    panel: string,
    card: string | null,
    by: PanelHand
  ): ReturnType<typeof show> => {
    if (by === "person") {
      return await show(row, panel, card);
    }
    // Another session's in this panel is still that session's to be handed, once.
    const why =
      (await pageUnbuilt(row)) ??
      (row.instanceId === panel
        ? null
        : await unbuilt.changedOnceBuilt(row, () => Promise.resolve()));
    return why === null
      ? await unbuilt.onceBuilt(row, async () =>
          parkedOn(row).length > 0
            ? {
                opened: false,
                started: true,
                why: artifactToolWords.inComposer,
              }
            : await show(row, panel, card)
        )
      : { opened: false, started: true, why };
  };

  /** What `row` stands at, as one string that differs once it changed: a page's revision, a canvas's scene, a design's build and last edit, a folder's files. */
  const standingOf = (row: ArtifactRow): string => {
    const meta = docMeta(docs.doc(row.id));
    const graph = meta.get("graph");
    return JSON.stringify([
      row.revision,
      meta.get("sceneVersion") ?? null,
      graph ? [graph.build, graph.editedAt ?? null] : null,
      meta.get("folderKey") ?? null,
    ]);
  };

  /** Whether `row` is put to the person (needs.ts `asks`): not a draft, handed up or held, an option's media or gone, a pick or a judgement with its ask. */
  const putToPerson = (row: ArtifactRow): boolean => {
    const facts = withMedia(row, factsOf(row));
    return (
      !(facts.draft || facts.handed || facts.media) &&
      facts.gone === null &&
      (row.does === "pick" || row.does === "judge") &&
      row.ask.trim() !== ""
    );
  };

  /**
   * The picks artifact `row` puts to the person ({@link parkedOf}): its
   * graph's directions, or its cards he decides. Each names the session
   * that asks: its maker, or, on a row made before its maker was kept, the
   * session whose panel holds it. A row with neither (a project's page
   * whose session is gone) parks in no composer.
   */
  const parkedOn = (row: ArtifactRow, every = false): ParkedItem[] => {
    const asker = row.madeBy ?? row.instanceId;
    const spec =
      row.kind === "component" && "path" in row.source
        ? canvasOf(row.source.path ?? "").spec
        : null;
    const directions = distinctDirections(directionsPut(spec ?? {}));
    const cards = choicesAsked(row).flatMap((one) =>
      one.card ? [one.card] : []
    );
    if (
      asker === null ||
      pickOpened(directions.length, cards.length) === null ||
      (row.pick !== "quick" && !every) ||
      !putToPerson(row)
    ) {
      return [];
    }
    const doc = docs.doc(row.id);
    const state = stateOf(doc);
    const asked = questionsFrom(row, doc, [], { asked: true });
    const back = getMeta(doc, "questionsBack") ?? {};
    const stateNow = (key: string): ParkedState =>
      asked.find((question) => question.key === key)?.state ?? "open";
    const since = getMeta(doc, "asked")?.since;
    const at: ParkedOn = {
      artifact: { id: row.id, name: row.name, title: row.title },
      askedAt: (key) => back[key] ?? row.createdAt.toISOString(),
      askedBy: asker,
      since: (key) => (since && stateNow(key) !== "changing" ? { since } : {}),
      step: stoodOn(row, asker, getMeta(doc, "asked")?.step),
      stateOf: stateNow,
    };
    if (directions.length >= 2) {
      return [parkedPick(row, directions, spec?.named, state, at)];
    }
    const elsewhere = deps.decides.routedOff(row.id);
    const { shared, shows } = showsOn(row);
    return cards
      .filter((card) => !elsewhere.has(card.id))
      .map((card) =>
        parkedCard(
          row,
          card,
          { shared: shared[card.id] ?? [], shows: shows[card.id] ?? {} },
          state,
          at
        )
      );
  };

  /** What every pick of one artifact shares: the artifact, when it was put and by whom, and each question's state by its key. */
  interface ParkedOn {
    artifact: ParkedItem["artifact"];
    /** When a question was put: as it was last back on his list (`meta.questionsBack`), else as the artifact was made. */
    askedAt: (key: string) => string;
    askedBy: string;
    /** What changed, on a question that is back: nothing of one being changed again, which that is no news of. */
    since: (key: string) => Pick<ParkedItem, "since">;
    stateOf: (key: string) => ParkedState;
    step: Pick<ParkedItem, "step">;
  }

  /** His dismissal of a pick, as `entry` keeps it (core choices.ts `ChoiceEntry.dismissed`); null while it is none. */
  const dismissedOf = (
    entry: ChoiceEntry | undefined
  ): ParkedItem["dismissed"] =>
    entry?.dismissed
      ? { at: entry.at, note: noteText(entry.note) ?? "" }
      : null;

  /** His answer to a pick in his own words, as `entry` keeps it (core choices.ts `ownWordsEntry`); null while it is none. */
  const wordsOf = (entry: ChoiceEntry | undefined): ParkedItem["words"] => {
    const words = noteText(entry?.note);
    return entry?.ownWords && words ? { at: entry.at, words } : null;
  };

  /** The size direction `one` of design graph `row` draws at, by what its Preview reserves (core `reservedShape`): its story, else its file's first as the build holds it; none where nothing has drawn it. */
  const directionSize = (
    row: ArtifactRow,
    one: CanvasDirection,
    asked: string | null
  ): Pick<ParkedDirection, "size"> => {
    const build = deps.builtMedia(row.id);
    const story =
      asked ??
      (build?.state === "built"
        ? Object.keys(build.stories[one.file] ?? {})[0]
        : undefined);
    const [shape, ...more] = story
      ? (reservedShape(
          { shapes: shapesOf(row), ...(build ? { build } : {}) },
          {
            args: one.args,
            by: null,
            stories: [fileStoryRef(one.file, story)],
            width: null,
          }
        )?.parts ?? [])
      : [];
    return shape && more.length === 0 ? { size: shape } : {};
  };

  /** A design graph's pick between `directions` (core parked.ts `ParkedPick`). */
  const parkedPick = (
    row: ArtifactRow,
    directions: CanvasDirection[],
    stories: CanvasSpec["named"],
    state: Readonly<Record<string, ChoiceEntry>>,
    on: ParkedOn
  ): ParkedItem => {
    const kept: ChoiceEntry | undefined = state.picked;
    const value = kept?.value;
    const picked =
      typeof value === "string" &&
      directions.some((one) => directionKey(one) === value)
        ? value
        : null;
    const judged = on.stateOf("judge");
    const words = wordsOf(kept);
    return {
      kind: "directions",
      key: "judge",
      artifact: on.artifact,
      askedAt: on.askedAt("judge"),
      askedBy: on.askedBy,
      dismissed: dismissedOf(kept),
      words,
      ...on.since("judge"),
      ask: row.ask,
      path: "path" in row.source ? (row.source.path ?? "") : "",
      pick: row.pick === "quick" ? "quick" : "enlarged",
      directions: directions.map((one) => {
        const story = stories?.[one.file]?.[0] ?? null;
        return {
          file: one.file,
          key: directionKey(one),
          name: one.name,
          line: one.line,
          story,
          ...(one.answer === undefined ? {} : { answer: one.answer }),
          ...(one.args ? { args: one.args } : {}),
          ...(one.recommended ? { recommended: true } : {}),
          ...directionSize(row, one, story),
        };
      }),
      picked,
      pickedAt: picked && kept ? kept.at : null,
      ...on.step,
      // Open until a direction is picked or he answers in his own words: a note or a value alone answers his judgement, not the pick.
      state:
        picked === null && words === null && judged === "answered"
          ? "open"
          : judged,
    };
  };

  /** What each card of decision page `row` and its options show, as a composer draws it (option-shows.ts), by the card's id. */
  const showsOn = (row: ArtifactRow): Pick<ProgramRead, "shared" | "shows"> => {
    const program = programOf(row);
    if (program === undefined) {
      return { shared: {}, shows: {} };
    }
    const reads: ShowsReads = {
      build: deps.builtMedia,
      elements: (id) =>
        canvasEntries(docs, id).flatMap(({ el }) => (el.isDeleted ? [] : [el])),
      page: row.id,
      paths: keptImagePaths(program),
      pictures: store.pictures(row.id),
      row: (id) => mediaSeen(row, id),
      shapes: shapesOf,
    };
    return showsSent(readKept(program), reads);
  };

  /** Artifact `row` as a view outside its page frames it ({@link Artifacts.cardMedia}). */
  const mediaNow = (row: ArtifactRow): DecisionMedia => {
    const build =
      row.kind === "component"
        ? deps.lookBuild(row.id, "a card in the composer shows it")
        : undefined;
    // A build the hub holds is shown whatever its machine does (artifact-documents.ts `storedPiece`).
    const unavailable = build?.state === "built" ? null : deps.unavailable(row);
    const place =
      row.kind === "page" || row.kind === "canvas"
        ? `/__cawco/${row.kind}/${row.id}/`
        : (("path" in row.source ? row.source.path : undefined) ?? "/");
    return {
      id: row.id,
      kind: row.kind,
      revision: row.revision,
      ...serverSaid(row),
      ...(row.kind === "component" ? { shapes: shapesOf(row) } : {}),
      ...(build ? { build } : {}),
      ...(unavailable ? { unavailable } : { embed: place }),
    };
  };

  /** A decision card the person decides (core parked.ts `ParkedCard`). */
  const parkedCard = (
    row: ArtifactRow,
    card: DecisionCard,
    drawn: Pick<ParkedCard, "shared" | "shows">,
    state: Readonly<Record<string, ChoiceEntry>>,
    on: ParkedOn
  ): ParkedItem => {
    const entry: ChoiceEntry | undefined = state[card.id];
    const options = (entry?.options ?? []).filter((id) =>
      card.options.some((option) => option.id === id)
    );
    const note = entry?.note?.trim() ?? "";
    return {
      kind: "card",
      key: `card:${card.id}`,
      artifact: on.artifact,
      askedAt: on.askedAt(`${CARD_KEY}${card.id}`),
      askedBy: on.askedBy,
      dismissed: dismissedOf(entry),
      words: wordsOf(entry),
      ...on.since(`${CARD_KEY}${card.id}`),
      card,
      pick: row.pick === "quick" ? "quick" : "enlarged",
      ...drawn,
      ...on.step,
      answer:
        entry &&
        !entry.dismissed &&
        !entry.ownWords &&
        (pickMade(card, entry) || note !== "")
          ? { at: entry.at, options, note }
          : null,
      state: on.stateOf(`card:${card.id}`),
    };
  };

  /** What a hand of `row` carries of itself, by its kind ({@link Artifacts.handed}): its files, a sheet's drawn picture and its states files; refused as its read or its address refuses. */
  const handedOwn = async (
    instance: InstanceRow,
    row: ArtifactRow,
    base: string
  ) => {
    const files: HandedArtifactFile[] = [];
    const kept: {
      drawn: Buffer | null;
      files: HandedArtifactFile[];
      states: { files: string[]; workspace: string } | null;
    } = { drawn: null, files, states: null };
    if (row.kind === "canvas") {
      const { file, outline } = canvasFile(row.id);
      files.push(
        { name: `${base}.excalidraw`, bytes: jsonFile(file) },
        { name: `${base}.md`, bytes: Buffer.from(`${outline}\n`) }
      );
      return kept;
    }
    if (row.kind === "page") {
      const program = programOf(row);
      files.push(
        {
          name: `${base}.html`,
          bytes: store.htmlBytes(row.id),
        },
        ...(program === undefined
          ? []
          : [{ name: `${base}.oui`, bytes: Buffer.from(program) }]),
        { name: `${base}.json`, bytes: jsonFile(read(row, undefined, false)) }
      );
      return kept;
    }
    if (row.kind === "preview") {
      const file = previewHanded(instance, row, base);
      if (file instanceof ElysiaStatus) {
        return file;
      }
      files.push(file);
      return kept;
    }
    const sheet = sheetOf(row);
    // Drawn as it is handed up, by the hub itself: the hub holds the draw.
    const sheetRead = await readSheet(
      row,
      undefined,
      false,
      { render: true, png: true },
      deps.lifetime.signal
    );
    if (sheetRead instanceof ElysiaStatus) {
      return sheetRead;
    }
    const { png, ...answer } = sheetRead;
    files.push({
      name: `${base}.json`,
      bytes: jsonFile({
        ...answer,
        files: sheet?.files ?? [],
        sheet: getMeta(docs.doc(row.id), "sheet") ?? null,
      }),
    });
    kept.drawn = png ? Buffer.from(png, "base64") : null;
    kept.states = sheet && { files: sheet.files, workspace: sheet.workspace };
    return kept;
  };

  /**
   * A preview's handed file: what it stands as, and the pass the receiver
   * gets, minted once its session stands. Refused now, in its words, when
   * it has no address to open.
   */
  const previewHanded = (
    instance: InstanceRow,
    row: ArtifactRow,
    base: string
  ) => {
    const opens = deps.browse(instance, row);
    if (opens instanceof ElysiaStatus) {
      return opens;
    }
    const stands = {
      ...read(row, undefined, false),
      source: row.source,
      machine: machineOf(row),
    };
    const file: HandedArtifactFile = {
      name: `${base}.json`,
      bytes: async ({ session, machineId }) => {
        const pass = deps.browse(session, row, true);
        if (pass instanceof ElysiaStatus) {
          return pass;
        }
        const unreached = await deps.workspaceReach(pass.url, machineId);
        return jsonFile(
          unreached
            ? {
                ...stands,
                pass: null,
                reach: `${unreached}. What you have of it is this file and its latest picture, ${base}.png, when it has one; for more, ask your parent with handoff.`,
              }
            : {
                ...stands,
                pass: {
                  ...pass,
                  how: `Load url once in your own browser tool: it lets that browser into ${row.name} until expiresAt or your session ends; artifact_browse { id: "${row.id}" } gives you a fresh one.`,
                },
              }
        );
      },
    };
    return file;
  };

  /**
   * The artifact a show of `id` from session `instance` finds (`found`:
   * any of the fleet's for the person's, {@link showable}; its own, one it
   * made or its tree's for the agent's, {@link viewable}) and the row it
   * opens: the artifact a held next version is held for.
   */
  const shownTarget = (instance: InstanceRow, id: string, by: PanelHand) => {
    const found =
      by === "person" ? showable(instance, id) : viewable(instance, id);
    if (found instanceof ElysiaStatus) {
      return found;
    }
    const opens = found.heldFor === null ? found : db.get(found.heldFor);
    return opens
      ? { found, opens }
      : problem(404, {
          code: "artifact-unknown",
          detail: artifactToolWords.noArtifact(id),
        });
  };

  /**
   * What session `instance`'s panel shows once an artifact is removed:
   * what it showed, when that was another (`wasShown` false), its list
   * heard again; else the person's Remove shows its next newest artifact,
   * as closing a tab does, and the agent's delete closes the panel.
   */
  const shownAfterRemove = async (
    instance: InstanceRow,
    by: PanelHand,
    wasShown: boolean
  ): Promise<Removed["showing"]> => {
    if (!wasShown) {
      deps.relist(instance.id);
      const shown = deps.showing(instance.id);
      const now = shown === undefined ? undefined : db.get(shown);
      return now
        ? { id: now.id, kind: now.kind, name: now.name, title: now.title }
        : null;
    }
    const next = by === "person" ? nextNewest(instance) : undefined;
    if (next && (await deps.open(next)).ok) {
      return {
        id: next.id,
        kind: next.kind,
        name: next.name,
        title: next.title,
      };
    }
    deps.close(instance.id);
    return null;
  };

  /** Artifact `id` as the person acts on it in session `instanceId`'s panel, and that session while the hub keeps it: the session's own, a page of one it keeps no more among them; or the refusal. */
  const heldBy = (instanceId: string, id: string) => {
    const instance = deps.instance(instanceId);
    const row = instance ? own(instance, id) : db.get(id);
    if (row instanceof ElysiaStatus) {
      return row;
    }
    return row?.instanceId === instanceId
      ? { instance, row }
      : problem(404, {
          code: "artifact-unknown",
          detail: artifactToolWords.noArtifact(id),
        });
  };

  /** Pin `pinId` on an artifact session `instanceId` reads ({@link pinOf}), or the refusal of either. */
  const pinIn = (instanceId: string, pinId: string) => {
    const instance = sessionOf(instanceId);
    return instance instanceof ElysiaStatus ? instance : pinOf(instance, pinId);
  };

  /**
   * What a Send of `row` by its session does: a comment's Try again
   * (`body.pins`), its Ask again (`body.again`), else the page's Send
   * ({@link sendPage}); the refusal of any.
   */
  const sentAs = (
    instance: InstanceRow | undefined,
    row: ArtifactRow,
    body: SendBody,
    route: string
  ) => {
    if (body.pins) {
      return retry(row, new Set(body.pins));
    }
    if (body.again) {
      return askAgain(row, new Set(body.again));
    }
    // Whoever can take it now, as the hub's own Send of his answers goes; with nobody, its own session, whose refusal says why.
    const to = deps.answersTo(instance, row);
    if (!("nobody" in to)) {
      return sendPage(row, body, route, to);
    }
    return instance
      ? sendPage(row, body, route, { session: instance })
      : problem(409, { code: "page-unheard", detail: to.nobody });
  };

  /** Session `instanceId` and artifact `id` as it may change it ({@link revisable}); or why not. */
  const revisableBy = (instanceId: string, id: string) => {
    const instance = sessionOf(instanceId);
    if (instance instanceof ElysiaStatus) {
      return instance;
    }
    const row = revisable(instance, id);
    return row instanceof ElysiaStatus ? row : { instance, row };
  };

  /**
   * Design graph `target` at its new canvas address (`at`): its next
   * revision, shown again where the panel shows it once its build draws
   * what it names, or why it isn't (`unbuilt`). An update of what the
   * panel shows, not a show of it: a tab that closed it stays closed
   * (dashboard preview/closed-here.ts).
   */
  const canvasMoved = async (
    target: ArtifactRow,
    at: { machineId: string | null; source: PreviewSource }
  ) => {
    db.resource(target.id, at);
    const next = stillThere(
      db.update(target.id, {
        revision: target.revision + 1,
        updatedAt: new Date(),
      }),
      target.id
    );
    stampMeta(next, null);
    // Its new address may draw states files its build has none of.
    const why = await unbuilt.changedOnceBuilt(next, async () => {
      if (inPanel(next)) {
        await show(next, next.instanceId, null, true);
      }
    });
    return { next, ...(why === null ? {} : { unbuilt: why }) };
  };

  /**
   * `artifact_update` of a design folder with html, dir or directions
   * (component.ts `updateDesign`), the canvas's edges, groups or dials
   * beside them: its files changed in place, where its stage serves them
   * live, so the person's open panel takes them by its HMR, his picks and
   * pins kept; a new revision, shown again, only where its pages or spec
   * moved its canvas's address. Answers its stage after its pages
   * compiled, every compile error in `errors`.
   */
  const designUpdate = async (
    instanceId: string,
    id: string,
    input: Pick<
      ArtifactInput,
      | "content"
      | "dials"
      | "dir"
      | "directions"
      | "edges"
      | "group"
      | "html"
      | "pick"
    >
  ) => {
    const asked = revisableBy(instanceId, id);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    const { instance, row } = asked;
    const answer = await changedBy(instance, row, async (target) => {
      const changed = await updateDesign(instance, target, input);
      if (changed instanceof ElysiaStatus) {
        return changed;
      }
      const { next } = changed.moved
        ? await canvasMoved(target, {
            machineId: changed.machineId,
            source: changed.source,
          })
        : { next: target };
      const written: DesignChanged = {
        ...heldId(next),
        revision: next.revision,
        stage: stageSaid(changed.state),
        errors: errorsSaid(changed.state.errors),
        hint: designHint(changed.spec.content),
      };
      return written;
    });
    if (!(answer instanceof ElysiaStatus)) {
      askedNow(instance, row.id);
      wroteNow(instance, row.id);
    }
    return answer;
  };

  /**
   * The design graphs a decision page open on a screen now shows (its
   * doc has a client), each in the version it draws: their builds are
   * looked at while it is open (stage-builds.ts), so an edit reaches its
   * Previews.
   */
  const shownDesigns = (): string[] => {
    const shown: string[] = [];
    // From the docs open on a screen, never every artifact: each look
    // (every 2 s) read and decoded every row the hub ever kept, the
    // hub's longest work in most minutes (2,231 rows, 6.4 s of 30 s on a
    // copy of the live database, 2026-12-10).
    for (const pageId of docs.viewed()) {
      const page = db.get(pageId);
      if (!page || page.heldFor !== null) {
        continue;
      }
      if (page.kind === "component") {
        shown.push(page.id);
        continue;
      }
      for (const id of piecesShown(page)) {
        const row = mediaSeen(page, id);
        if (row?.kind === "component") {
          shown.push(row.id);
        }
      }
    }
    return shown;
  };

  return {
    /** A message that carried errors of artifact `id` was read, or never will be (sends.ts `publishSend`): the page they stand on says which. */
    errorsSendMoved,
    /** Artifact `id`'s build moved (stage-builds.ts): a design that waited on it is handed over (unbuilt.ts). */
    designBuilt: unbuilt.built,
    /** Artifact `id`'s code no longer builds, for `why`, which its session is told while its last build stands; null: it builds again (stage-builds.ts). */
    designFailing: (id: string, why: string | null): void => {
      const row = db.get(id);
      if (!row || (getMeta(docs.doc(id), "unbuildable") ?? null) === why) {
        return;
      }
      docs.transact(id, "hub", (doc) => {
        const meta = docMeta(doc);
        if (why === null) {
          // The same failure met again is news again.
          const told = artifactToolWords.unbuildableTold(
            meta.get("unbuildable") ?? ""
          );
          const errorsHeard = meta.get("errorsHeard") ?? [];
          meta.set(
            "errorsHeard",
            errorsHeard.filter((key) => !key.endsWith(told))
          );
          meta.delete("unbuildable");
        } else {
          meta.set("unbuildable", why);
        }
      });
      if (errorsOwed(row, docs.doc(id)).length > 0) {
        marked(id);
      }
    },
    /** Artifact `id`'s files stand as `files` says, against the build its graph is drawn from (core doc-meta.ts `graph`); `edited`, an edit moved them under an open panel just now (stage-builds.ts). */
    designStands: (id: string, files: string, edited: boolean): void => {
      const graph = getMeta(docs.doc(id), "graph");
      if (!(db.get(id) && graph) || (graph.files === files && !edited)) {
        return;
      }
      docs.transact(id, "hub", (doc) => {
        setMeta(doc, "graph", {
          ...graph,
          files,
          ...(edited ? { editedAt: Date.now() } : {}),
        });
      });
    },
    /** Artifact `id`'s graph is drawn from build `key`, just made of its files as they stand. */
    designGraphed: (id: string, key: string): void => {
      if (db.get(id)) {
        docs.transact(id, "hub", (doc) => {
          const editedAt = getMeta(doc, "graph")?.editedAt;
          if (getMeta(doc, "graph")?.build !== key) {
            // Heard of the code before it: the same words met in this one are news.
            const meta = docMeta(doc);
            meta.set(
              "errorsHeard",
              heardStanding(
                meta.get("errorsHeard") ?? [],
                meta.get("stage")?.errors ?? []
              )
            );
          }
          setMeta(doc, "graph", {
            build: key,
            files: key,
            ...(editedAt === undefined ? {} : { editedAt }),
          });
        });
      }
    },
    /**
     * The designs the hub holds nothing to draw the graph of, that aren't
     * known not to build (design-backfill.ts): `waited`, each that waits on
     * the person, then each with a question he never answered or a change he
     * never looked at, which its session's end or next turn took off Needs
     * you ({@link mayWait}); and the `rest` worked on within
     * {@link HELD_BUILT_MS}, the newest first. Any older is built as it is
     * opened.
     */
    unbuiltDesigns: (): { rest: ArtifactRow[]; waited: ArtifactRow[] } => {
      const since = Date.now() - HELD_BUILT_MS;
      const asking: ArtifactRow[] = [];
      const unanswered: ArtifactRow[] = [];
      const rest: ArtifactRow[] = [];
      for (const row of db.components()) {
        if (
          sheetOf(row) === null ||
          graphBuildOf(row) !== null ||
          unbuildable(row.id) !== null
        ) {
          continue;
        }
        if (waitsOnPerson(row)) {
          asking.push(row);
        } else if (mayWait(row, withMedia(row, factsOf(row)))) {
          unanswered.push(row);
        } else if (row.updatedAt.getTime() > since) {
          rest.push(row);
        }
      }
      return { waited: [...asking, ...unanswered], rest };
    },
    /**
     * Session `id`'s turn ended: each design that may have moved is built as
     * it left it (stage-builds.ts `turned`), so a person who opens one next
     * finds it so: one that waits on him or stands on a screen at once, any
     * other where nobody waits on it. Those are the ones drawn from the folder it works in,
     * whoever made them where that is a workspace, its own alone; and the
     * design folders it made or holds. One it holds that is drawn from
     * another session's workspace is built as that session's turn ends: it
     * may stand half changed until then (2026-12-26: a design was built in
     * the middle of its maker's rebase, by the end of its holder's turn).
     */
    turnBuilt: (id: string): void => {
      const session = deps.instance(id);
      if (!session) {
        return;
      }
      const shown = new Set(shownDesigns());
      const folder = deps.places.sessionPlace(session).id;
      const inFolder =
        workspaceIdKindOf(folder) === "clone" ? db.previewing(folder) : [];
      const its = new Map(
        [...db.ofInstance(id), ...db.ofMaker(id), ...inFolder].map((row) => [
          row.id,
          row,
        ])
      );
      for (const row of its.values()) {
        const tree = sheetOf(row)?.workspace;
        const moved =
          tree !== undefined &&
          (tree === folder || workspaceIdKindOf(tree) === "design");
        if (moved && !row.heldFor) {
          deps.turnedBuild(row.id, shown.has(row.id) || waitsOnPerson(row));
        }
      }
    },
    /** Artifacts `ids`' machine or workspace came or went: the designs among them that wait on a build are asked it again (unbuilt.ts). */
    designsAsked: unbuilt.asked,
    /** Every decision page showing artifact `row` takes its media again when what it draws moved ({@link versionMoved}). */
    versionMoved,
    /** {@link versionMoved} of many rows at once, the decision pages read once ({@link versionsMoved}). */
    versionsMoved,

    /** The artifacts a session can name by a name or a handle (access.ts `nameable`): what places.ts reads a handle among. */
    nameable,

    /** Folder preview `id`'s files: kept where the hub serves them, or why they can't be shown again (doc `meta.sourceGone`, {@link sourceSeen}). */
    folderFiles: (id: string): { gone: string | null; kept: boolean } => {
      if (store.hasFolder(id)) {
        return { kept: true, gone: null };
      }
      const gone = db.get(id)
        ? (docMeta(docs.doc(id)).get("sourceGone")?.why ?? null)
        : null;
      return { kept: false, gone };
    },

    /**
     * Needs you's artifacts (needs.ts): each waiting on the person, oldest
     * first, one put away with Not now marked `parked` until it is raised
     * again; and each artifact's
     * notice, its parts the person has not acknowledged, newest first.
     */
    needs: (): LaneRead => {
      const reader = sessionsReader();
      const acknowledged = deps.acknowledged();
      const marks = {
        parked: parkedNow(acknowledged),
        seen: new Set(acknowledged),
      };
      const needs: ArtifactNeedsRead["needs"] = [];
      const notices: ArtifactNeedsRead["notices"] = [];
      // Those that may wait (db `mayWait`): each read from its row and doc
      // alone (needs.ts `mayWait`, no other row's media or held version) and
      // found not to is marked so, and read again once its row is written.
      const waitsNot: string[] = [];
      const rows = db.mayWait().filter((row) => {
        if (mayWait(row, factsOf(row, false))) {
          return true;
        }
        waitsNot.push(row.id);
        return false;
      });
      db.waitsNot(waitsNot);
      // Which of them a maker's change is held for, in one read.
      const heldNext = db.heldTargets();
      // Each of their sessions' pages, whose Canvases and Previews ask nothing of their own.
      const pages = Map.groupBy(
        db
          .ofInstances([
            ...new Set(
              rows.flatMap((row) =>
                row.kind === "page" || row.instanceId === null
                  ? []
                  : [row.instanceId]
              )
            ),
          ])
          .filter((row) => row.kind === "page"),
        (row) => row.instanceId
      );
      for (const row of rows) {
        const { need, notice } = laneEntryOf(
          row,
          withMedia(
            row,
            factsOf(row, heldNext.has(row.id)),
            pages.get(row.instanceId) ?? []
          ),
          reader,
          marks
        );
        if (need) {
          needs.push(need);
        }
        if (notice) {
          notices.push(notice);
        }
      }
      return {
        read: {
          needs: needs.sort((a, b) => a.raisedAt - b.raisedAt),
          notices: notices.sort((a, b) => b.at - a.at),
        },
        sessions: reader.sessions,
      };
    },

    /**
     * Whether artifact `id` stands otherwise in the lane now than in `last`,
     * the lane's last read ({@link needs}): its item and its notice read
     * again alone, its sessions as `last` read them. A change of its doc
     * that moves neither (a look, a cursor, ink that asks nothing) moves no
     * read of the whole lane; one that names a session `last` did not read
     * does.
     */
    laneMoved: (id: string, last: LaneRead): boolean => {
      const row = db.get(id);
      const reader = sessionsReader(last.sessions);
      const acknowledged = deps.acknowledged();
      const now =
        row && row.heldFor === null
          ? laneEntryOf(row, withMedia(row, factsOf(row)), reader, {
              parked: parkedNow(acknowledged),
              seen: new Set(acknowledged),
            })
          : {};
      return (
        reader.fresh() ||
        !Bun.deepEquals(
          now.need,
          last.read.needs.find((one) => one.artifactId === id)
        ) ||
        !Bun.deepEquals(
          now.notice,
          last.read.notices.find((one) => one.artifactId === id)
        )
      );
    },

    /** Whether session `id` reads otherwise now than the lane's last read read it ({@link readsOtherwise}). */
    readsOtherwise,

    /** The server artifact `id`'s source moved off, let go once nothing else shows it ({@link letGoMoved}). */
    letGoMoved,
    /**
     * Artifact rows gone (db `onArtifactsGone`, every way a row goes): each
     * one's facts let go, and the served preview's server it was served
     * from let go once no row is served from it, stopped now with a line in
     * the journal (kinds/preview.ts `letGoServer`).
     */
    artifactsGone: (gone: readonly GoneArtifact[]): void => {
      // An artifact and its held next version on one server stop it once.
      const servers = new Set<string>();
      for (const { id, machineId, name, source } of gone) {
        factsKept.delete(id);
        const server = serverOf(source);
        const key = server && `${machineId}:${server.workspace}@${server.port}`;
        if (key && !servers.has(key)) {
          servers.add(key);
          letGoServer(machineId, source, `${name} (${shortId(id)}) deleted`);
        }
      }
    },

    /** Whether a create is making a preview from workspace `id` now, its row not yet written ({@link makingIn}). */
    makingFrom: (id: string): boolean => makingIn.has(id),

    placeOnSteps,

    /**
     * Of `served` (the artifacts a workspace serves: workspaces.ts
     * `servedFrom`), each one waiting on the person ({@link
     * waitsOnPerson}), a held next version as the artifact it is held for,
     * and every decision page waiting on him that shows one of them as a
     * Canvas or Preview piece: what a workspace's archive or discard on
     * purpose refuses on. Nothing here holds a workspace.
     */
    waitingOnPerson: (served: readonly ArtifactRow[]): ArtifactRow[] => {
      if (served.length === 0) {
        return [];
      }
      const pages = pagesShowing();
      const onPerson = new Map<string, ArtifactRow>();
      for (const one of served) {
        const id = one.heldFor ?? one.id;
        const shown = db.get(id) ?? one;
        if (waitsOnPerson(shown)) {
          onPerson.set(id, shown);
        }
        for (const page of pages.get(id) ?? []) {
          if (waitsOnPerson(page)) {
            onPerson.set(page.id, page);
          }
        }
      }
      return [...onPerson.values()];
    },

    /**
     * Keeps up each live stage on a machine in `online` that serves the
     * person an artifact waiting on him, itself or by a decision page
     * showing it (preview.ts `waitingStages`): a preview's server or a
     * sheet's stage, a design graph's among them, its idle time restarted
     * (agent stage.ts `used`), so it never sleeps for want of use under
     * something he has yet to answer while its maker is awake. One asleep
     * (its machine's 8 live previews, agent stage.ts `roomFor`) is woken by
     * his next open, never here. On
     * 2026-11-08 the frames of plan page fdbe3bf8 were asleep when he
     * opened it; on 2026-11-21 design graph 4a3c2d92 was dark, its sheet
     * no server. Each stage is asked once per {@link KEEP_UP_MS}, a third of what puts it to sleep:
     * the stage logs a line for a use after a quiet minute (the workspace
     * sweep, workspace-retire.ts, comes every minute and would say so every
     * minute). One whose workspace is not active has nothing to run in;
     * one whose maker sleeps sleeps with it and starts again on its next
     * open (preview.ts `makerAwake`).
     */
    keepWaitingUp: (online: ReadonlySet<string>): void => {
      const up = waitingStages(online);
      for (const key of keptUpAt.keys()) {
        if (!up.has(key)) {
          keptUpAt.delete(key);
        }
      }
      const now = Date.now();
      for (const [key, keep] of up) {
        if (now - (keptUpAt.get(key) ?? 0) >= KEEP_UP_MS) {
          keptUpAt.set(key, now);
          deps.lifetime.fork(
            "keeping a waiting stage up",
            Effect.tryPromise(() => keep())
          );
        }
      }
    },

    /** The person's pointer, focus or press is on something that opens artifact `id`: what the open would wait on is made ready (preview.ts `wakeAhead`). One that is gone wakes nothing. */
    wakeAhead: (id: string): { ok: true } => {
      const row = db.get(id);
      if (row) {
        wakeAhead(row);
      }
      return { ok: true };
    },

    builtShown: shownDesigns,

    /** Whether the person had artifact `id` on screen at or after `at` (ms epoch). */
    lookedSince: (id: string, at: number): boolean => {
      const row = db.get(id);
      const looked = row ? factsOf(row).lookedAt : null;
      return looked !== null && Date.parse(looked) >= at;
    },

    /**
     * Whether session `instanceId` asked artifact `id` in the turn that
     * followed the end at `before` (null: its first): its create, revision
     * or show came after it.
     */
    askedIn: (id: string, instanceId: string, before: Date | null): boolean => {
      const row = db.get(id);
      const asked = row ? askOf(row, factsOf(row)) : null;
      return (
        asked?.by === instanceId &&
        (before === null || asked.at > before.toISOString())
      );
    },

    /**
     * What session `instanceId` waits on the person for through the
     * artifacts it made into another session's panel (answer-waits.ts,
     * work-items.ts `onAnswer`): each that asks him to
     * pick or judge and is handed up unopened to a holder that still takes
     * turns (its move: show it, or tell this maker), or that waits on him
     * there ({@link waitsOnPerson}); at its first open card.
     */
    madeWaiting: (
      instanceId: string
    ): {
      artifactId: string;
      card: string | null;
      since: number | null;
      title: string;
    }[] =>
      db
        .ofMaker(instanceId)
        .filter((row) => {
          if (row.instanceId === instanceId) {
            return false;
          }
          const owner = holder(row);
          const handedAsks =
            factsOf(row).handed &&
            (row.does === "pick" || row.does === "judge") &&
            row.ask.trim() !== "" &&
            !!owner &&
            !actsNoMore(owner);
          return handedAsks || waitsOnPerson(row);
        })
        .map((row) => {
          const { asked, firstOpen } = factsOf(row);
          return {
            artifactId: row.id,
            card: firstOpen,
            since: asked ? Date.parse(asked.at) : null,
            title: row.title,
          };
        }),

    /**
     * The artifacts session `makerId` made into `holderId`'s panel that
     * `holderId` has not opened: handed up, or opened with a change of the
     * maker's held as its next version. What a report to `holderId` lists
     * (core `handedInReport`).
     */
    handedUnopened: (
      holderId: string,
      makerId: string
    ): { ask: string; does: string; id: string; title: string }[] =>
      db
        .ofMaker(makerId)
        .filter(
          (row) =>
            row.instanceId === holderId &&
            (factsOf(row).handed || db.heldOf(row.id)?.madeBy === makerId)
        )
        .map((row) => {
          const now = newestVersion(row);
          return { id: row.id, title: now.title, does: now.does, ask: now.ask };
        }),

    /** Whether question `key` of artifact `id` is one to put to the person still: open, or off his list ({@link QuestionState}). */
    asksStill: (id: string, key: string): boolean => {
      const row = db.get(id);
      return (
        !!row &&
        questionsAsked(row).some(
          (one) =>
            one.key === key &&
            (one.state === "open" || one.state === "changing")
        )
      );
    },

    /** The open question `asked` names for session `instanceId`, as `question_close` names one: what it may take off the person's list for a while (changing.ts `until`). */
    openQuestion: (instanceId: string, asked: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const asking = questionNamed(instance, asked);
      if (asking instanceof ElysiaStatus) {
        return asking;
      }
      const { question, row } = asking;
      if (question.state !== "open" && question.state !== "changing") {
        return problem(409, {
          code: "artifact-question-closed",
          detail: `${question.link} waits on nobody: it is ${question.state}.`,
        });
      }
      const open: ArtifactQuestion = {
        artifactId: row.id,
        key: question.key,
        link: question.link,
      };
      return open;
    },

    /** Question `key` of artifact `id` as asked; undefined when it asks no such one. */
    questionWords: (id: string, key: string): string | undefined => {
      const row = db.get(id);
      return row && questionsAsked(row).find((one) => one.key === key)?.words;
    },

    /** The person's comments on artifact `id` a session heard since `since` (ms epoch), each as they last wrote there. */
    commentsSince: (id: string, since: number): ChangingComment[] => {
      if (!db.get(id)) {
        return [];
      }
      const from = new Date(since).toISOString();
      return [...readPins(docs.doc(id)).values()]
        .sort((a, b) => a.number - b.number)
        .flatMap((pin): ChangingComment[] => {
          const last = pin.thread.findLast(
            (entry) =>
              entry.by === "person" &&
              entry.sentAt !== undefined &&
              entry.sentAt >= from
          );
          return last ? [{ pin: `${id}/${pin.number}`, words: last.text }] : [];
        });
    },

    /** What artifact `id` stands at, to tell later whether it changed since ({@link changedSince}); null for one that is gone. */
    standing: (id: string): string | null => {
      const row = db.get(id);
      return row ? standingOf(row) : null;
    },

    /**
     * Whether artifact `id` changed since it stood at `stood`, as far as the
     * hub knows: a design's files and a server's move with no word to it
     * until the next build or look.
     */
    changedSince: (id: string, stood: string): boolean => {
      const row = db.get(id);
      return row !== null && row !== undefined && standingOf(row) !== stood;
    },

    /**
     * Questions `keys` of artifact `id` are back on the person's list
     * (changing.ts), raised anew now, asked at no step of its writer's plan,
     * which may have been ticked meanwhile (needs.ts rule 2): put there by
     * its session, `since` what it says changed, or by itself, `said` what
     * the hub knows of that, if anything.
     */
    questionsBack: (
      id: string,
      keys: readonly string[],
      by: { since: string } | { said: string | undefined }
    ): void => {
      const row = db.get(id);
      if (!row) {
        return;
      }
      const was = askOf(row, factsOf(row));
      const at = new Date().toISOString();
      docs.transact(id, "hub", (doc) => {
        const meta = docMeta(doc);
        meta.set("questionsBack", {
          ...meta.get("questionsBack"),
          ...Object.fromEntries(keys.map((key) => [key, at])),
        });
        if (was) {
          const since = "since" in by ? by.since : by.said;
          meta.set("asked", {
            by: was.by,
            at,
            ...(since ? { since } : {}),
            ...("since" in by ? {} : { back: true }),
          });
        }
        meta.set("revisedAt", at);
      });
      deps.needsMoved();
      deps.questionsMoved(id);
    },

    /**
     * `since` of `artifact_update` or `artifact_show`: the session puts
     * artifact `asked`'s questions to the person again with what changed,
     * those off his list back on it (changing.ts `again`).
     */
    askedSince: (
      instanceId: string,
      asked: string,
      since: string
    ): AnyProblem | undefined => {
      const instance = sessionOf(instanceId);
      const row =
        instance instanceof ElysiaStatus ? instance : readable(instance, asked);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      if (deps.changing.again(row.id, since)) {
        return;
      }
      const was = askOf(row, factsOf(row));
      if (was) {
        docs.transact(row.id, "hub", (doc) =>
          setMeta(doc, "asked", { ...was, since })
        );
        deps.questionsMoved(row.id);
      }
    },

    /** What artifact `id` waits on the person for now; null when nothing, or no artifact. */
    pending: (id: string): ArtifactPending | null => {
      const row = db.get(id);
      return row ? pendingFor(row) : null;
    },

    /**
     * Session `instanceId`'s turn ended at `endedAt`, the one before it at
     * `before` (server.ts, at every result, on every harness). Each ask it
     * made before this turn began, still asked, with nothing of its plan
     * waiting on it, is one it moved on from (needs.ts rule 2): this turn
     * was its next. A session whose work item is live moves on from none:
     * its item rests on them ({@link ArtifactServiceDeps.itemLive}); nor
     * from an artifact another session made whose item is live, which it
     * showed for that maker: the ask stands while its maker works, whoever
     * showed it.
     */
    turnEnded: (
      instanceId: string,
      before: Date | null,
      endedAt: Date
    ): void => {
      const writer = deps.instance(instanceId);
      if (!before || (writer && deps.itemLive(writer))) {
        return;
      }
      const from = before.toISOString();
      const steps = deps.steps(instanceId);
      let moved = false;
      // Only one that may wait is pending for anyone (`pendingFor`).
      for (const row of db.mayWait()) {
        const facts = factsOf(row);
        const asked = askOf(row, facts);
        if (
          !asked ||
          asked.by !== instanceId ||
          asked.movedAt ||
          asked.back ||
          asked.at >= from ||
          planHolds(row.id, asked, steps) ||
          makerWorks(row, instanceId) ||
          !pendingFor(row)
        ) {
          continue;
        }
        const next: ArtifactAsked = {
          ...asked,
          movedAt: endedAt.toISOString(),
        };
        docs.transact(row.id, "hub", (doc) => setMeta(doc, "asked", next));
        moved = true;
      }
      if (moved) {
        deps.needsMoved();
      }
    },

    /**
     * Session `instanceId`'s work item ended: each artifact it made for its
     * own reading (`meta.reading`) goes ({@link discard}), so a probe or a
     * states check of its own never outlives its work. One the session
     * made and handed up stays, its tree's to go on writing.
     */
    itemEnded: (instanceId: string): void => {
      for (const row of db.ofInstance(instanceId)) {
        if (factsOf(row).reading) {
          dropReading(row);
        }
      }
    },

    /**
     * The hub started: each reading whose maker's work item had ended
     * already goes ({@link discard}), those it kept before readings went
     * with their maker's item included. Only a session's own artifacts in
     * its own panel are read for the mark, so one walk of the rows and one
     * doc per ended maker's own.
     */
    readingsLeft: async (): Promise<void> => {
      const judged = new Map<string, boolean>();
      const ended = (id: string): boolean => {
        let over = judged.get(id);
        if (over === undefined) {
          const maker = deps.instance(id);
          over = !!maker && deps.itemEnded(maker);
          judged.set(id, over);
        }
        return over;
      };
      for await (const row of everyArtifact()) {
        if (
          row.instanceId !== null &&
          (row.madeBy ?? row.instanceId) === row.instanceId &&
          ended(row.instanceId) &&
          factsOf(row).reading
        ) {
          dropReading(row);
        }
      }
    },

    /** The whole id of the artifact a session names by its name, handle or id ({@link whole}). */
    named: (instanceId: string, asked: string) => namedIn(instanceId, asked),

    /**
     * Card `card` of page `artifactId` as a wait reads it (task-waits.ts
     * `settled`): its question, whether the page asks it, and the pick it
     * holds (core `pickMade`) as its value, the options picked or the value
     * set; null while unpicked. Undefined once the page is deleted.
     */
    waitCard: (
      artifactId: string,
      card: string
    ):
      | {
          asked: boolean;
          page: string;
          picked: readonly string[];
          question: string;
          value: string | null;
        }
      | undefined => {
      const page = db.get(artifactId);
      if (!page) {
        return;
      }
      const asked = choicesAsked(page).find((choice) => choice.id === card);
      const entry = stateOf(docs.doc(artifactId))[card];
      const picked = !!asked && pickMade(asked.card, entry);
      let value: string | null = null;
      if (picked && entry) {
        if (entry.ownWords) {
          value = entry.note ?? "";
        } else {
          value =
            entry.options.length > 0
              ? entry.options.join(", ")
              : JSON.stringify(entry.value);
        }
      }
      return {
        page: page.name,
        question: asked?.card?.question ?? card,
        asked: !!asked,
        picked: picked && entry ? entry.options : [],
        value,
      };
    },

    /** Pin `number` of artifact `artifactId` as a wait reads it: what it stands on, and whether it is resolved; undefined when it is gone. */
    waitPin: (
      artifactId: string,
      number: number
    ): { label: string; resolved: boolean } | undefined => {
      if (!db.get(artifactId)) {
        return;
      }
      const pin = [...readPins(docs.doc(artifactId)).values()].find(
        (one) => one.number === number
      );
      return pin
        ? { label: pinName(pin), resolved: !!pin.resolvedAt }
        : undefined;
    },

    /** The cards page `artifactId` asks, by id. */
    waitCards: (
      artifactId: string
    ): { id: string; options: readonly string[] }[] => {
      const page = db.get(artifactId);
      return page
        ? choicesAsked(page).map((choice) => ({
            id: choice.id,
            options: choice.card?.options.map((option) => option.id) ?? [],
          }))
        : [];
    },

    /**
     * The page a wait names, by its name, handle or id: among what session
     * `instanceId` may name ({@link whole}), or, for the dashboard (null),
     * any of the project's pages. A refusal in words when it names none.
     */
    waitPage: (
      instanceId: string | null,
      projectId: string,
      asked: string
    ): { id: string; name: string } | string => {
      try {
        const id = instanceId
          ? namedIn(instanceId, asked)
          : artifactNamed(asked, () => db.ofProject(projectId));
        if (id instanceof ElysiaStatus) {
          return id.response.detail;
        }
        const page = db.get(id);
        return page
          ? { id: page.id, name: page.name }
          : `No page ${asked} is in the project.`;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },

    /**
     * The pin whose thread session `instanceId` last heard a person's words
     * from, at or after `since` (ms epoch): the pin thread an ask it acts on
     * came from (tasks.ts `found_in`). Undefined when none.
     */
    askedFromPin: (
      instanceId: string,
      since: number
    ): { artifactId: string; number: number } | undefined => {
      const told = db.ofInstance(instanceId).flatMap((row) =>
        [...readPins(docs.doc(row.id)).values()].flatMap((pin) =>
          pin.thread.map((entry) => ({
            artifactId: row.id,
            number: pin.number,
            at: entry.sentAt ? Date.parse(entry.sentAt) : Number.NaN,
          }))
        )
      );
      const [newest] = told
        .filter((one) => one.at >= since)
        .sort((a, b) => b.at - a.at);
      return newest && { artifactId: newest.artifactId, number: newest.number };
    },

    /** Every artifact the session holds, newest first: its panel's menu, where each stays reachable. */
    list: (instanceId: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      deps.listing(instance);
      return db.ofInstance(instance.id).map(summaryOf);
    },

    /**
     * A conversation's artifacts, as its replies name them ({@link namedOf}),
     * and which of them its Library lists ({@link filesOf}). A conversation
     * the hub holds no row for (one stored on a machine, its machine there
     * or away) holds none: artifacts are kept by a session's row.
     */
    conversation: (instanceId: string): ConversationArtifacts => {
      const row = deps.instance(instanceId);
      if (!row) {
        return { artifacts: [], library: [] };
      }
      const under = underOf(row);
      return {
        library: filesOf(row, under).map(({ id }) => id),
        artifacts: namedOf(row, under).map(summaryOf),
      };
    },

    /**
     * Files' search over the artifacts Files lists ({@link filesOf}), by
     * the find engine's own matcher (find-names `matchOf`, what Find and the
     * composer's finder answer with): every word must match the name, the
     * kind words, or the words on its page, at the transcript's lower
     * weight. Best match first, then newest; a page that matched by its
     * words brings the words round the first hit (`excerptOf`).
     */
    search: (instanceId: string, q: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const query = parse(q);
      const rows = filesOf(instance);
      if (query.tokens.length === 0) {
        return rows.map((row): ArtifactHit => ({ id: row.id, excerpt: null }));
      }
      return rows
        .flatMap((row) => {
          const words = wordsOnPage(row);
          const match = matchOf(
            {
              asked: new Set([...KIND_WORDS.artifact, ...KIND_WORDS[row.kind]]),
              fields: [
                ...field("title", row.title),
                ...field("transcript", words),
              ],
            },
            query
          );
          if (match.score <= 0) {
            return [];
          }
          const excerpt =
            match.fields.includes("transcript") && query.words.length > 0
              ? excerptOf(words, query.words)
              : null;
          return [{ row, score: match.score, excerpt }];
        })
        .sort(
          (a, b) =>
            b.score - a.score ||
            b.row.createdAt.getTime() - a.row.createdAt.getTime()
        )
        .map(({ row, excerpt }): ArtifactHit => ({ id: row.id, excerpt }));
    },

    /**
     * A screen's thumbnail of a page or preview (the dashboard's pane takes
     * one per revision, from the page as it stands): kept beside the
     * artifact's files, the latest only, and named by the list from then on.
     * A canvas keeps its own picture. A page drawn in both schemes whose
     * screen sent the scheme it shows alone stands as that one picture until
     * the other is drawn here ({@link drawThumbnail}); the person's browser
     * never loads a copy of the page to draw it.
     */
    keepThumbnail: (
      instanceId: string,
      id: string,
      shot: {
        light: Uint8Array | null;
        dark: Uint8Array | null;
        single: boolean;
      }
    ) => {
      const reached = panelHeld(instanceId, id);
      if (reached instanceof ElysiaStatus) {
        return reached;
      }
      const { owner, row } = reached;
      if (row.kind === "canvas") {
        return problem(409, {
          code: "artifact-thumbnail-canvas",
          detail: `${row.name} is a canvas: it keeps its own picture.`,
        });
      }
      const kept = keepShot(id, {
        light: shot.light,
        dark: shot.single ? null : shot.dark,
      });
      if (kept instanceof ElysiaStatus) {
        return kept;
      }
      const missing = shot.single
        ? []
        : (["light", "dark"] as const).filter((scheme) => !shot[scheme]);
      if (missing.length > 0) {
        drawSoon(owner, row, missing);
      }
      return kept;
    },

    /**
     * The state the panel's Compare compares the person's live drawing
     * with, drawn by the stage's own render ({@link comparedStill}): its
     * picture and its parts. Only a component's.
     */
    comparedStill: async (
      instanceId: string,
      id: string,
      state: StateAsk,
      signal: AbortSignal
    ) => {
      const reached = panelHeld(instanceId, id);
      if (reached instanceof ElysiaStatus) {
        return reached;
      }
      const { row } = reached;
      if (row.kind !== "component") {
        return problem(409, {
          code: "artifact-compare-unfit",
          detail: `${row.name} is a ${row.kind}: only a component compares its states.`,
        });
      }
      return await comparedStill(row, state, signal);
    },

    /**
     * Files' word that a page has no thumbnail: drawn here in both schemes
     * ({@link drawThumbnail}), never by loading the page in the person's
     * browser. Answers once it is kept, with its record, or the refusal.
     */
    drawThumbnail: async (instanceId: string, id: string) => {
      const reached = panelHeld(instanceId, id);
      if (reached instanceof ElysiaStatus) {
        return reached;
      }
      const { owner, row } = reached;
      if (row.kind === "canvas") {
        return problem(409, {
          code: "artifact-thumbnail-canvas",
          detail: `${row.name} is a canvas: it keeps its own picture.`,
        });
      }
      return await drawThumbnail(owner, row, ["light", "dark"]);
    },

    /**
     * Keeps a still of each drawing a reply's block `block` (its fence's
     * program `source`) shows of the design or page `named` (its Preview,
     * `frame` naming one drawing or none for the design whole): the
     * stage's own drawing of the drawing's story, in each scheme, at the
     * width the block stands it at (core block-stills.ts), or the page's
     * picture as artifact_read draws it, kept by its key under the
     * artifact. A still already kept for the same version stays: a fence
     * written again word for word is the same version. Read as the reply
     * lands (block-stills.ts), so a replaced block stands as what its
     * design drew when that version was written. Nothing for a name no
     * design of the session has; a drawing the stage can't draw now is
     * left unkept, in words, for the caller to log.
     */
    keepBlockStills: async (
      instanceId: string,
      shown: BlockShown
    ): Promise<string[]> => {
      const instance = deps.instance(instanceId);
      if (!instance) {
        return [];
      }
      const row = namedOf(instance).find(
        (one) =>
          (one.kind === "component" || one.kind === "page") &&
          (one.name === shown.named || one.id === shown.named)
      );
      if (!row) {
        return [];
      }
      return row.kind === "page"
        ? await pageStills(instance, row, shown)
        : await designStills(instance, row, shown);
    },

    /** A block version's still of design or page `id` in `scheme` (core block-stills.ts `blockStillKey`), or null when none was kept. */
    stillFile: (id: string, key: string, scheme: "light" | "dark") => {
      if (!db.get(id)) {
        return problem(404, {
          code: "artifact-not-on-hub",
          detail: `No artifact ${id} on this hub.`,
        });
      }
      return store.still(id, key, scheme);
    },

    /** An artifact's latest picture in `scheme` (a single page's one picture in both), or null. */
    thumbnailFile: (id: string, scheme: "light" | "dark") => {
      const row = db.get(id);
      if (!row) {
        return problem(404, {
          code: "artifact-not-on-hub",
          detail: `No artifact ${id} on this hub.`,
        });
      }
      if (row.kind === "canvas") {
        return pictureBytes(id);
      }
      const kept = keptThumbnail(id);
      if (!kept) {
        return null;
      }
      try {
        return store.thumbnail(id, kept.single ? "light" : scheme);
      } catch {
        return null;
      }
    },

    /**
     * `artifact_list`: every artifact the session's artifact tools act on,
     * newest first with browser tabs last, a page of {@link LIST_PAGE} at a time from `cursor`
     * ({@link pageOf}), each with whose move it is; `waitingOnly` keeps those
     * where it is somebody's. What the tools reach is what it names
     * ({@link nameable}: its own, its delegation tree's, its project's
     * pages, a conversation's project's), what it made into another's panel
     * (its maker reads and revises it, {@link revisable}), and what its
     * project's cold writers left ({@link leftInProject}).
     */
    status: (
      instanceId: string,
      {
        cursor,
        waitingOnly = false,
      }: { cursor?: string; waitingOnly?: boolean } = {}
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const rows = [
        ...new Map(
          [
            ...nameable(instance),
            ...db.ofMaker(instance.id),
            ...leftInProject(instance),
          ].map((row) => [row.id, row])
        ).values(),
      ].sort(inListOrder);
      // Whose move it is reads each one's doc: only `waiting` reads them all.
      const kept = waitingOnly
        ? rows.filter((row) => statusOf(instance, row).waitingOn.length > 0)
        : rows;
      const page = pageOf(kept, cursor);
      if (page instanceof ElysiaStatus) {
        return page;
      }
      const list: ArtifactList = {
        artifacts: page.rows.map((row) => statusOf(instance, row)),
        next_cursor: page.next,
        total: kept.length,
      };
      return list;
    },

    /**
     * An artifact by id with the session that made it, and whether that
     * session's panel shows it now: what its own tab opens on.
     */
    find: (id: string) => {
      const row = db.get(id);
      if (!row) {
        return problem(404, {
          code: "artifact-not-on-hub",
          detail: `No artifact ${id} on this hub.`,
        });
      }
      if (row.instanceId === null) {
        return problem(404, {
          code: "artifact-project-page",
          detail: `No session holds ${row.name} now: it is its project's page, in the project's Decisions tab.`,
        });
      }
      const found: ArtifactSummary & { instanceId: string; shown: boolean } = {
        ...summaryOf(row),
        instanceId: row.instanceId,
        shown: inPanel(row),
      };
      return found;
    },

    /** Whether the person's show of artifact `id` from session `instanceId`'s view opens in that panel ({@link inPanelOf}), or goes elsewhere ({@link inItsSession}, a project's setup page). */
    opensHere: (instanceId: string, id: string): { here: boolean } => {
      const instance = deps.instance(instanceId);
      const row = db.get(id);
      return {
        here: !!(instance && row && !boardOf(row) && inPanelOf(instance, row)),
      };
    },

    /**
     * What a page's program links to (decision-program.ts `keptLinks`): the
     * `cawco:` references its words name and the artifacts its Canvas and
     * Preview pieces show, the whole of what a frame of it may learn the
     * faces of, and ask the dashboard framing it to open. Read from the
     * program the hub checked and keeps; nothing for anything that keeps no
     * program (a preview, a canvas, an HTML page). 404 for an artifact the
     * hub holds none of.
     */
    links: (id: string) => {
      const row = db.get(id);
      if (!row) {
        return problem(404, {
          code: "artifact-unknown",
          detail: `No artifact ${id} on this hub.`,
        });
      }
      const program = join(deps.root, row.id, PROGRAM_FILE);
      return row.kind === "page" && existsSync(program)
        ? keptLinks(readFileSync(program, "utf8"))
        : { references: [], artifacts: [] };
    },

    /**
     * Makes an artifact and shows it in the session's panel; one by a
     * session that reports to another is readied for that one unopened
     * ({@link ownerFor}), which is told once and opens it itself
     * ({@link handOver}). One that lands on another maker's of that name
     * at work is refused ({@link nameTaken}).
     * A preview handed so is loaded first ({@link ArtifactServiceDeps.reachable}),
     * and one with a hop down is refused, nothing kept. A page or preview the panel's owner already has under
     * the same kind and name is replaced in place: its doc, and so every
     * pick, stays, and the caller becomes its maker; a preview of that name
     * its delegation tree holds, when its own panel has none, too
     * ({@link makingFor}). What it is made from (a
     * page's folder, a preview's workspace, a sheet's stage) is the caller's.
     */
    create: async (instanceId: string, input: ArtifactInput) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      if (!ARTIFACT_NAME.test(input.name)) {
        return problem(400, {
          code: "artifact-name-unfit",
          detail:
            "A name is lowercase letters, digits and dashes, like onboarding, at most 63 characters.",
        });
      }
      const stray = strayFields(input);
      if (stray) {
        return problem(400, { code: "artifact-fields-stray", detail: stray });
      }
      const unasked = asksFirst(input);
      if (unasked) {
        return unasked;
      }
      const making = makingFor(instance, input);
      const taken = nameTaken(making, input);
      if (taken) {
        return taken;
      }
      const ownWay = madeOwnWay(making, input);
      if (ownWay === null) {
        const created = await createShown(instance, making, input);
        if (created instanceof ElysiaStatus) {
          previewRefused(instance, input, String(created.response.detail));
          return created;
        }
        return pickless(created);
      }
      const made = await ownWay;
      if (made instanceof ElysiaStatus) {
        return made;
      }
      const shown = linked(made);
      askedNow(instance, shown.id);
      wroteNow(instance, shown.id);
      return pickless(shown);
    },

    /**
     * New HTML for a page (its revision moves and every open view morphs to
     * it, its state kept), or a JSON Patch (RFC 6902) over its `state` applied as one
     * transaction; the state after the change. A canvas's elements, deletes
     * or Mermaid; its outline after the change. Its owner's, its maker's, or
     * a session's of the project its writers left it in, to call
     * ({@link revisable}); what it answers is the owner's read only.
     */
    update: async (
      instanceId: string,
      id: string,
      change: Exclude<PageChange, { statements: string }> | CanvasChange
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const found = revisable(instance, id);
      if (found instanceof ElysiaStatus) {
        return found;
      }
      // A design folder's html is its page, changed in place by its own route.
      if (found.kind === "component") {
        return problem(409, {
          code: "artifact-update-component",
          detail: `${found.name} is a design graph: its changes go by its own route (PATCH …/component), artifact_update's html among them for a design folder.`,
        });
      }
      const ownersRead = found.instanceId === instance.id;
      const forCanvas = !("html" in change || "patch" in change);
      if (forCanvas !== (found.kind === "canvas")) {
        return found.kind === "canvas"
          ? problem(409, {
              code: "artifact-update-canvas",
              detail: `${found.name} is a canvas: it takes elements, delete or mermaid.`,
            })
          : problem(409, {
              code: "artifact-update-not-canvas",
              detail: `${found.name} is a ${found.kind}: elements, delete and mermaid are for a canvas.`,
            });
      }
      const answer = await changedBy(instance, found, async (row) =>
        "html" in change || "patch" in change
          ? await pageChanged(instance, row, change, ownersRead)
          : await updateCanvas(row, change, ownersRead)
      );
      if (answer instanceof ElysiaStatus) {
        return answer;
      }
      askedNow(instance, found.id);
      wroteNow(instance, found.id);
      return heldAnswer(answer);
    },

    /**
     * `artifact_update` with a `dir` of folder preview `id`, by whoever may
     * change it ({@link revisable}): its files read again from `dir` on the
     * caller's machine (design-files.ts) and written over in place where
     * the hub serves them, each panel showing it loading them again
     * ({@link folderWritten}), its revision moved so a decision page
     * showing it takes it again ({@link versionMoved}); a maker's change
     * while its parent's panel shows it goes to its next version
     * ({@link changedBy}). Its read after, as the owner's read is.
     */
    folderUpdate: async (instanceId: string, id: string, dir: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const found = revisable(instance, id);
      if (found instanceof ElysiaStatus) {
        return found;
      }
      if (!(found.kind === "preview" && "dir" in found.source)) {
        return problem(409, {
          code: "artifact-update-not-folder",
          detail:
            found.kind === "preview"
              ? `${found.name} is a preview of a port: its server serves your edits live, so it takes no dir.`
              : `${found.name} is a ${found.kind}: dir changes a folder preview, or a design folder by the design graph's own route.`,
        });
      }
      const ownersRead = found.instanceId === instance.id;
      const answer = await changedBy(instance, found, async (row) => {
        const source: PreviewSource = {
          dir,
          ...("dir" in row.source && row.source.path !== undefined
            ? { path: row.source.path }
            : {}),
        };
        const folder = await folderRead(
          { instance, machineId: instance.machineId },
          source
        );
        if (folder instanceof ElysiaStatus) {
          return folder;
        }
        const undelivered = await deliversItsAsk(row, {
          html: null,
          program: undefined,
          weight: folder.weight,
        });
        if (undelivered) {
          return undelivered;
        }
        db.resource(row.id, { machineId: instance.machineId, source });
        const moved = stillThere(
          db.update(row.id, {
            revision: row.revision + 1,
            updatedAt: new Date(),
          }),
          row.id
        );
        folderWritten(moved, folder.files);
        versionMoved(moved);
        return read(moved, undefined, ownersRead);
      });
      if (answer instanceof ElysiaStatus) {
        return answer;
      }
      askedNow(instance, found.id);
      wroteNow(instance, found.id);
      return heldAnswer(answer);
    },

    /**
     * Page `artifactId`'s cards among `cards` that are still open (no pick,
     * not taken or withdrawn by the agent), with all its cards, its picks
     * and its closes, as a Decision rules brief reads them (settling.ts);
     * undefined when the page or its program is gone.
     */
    pageCards,

    /** The open decision pages' cards filed under kind `kind` with no pick yet and not closed by the agent, by page (Decision rules' kinds). */
    waitingUnder: (
      kind: string
    ): { cards: string[]; program: string; row: ArtifactRow }[] =>
      db.pages().flatMap((row) => {
        const program = programOf(row);
        if (program === undefined) {
          return [];
        }
        const doc = docs.doc(row.id);
        const state = stateOf(doc);
        const closes = cardCloses(doc);
        const cards = readKept(program)
          .cards.filter(
            (card) =>
              card.kind === kind &&
              !closes[card.id] &&
              !pickMade(card, state[card.id])
          )
          .map((card) => card.id);
        return cards.length > 0 ? [{ row, program, cards }] : [];
      }),

    /**
     * A card settled for the person (`settle`, Decision rules): option
     * `option` of card `card` on decision page `page`, written into the
     * page's doc as one transaction, the same `state` entry the person's
     * pick is, its `settled` saying who, why and on what sources. From
     * there it takes the person's path: the doc's update is logged and sent
     * to every open view (docs.ts `keep`), and the hub's `updated` moves the
     * card's waits and any build held for it. Refused in words when the
     * session may not settle it (settling.ts `settler`), when it was
     * withdrawn ({@link withdrawnRefusal}) or is picked already (the person picks again to reverse), or when the
     * option is not the card's.
     */
    settle: async (
      instanceId: string,
      page: string,
      asked: { card: string; option: string; sources: string[]; why: string }
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const toSettle = cardToSettle(instance, page, asked);
      if (toSettle instanceof ElysiaStatus) {
        return toSettle;
      }
      const { row, card, option } = toSettle;
      const signs = await deps.decides.settler(
        instance,
        row,
        card,
        getMeta(docs.doc(row.id), "reading") === true
      );
      if (signs instanceof ElysiaStatus) {
        return signs;
      }
      const { member, ...signed } = signs;
      const withdrawn = withdrawnRefusal(row, card);
      if (withdrawn) {
        return withdrawn;
      }
      const doc = docs.doc(row.id);
      const before = stateOf(doc)[card.id];
      if (pickMade(card, before)) {
        return problem(409, {
          code: "artifact-settle-decided",
          detail: `${card.question} is decided already; only the person picks again.`,
        });
      }
      if (
        signed.by === "practice" &&
        !asked.sources.some((one) => WEB_SOURCE.test(one))
      ) {
        return problem(422, {
          code: "artifact-settle-uncited",
          detail: decidesWords.practiceCites,
        });
      }
      const settled: SettledBy = {
        ...signed,
        session: instance.id,
        why: asked.why.trim(),
        sources: asked.sources,
      };
      const unfit = pickWritten(row.id, card.id, {
        options: [option.id],
        settled,
      });
      if (unfit) {
        return problem(422, {
          code: "artifact-settle-entry-unfit",
          detail: unfit,
        });
      }
      console.log(
        `[artifacts] ${row.name}#${card.id} settled ${option.id} by ${signed.by} (${instance.id})`
      );
      deps.decides.settled(row, card, member, {
        label: option.label,
        why: settled.why,
      });
      const done: Settled = {
        card: decisionLink(row.id, card.id, card.question),
        option: { id: option.id, label: option.label },
        settled,
      };
      return done;
    },

    /**
     * A pick recorded for the person from his own words (`record_pick`):
     * options `options` of card `card` on decision page `page`, which his
     * pin on that page or a message he typed (`pin` or `message`) answers,
     * `quote` being words of it. The hub reads the cited text itself: the
     * pin's thread entries he wrote, or the send of origin `human` that the
     * hub stamped where his words came in (db sends.ts `personSaidBy`),
     * typed to a session of the page's project; the quote must stand in it.
     * Written as settle's pick is, the same `state` entry as his own, its
     * `from` naming the source, so it counts as his answer everywhere a
     * pick does, and the card goes back from the member in Decision rules it
     * went to (settling.ts `personWrote`). Refused in words when the card
     * holds his own pick (only he picks again), or when the citation does
     * not hold. His own pick later replaces it and drops `from`.
     */
    cite: (
      instanceId: string,
      page: string,
      asked: {
        card: string;
        message?: string;
        options: string[];
        pin?: string;
        quote: string;
      }
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const [first = ""] = asked.options;
      const toCite = cardToSettle(instance, page, {
        card: asked.card,
        option: first,
      });
      if (toCite instanceof ElysiaStatus) {
        return toCite;
      }
      const { row, card } = toCite;
      const options = citedOptions(card, asked.options);
      if (options instanceof ElysiaStatus) {
        return options;
      }
      const doc = docs.doc(row.id);
      const before = stateOf(doc)[card.id];
      if (pickMade(card, before) && !before?.settled && !before?.from) {
        return problem(409, {
          code: "artifact-cite-his-pick",
          detail: artifactToolWords.citePickedByHim(card.question),
        });
      }
      const from = citedFrom(instance, row, card, asked);
      if (from instanceof ElysiaStatus) {
        return from;
      }
      const unfit = pickWritten(row.id, card.id, {
        options: asked.options,
        from,
      });
      if (unfit) {
        return problem(422, {
          code: "artifact-cite-entry-unfit",
          detail: unfit,
        });
      }
      console.log(
        `[artifacts] ${row.name}#${card.id} recorded ${asked.options.join(", ")} from the person's ${"pin" in from ? `pin ${from.pin}` : `message ${from.message}`} (${instance.id})`
      );
      deps.decides.cited(row, card);
      const done: Cited = {
        card: decisionLink(row.id, card.id, card.question),
        options: options.map((option) => ({
          id: option.id,
          label: option.label,
        })),
        from,
      };
      return done;
    },

    /**
     * A decision page's revision: `statements` merged into its program by
     * name (decision-program.ts `mergeProgram`), built and checked as a
     * create's is, then every open view draws the new program in place, its
     * picks, notes and pins kept by id. Answers what changed, not the page.
     * Its owner's, its maker's, or any session's of its project
     * ({@link projectPage}, the clause by which {@link readable} reads it),
     * Caw's included: a later session links its decisions by revising one
     * statement. Named as every artifact tool names one ({@link whole}): by
     * its id, handle or name. Its maker's, while the parent's panel shows
     * it, waits as its next version ({@link changedBy}); another session's
     * of the project lands on the page itself, or joins the next version
     * waiting for the parent, so opening that keeps it. Each merges into the
     * program of the row it lands on.
     */
    revise: async (instanceId: string, id: string, statements: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const target = pageRevisable(instance, id);
      if (target instanceof ElysiaStatus) {
        return target;
      }
      const { found, peer } = target;
      if (programOf(found) === undefined) {
        return found.kind === "page"
          ? problem(409, {
              code: "artifact-revise-html",
              detail: `${found.name} is an HTML page: revise it with html.`,
            })
          : problem(409, {
              code: "artifact-revise-no-program",
              detail: `${named(found)} takes no statements: they revise a decision page's program.`,
            });
      }
      const revisedOn = async (row: ArtifactRow) => {
        // A next version is made from its artifact whole (holdNext), so it holds a program.
        const existing = programOf(row);
        if (existing === undefined) {
          throw new Error(`${row.name}'s next version holds no program.`);
        }
        const asked = merging(existing, statements);
        // A program's refusal passes up as the revision's.
        if (asked instanceof ElysiaStatus) {
          return asked;
        }
        // The designs it shows built first: that may take a build's time, in which another session may have revised the page, so the statements are merged into the program as it stands after.
        const unshown = await mediaBuilt(readKept(asked.merged));
        if (unshown) {
          return unshown;
        }
        const now = programOf(row) ?? existing;
        const merged = now === existing ? asked : merging(now, statements);
        if (merged instanceof ElysiaStatus) {
          return merged;
        }
        return await programRevised(instance, row, now, merged);
      };
      const revised = peer
        ? await revisedOn(db.heldOf(peer.id) ?? peer)
        : await changedBy(instance, found, revisedOn);
      if (revised instanceof ElysiaStatus) {
        return revised;
      }
      askedNow(instance, found.id);
      wroteNow(instance, found.id);
      return heldAnswer(revised);
    },

    /** The key of folder preview `id`'s files as they stand (page-store.ts `folderKey`). */
    folderKey: store.folderKey,

    /**
     * Whether session `instanceId`'s panel may hold artifact `id` (a whole
     * id) ({@link inView}): its doc socket, its comments and its Send
     * (preview-routes.ts) admit exactly these. False for an artifact the
     * hub doesn't hold.
     */
    panelSees: (instanceId: string, id: string): boolean => {
      const row = db.get(id);
      return row !== undefined && inView(instanceId, row);
    },

    /**
     * Artifact `id`'s newest version ({@link newestVersion}): the next one
     * its maker's change waits as, else itself. Undefined when the hub
     * doesn't hold it.
     */
    newest: (id: string): ArtifactRow | undefined => {
      const row = db.get(id);
      return row && newestVersion(row);
    },

    /**
     * A decision page's program and what its media show now, for the page
     * the hub serves (preview.ts `servePage`): the hash its overlay carries,
     * and each artifact its Canvas and Preview pieces name, null once the hub
     * no longer holds it, and its pictures' sizes by their addresses
     * (page-pictures.ts). Null for any other page.
     */
    programServed: (
      id: string
    ): {
      hash: string;
      media: Record<string, ServedMedia | null>;
      pictures: Record<string, PictureSize>;
    } | null => {
      const row = db.get(id);
      const program = row && programOf(row);
      if (!row || program === undefined) {
        return null;
      }
      const { artifacts: pieces } = readKept(program);
      const media: Record<string, ServedMedia | null> = Object.fromEntries(
        pieces.map((piece) => [piece.id, pieceServed(row, piece)])
      );
      const inPage = drawnInPage(
        row ? barePieces(row, pieces) : [],
        (shown) => {
          const piece = media[shown];
          const seen = piece ? db.get(piece.id) : undefined;
          return {
            build: piece?.build,
            sheets: piece ? deps.builtSheets(piece.id) : undefined,
            workspace: seen && sheetOf(seen)?.workspace,
          };
        }
      );
      for (const [shown, stories] of inPage) {
        Object.assign(media[shown] ?? {}, { inPage: stories });
      }
      return {
        hash: pageHash(program),
        media,
        pictures: store.pictures(id),
      };
    },

    keepSaidShape,

    /**
     * Whether decision page `pageId` shows artifact `id`, or the newest
     * version it draws of one, as a Canvas or Preview piece its session sees
     * ({@link mediaSeen}): its origin then serves that artifact inside it, a
     * delegate's as its own.
     */
    /**
     * A page's Tune on its own origin (core stage-tune.ts `TuneAsk`): its
     * clicked element traced by the stage of the workspace the artifact is
     * served from. The origin serves the artifact; its page asks.
     */
    tuneTrace: async (id: string, ask: TuneAsk) => {
      const row = db.get(id);
      if (!row) {
        return problem(404, {
          code: "artifact-not-found",
          detail: `No artifact ${id}.`,
        });
      }
      return await traceTune(row, ask);
    },

    pageShows: (pageId: string, id: string): boolean => {
      const page = db.get(pageId);
      const piece = db.get(id)?.heldFor ?? id;
      return (
        !!page && mediaOf(page).includes(piece) && !!mediaSeen(page, piece)
      );
    },

    /**
     * Whether page `id`'s document runs code that isn't CawCo's: an HTML
     * page's own script, or the stories of a design graph a decision page
     * draws in itself (drawn-in-page.ts).
     */
    runsCode: (id: string): boolean => {
      const row = db.get(id);
      return (
        row?.kind === "page" &&
        (programOf(row) === undefined ||
          mediaOf(row).some((shown) => db.get(shown)?.kind === "component"))
      );
    },

    /** {@link program} of an artifact whose row is already read. */
    programOf,

    /** A decision page's program as the hub keeps it; undefined for an HTML page, any other artifact, or none. */
    program: (id: string): string | undefined => {
      const row = db.get(id);
      return row ? programOf(row) : undefined;
    },

    /**
     * The state, meta and sentAt; a canvas's outline and what the person
     * changed, with its picture when `png`; with no id, the session's
     * newest artifact. Its maker reads one it handed to its parent too,
     * which leaves the parent's unread as it was.
     */
    read: async (
      instanceId: string,
      id: string | undefined,
      since: number | undefined,
      png: boolean,
      ask: PictureAsk,
      /** Its asker's: what the read draws on a machine is let go once it aborts. */
      signal: AbortSignal
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = readTarget(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      // A state's link draws it, and a picture kept is drawn first.
      const drawn =
        png ||
        ask.png === true ||
        ask.layout === true ||
        ask.link !== undefined ||
        ask.save !== undefined;
      const unfit = pictureRefusal(row, ask, drawn);
      if (unfit) {
        return unfit;
      }
      const answered = await readOf(instance, row, since, drawn, ask, signal);
      if (answered instanceof ElysiaStatus) {
        return answered;
      }
      const told = { ...answered, ...movedSince(instance, row) };
      if (ask.save === undefined) {
        const answer: ArtifactRead | ComponentRead = told;
        return answer;
      }
      const saved = await keptIn(instance, row, ask.save, told);
      if (saved instanceof ElysiaStatus) {
        return saved;
      }
      const answer: ArtifactRead | ComponentRead = { ...told, saved };
      return answer;
    },

    /** `artifact_update` of a sheet by whoever may change it ({@link revisable}): one story's args, or one story op, written by its stage. */
    sheetUpdate: async (
      instanceId: string,
      id: string,
      change: StoryChange
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = revisable(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      // Written in its workspace, whose stage the person's panel shows
      // live (served.ts `sheetOf`), so the write reaches it at once.
      const answer = await changedBy(instance, row, async (target) => {
        const written = await writeSheet(
          target,
          change,
          instance,
          target.instanceId === instance.id
        );
        if (written instanceof ElysiaStatus) {
          return written;
        }
        return await componentWritten(target, change, written);
      });
      if (!(answer instanceof ElysiaStatus)) {
        askedNow(instance, row.id);
        wroteNow(instance, row.id);
      }
      return answer;
    },

    /**
     * Artifact `id`'s source moved to workspace `to`, the later workspace its
     * own workspace's work went on in and landed, as it is opened after its
     * own workspace went with no head to cut it again at (workspaces.ts
     * `revive`, `moved`). A design graph's sheet is opened on `to`'s stage
     * at the same states files, its port and toolchain root as that stage
     * names them; a served preview's server runs in `to` from now on,
     * started there by the open (agent stage.ts `wakeSource`). Written as
     * every move of a row's source is: a revision, then the source (db
     * artifacts.ts `resource`), so every panel and tab showing it loads it
     * again (server.ts `onSourceMoved`). Refused, the row as it was, when
     * `to`'s stage can't open it.
     */
    moveServed: async (id: string, to: { id: string; machineId: string }) => {
      const row = db.get(id);
      if (!(row && "port" in row.source)) {
        return problem(404, {
          code: "artifact-not-served",
          detail: `No design or served preview ${id} to move.`,
        });
      }
      const sheet = sheetOf(row);
      const [first] = sheet?.files ?? [];
      let moved: {
        machineId: string;
        source: PreviewSource;
        stage?: StageState;
      };
      if (sheet && first !== undefined) {
        const staged = await deps.stage(to.id, first, sheet.files);
        if (staged instanceof ElysiaStatus) {
          return staged;
        }
        moved = {
          machineId: staged.machineId,
          source: {
            ...row.source,
            port: staged.opened.port,
            workspace: to.id,
            stage: { dir: staged.opened.dir, file: staged.opened.file },
          },
          stage: staged.opened.state,
        };
      } else if (servedOf(row)) {
        moved = {
          machineId: to.machineId,
          source: { ...row.source, workspace: to.id },
        };
      } else {
        return problem(409, {
          code: "artifact-not-served",
          detail: `${row.name} is no design graph or served preview, so it is not served from a workspace.`,
        });
      }
      const next = stillThere(
        db.update(row.id, {
          revision: row.revision + 1,
          updatedAt: new Date(),
        }),
        row.id
      );
      db.resource(row.id, { machineId: moved.machineId, source: moved.source });
      if (moved.stage) {
        writeStage(next, moved.stage);
      }
      console.log(
        `[artifacts] ${row.name} (${shortId(row.id)}): moved to workspace ${shortId(to.id)}, where its workspace's work went on and landed`
      );
      return next;
    },

    canvasUpdate,

    designUpdate,

    /** Whether artifact `id`, as session `instanceId` may change it, is a design folder (core stage.ts `designOf`): its html goes by the component route. */
    isDesign: (instanceId: string, id: string): boolean => {
      const instance = sessionOf(instanceId);
      const row =
        instance instanceof ElysiaStatus ? instance : revisable(instance, id);
      return !(row instanceof ElysiaStatus) && designOf(row) !== null;
    },

    /**
     * `artifact_update` with `ask`, for any kind: the head's line changes in
     * every open view (it reads the doc's `meta.ask`), and the person's
     * last Send is answered, so the head asks again.
     */
    askUpdate: (instanceId: string, id: string, ask: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = revisable(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const misfit = askProblem(ask);
      if (misfit) {
        return problem(400, { code: "artifact-ask-unfit", detail: misfit });
      }
      db.update(row.id, { ask, updatedAt: new Date() });
      askNow(row.id, ask);
      // Every view of the panel hears the frame again with the new ask; nothing reloads.
      relistOf(row);
      askedNow(instance, row.id);
      wroteNow(instance, row.id);
      const asked: { ask: string; id: string } = { id: row.id, ask };
      return asked;
    },

    /**
     * `artifact_update` with `title`, for any kind: checked as a create's
     * is, then every surface that names it says the new one (the panel's
     * frame again, the list and Needs you on their next read). A new title
     * asks nothing, so the person's last Send stands.
     */
    titleUpdate: (instanceId: string, id: string, title: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = revisable(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const misfit = titleProblem(title, row.name);
      if (misfit) {
        return problem(400, { code: "artifact-title-unfit", detail: misfit });
      }
      const kept = title.trim();
      db.update(row.id, { title: kept, updatedAt: new Date() });
      docs.transact(row.id, "hub", (doc) => setMeta(doc, "title", kept));
      wroteNow(instance, row.id);
      relistOf(row);
      const titled: { id: string; title: string } = { id: row.id, title: kept };
      return titled;
    },

    /**
     * `artifact_update` with `pick`, by whoever may revise it
     * ({@link pageRevisable}): where the person makes the pick a design
     * graph or a decision page puts to them, written on it and on
     * a next version held for it, so opening that version keeps it
     * (versions.ts `promote`); the composer's list ({@link parkedOf}) is
     * read again. It stands in one place: made quick, a panel showing it
     * closes; made enlarged from quick, its panel shows it.
     */
    pickUpdate: async (
      instanceId: string,
      id: string,
      pick: ArtifactPickAsked
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const target = pageRevisable(instance, id);
      if (target instanceof ElysiaStatus) {
        return target;
      }
      const row = target.found;
      if (!(row.kind === "page" || row.kind === "component")) {
        return problem(409, {
          code: "artifact-pick-none",
          detail: artifactToolWords.pickNoPick(row.name, row.kind),
        });
      }
      const compared = await comparedUpdate(instanceId, row, pick);
      if (compared instanceof ElysiaStatus) {
        return compared;
      }
      if (pick === "none") {
        const none: { id: string; pick: ArtifactPickAsked } = {
          id: row.id,
          pick,
        };
        return none;
      }
      const undrawn = pick === "quick" ? await composerUnbuilt(row) : undefined;
      if (undrawn) {
        return undrawn;
      }
      const now = new Date();
      db.update(row.id, { pick, updatedAt: now });
      const next = db.heldOf(row.id);
      if (next) {
        db.update(next.id, { pick, updatedAt: now });
      }
      // Whether it parks moved: the composer reads its list again.
      deps.needsMoved();
      wroteNow(instance, row.id);
      await panelForPick(row, pick);
      const picked: { id: string; pick: ArtifactPickAsked } = {
        id: row.id,
        pick,
      };
      return picked;
    },

    /**
     * The person's Save in a sheet's inspector, or its story buttons, from
     * any panel that sees it ({@link panelHeld}): the same write as its
     * session's `artifact_update`, owed to that session.
     */
    /** The panel's word on Tune for the session (core stage-tune.ts `TuneTold`), from any panel that sees it ({@link panelHeld}). */
    tuneTold: (instanceId: string, id: string, told: TuneTold[]) => {
      const reached = panelHeld(instanceId, id);
      return reached instanceof ElysiaStatus
        ? reached
        : tellTune(reached.row, told);
    },

    sheetWrite: async (instanceId: string, id: string, change: SheetChange) => {
      const reached = panelHeld(instanceId, id);
      return reached instanceof ElysiaStatus
        ? reached
        : await writeSheet(reached.row, change, "person");
    },

    /** The panel's Verify on a design graph, from any panel that sees it ({@link panelHeld}): a round asked for the canvas's session, whose verdict reaches that session. */
    verifyFor: async (instanceId: string, id: string) => {
      const reached = panelHeld(instanceId, id);
      return reached instanceof ElysiaStatus
        ? reached
        : await askVerify(reached.owner, reached.row);
    },

    /**
     * `design_map`: the components of the place `at` names (the session's
     * own when absent, places.ts), paged, or one component's card, read
     * from its source by its machine's daemon (agent stage.ts
     * `stageComponents`), when the session reaches it to see. A card says
     * who else holds unlanded work on its files (unlanded-work.ts).
     */
    designMap: async (
      instanceId: string,
      ask: DesignQuery,
      at?: string | undefined
    ) => {
      const session = sessionOf(instanceId);
      if (session instanceof ElysiaStatus) {
        return session;
      }
      const place = deps.places.reachedPlace(session, at, "see");
      if (place instanceof ElysiaStatus) {
        return place;
      }
      if (place.kind === "machine") {
        return problem(400, {
          code: "design-map-unplaced",
          detail: `${place.said} has no component library: name a workspace or a session in at, or leave it out for yours.`,
        });
      }
      const map = await deps.stageComponents(place.id, ask);
      const [card] =
        map instanceof ElysiaStatus || !ask.component ? [] : map.components;
      if (map instanceof ElysiaStatus || !card) {
        return map;
      }
      const unlanded = await deps.unlandedOn(place, [
        card.file,
        ...bothStatesNames(map.roots, card.statesFiles ?? []),
      ]);
      const answer: DesignMapSaid = unlanded ? { ...map, unlanded } : map;
      return answer;
    },

    /**
     * The artifact's doc as a person's view reads it (the dashboard pane's
     * `viewOf`, artifact-doc.ts): its picks, and when they were last sent.
     * For the app's panel, which holds no doc of its own (a sheet's stage
     * reaches it on the preview frame). It is no read of the session's: its
     * read cursor stays, and a sheet's stage is neither woken nor waited on.
     */
    /**
     * A design graph of the session's as a reply's block draws it, from its
     * build (core stage-build.ts), as a decision page's media carries it:
     * its version, its shapes as embeds said them and as its stage drew
     * them, and its build made current behind it (stage-builds.ts
     * `looked`), so the block's next look finds an edit built. 404 for
     * anything the session doesn't see, and for anything but a design graph.
     */
    drawingOf: (instanceId: string, id: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = readable(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      if (row.kind !== "component") {
        return problem(404, {
          code: "artifact-not-design-graph",
          detail: `${row.name} is a ${row.kind}: a block draws a design graph from its build.`,
        });
      }
      const build = deps.lookBuild(row.id, "a reply's block shows it");
      const drawn: ServedMedia = {
        id: row.id,
        kind: row.kind,
        revision: row.revision,
        shapes: shapesOf(row),
        ...(build ? { build } : {}),
      };
      return drawn;
    },

    /**
     * What decision page `id`'s Canvas and Preview pieces show now, for the
     * composer its cards park in: each artifact its media name, as its page
     * draws it ({@link mediaSeen}), a design graph's build made current
     * behind it (`lookBuild`), `embed` its place on the origin that serves
     * it, or why it can't be shown; null once the hub no longer holds it.
     */
    cardMedia: (instanceId: string, id: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const page = panelRead(instance, id);
      if (page instanceof ElysiaStatus) {
        return page;
      }
      const media: Record<string, DecisionMedia> = {};
      for (const shown of mediaOf(page)) {
        const row = mediaSeen(page, shown);
        media[shown] = row ? mediaNow(row) : null;
      }
      return { media };
    },

    /** The picture decision page `id` shows that its cards address as `name` (option-shows.ts), as a file on this disk; refused for any other. */
    cardPicture: (id: string, name: string) => {
      const row = db.get(id);
      const program = row ? programOf(row) : undefined;
      const path =
        program === undefined
          ? undefined
          : pictureNamed(keptImagePaths(program), name);
      const file = path === undefined ? null : store.file(id, path);
      return (
        file ??
        problem(404, {
          code: "page-picture-unknown",
          detail: `This page shows no picture ${name}.`,
        })
      );
    },

    /**
     * The shape a reply's block heard a design graph of the session's say
     * at rest (core `CANVAS_EMBED_SIZE`), kept as a decision page's Preview
     * keeps it ({@link keepSaidShape}), by who drew it, the
     * stories it names, the width and the args it sets (core `saidKey`).
     */
    drawnShape: (
      instanceId: string,
      id: string,
      told: {
        args?: Record<string, unknown> | undefined;
        stories: string[];
        width: number | null;
      } & SaidShape
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = readable(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const shape = { h: told.h, w: told.w };
      if (!isEmbedShape(shape)) {
        return problem(422, {
          code: "drawn-shape-out-of-range",
          detail:
            "A shape's height is past 0 px and its width past 0 px or null, each within 20,000.",
        });
      }
      return keepSaidShape(
        row.id,
        saidKey(told.by, told.stories, told.width, told.args),
        told
      )
        ? { kept: true }
        : problem(404, {
            code: "artifact-not-design-graph",
            detail: `${row.name} is a ${row.kind}: only a design graph keeps a drawn shape.`,
          });
    },

    viewOf: (instanceId: string, id: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = panelRead(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const doc = docs.doc(row.id);
      const view: {
        choices: Record<string, ChoiceEntry>;
        sentAt: string | null;
      } = {
        choices: stateOf(doc),
        sentAt: getMeta(doc, "sentAt") ?? null,
      };
      return view;
    },

    /**
     * A sheet's stage or a workspace preview's server as its doc keeps it,
     * for its preview frame (core `PreviewFrame.stage`); null for any other
     * artifact.
     */
    stageFor: (id: string): StageState | null => {
      const row = db.get(id);
      return row && (row.kind === "component" || servedOf(row))
        ? (getMeta(docs.doc(row.id), "stage") ?? null)
        : null;
    },

    /**
     * Machine `machineId`'s agent registered again, or the workspace sweep
     * looked at it (workspace-retire.ts): the folder previews whose files
     * a pin's copy there still holds moved into the hub's keeping, then it
     * is sent the pins still to move, and lets go of every other one it
     * holds (folder-move.ts, agent stage.ts `keepPins`).
     */
    pinsBack: folderMove.pinsBack,

    /**
     * A fault page or preview `report.artifact` met as a browser drew it
     * (core page-faults.ts), its overlay's report: kept in its doc
     * (`meta.faults`) for `artifact_read`, the revision it is drawn at now
     * alone, each fault once and the first 20 (core `faultsWith`). A
     * report from a page served at another revision is let go: what it met
     * is no longer what is drawn. A design's, met as its build is drawn,
     * goes to its agent ({@link storyFault}).
     */
    pageFault: (report: PageFaultReport): void => {
      const row = db.get(report.artifact);
      if (row?.kind === "component") {
        storyFault(row, report);
        return;
      }
      if (
        !(row && (row.kind === "page" || row.kind === "preview")) ||
        report.revision !== row.revision
      ) {
        return;
      }
      const kept = faultsWith(
        getMeta(docs.doc(row.id), "faults"),
        row.revision,
        report.fault
      );
      if (kept) {
        docs.transact(row.id, "hub", (doc) => {
          setMeta(doc, "faults", kept);
        });
      }
    },

    /**
     * A stage's state, kept in the doc of each artifact served from it, by
     * its toolchain root or its port: a sheet is served from its
     * workspace's own stage, a served preview from the server its
     * workspace or place runs (served.ts), the same one its author reads.
     */
    staged: (machineId: string, frame: StageFrame): void => {
      const stage = stageOfFrame(frame);
      for (const row of db.previewing(frame.workspace)) {
        const ref = stageRefOf(row);
        if (!(ref && row.machineId === machineId && sameStage(ref, stage))) {
          continue;
        }
        writeStage(row, frame.state);
        if (errorsOwed(row, docs.doc(row.id)).length > 0) {
          marked(row.id);
        }
      }
    },

    /**
     * Each doc of workspace, place or design `tree` that says a stage runs
     * which its machine doesn't hold set right ({@link stageSettled}): one a
     * turn, a doc not in memory read from its log and let go (stored-logs.ts
     * `readSliced`).
     */
    stagesOver: async (tree: string): Promise<void> => {
      for (const { id } of db.previewing(tree)) {
        await nextTurn();
        const stored = docs.isLoaded(id)
          ? null
          : await readSliced(db, docs, id);
        const row = db.get(id);
        if (row) {
          stageSettled(row, stored?.doc ?? docs.doc(id));
        }
        stored?.doc.destroy();
      }
    },

    /**
     * Artifact `id` as the files a session hands another (hub
     * handed-inputs.ts), for a session that reads it as `artifact_read` does
     * ({@link readTarget}), each named `artifact-<name>.<ext>`, and none of
     * it the owner's read:
     * - a page: its HTML, its program when a decision page, and its picks
     *   and notes as JSON;
     * - a preview: its source, picks and stage as JSON with a pass into it,
     *   minted when it is written for the session it is handed to, whose
     *   browser alone it lets in; when that session's workspace cannot reach
     *   the preview's origin ({@link ArtifactServiceDeps.workspaceReach}),
     *   no pass, and why, in its place;
     * - a canvas: its scene (`.excalidraw`) and outline;
     * - a design graph: its stories, stage, picks and what its stage
     *   drew, read as `artifact_read` with `render` and `png` reads it, its
     *   frames as drawn the picture, and `states`, the states files for the
     *   caller to read from its workspace;
     * and the latest picture of any that has one.
     */
    handed: async (instanceId: string, id: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = readTarget(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      if (row.kind === "browser") {
        return problem(409, {
          code: "artifact-handed-browser",
          detail: `${row.name} is a browser: nothing of it is a file. Hand what it shows as a preview, or its URL as text.`,
        });
      }
      const base = `artifact-${row.name}`;
      const kept = await handedOwn(instance, row, base);
      if (kept instanceof ElysiaStatus) {
        return kept;
      }
      const files = [...kept.files];
      const picture = kept.drawn ?? latestPicture(row);
      if (picture) {
        files.push({ name: `${base}.png`, bytes: picture });
      }
      const handed: {
        files: HandedArtifactFile[];
        row: ArtifactRow;
        states: { files: string[]; workspace: string } | null;
      } = { files, row, states: kept.states };
      return handed;
    },

    /** A canvas's `.excalidraw` file, its outline and its latest picture: what a send carries. */
    export: (id: string) => {
      const row = db.get(id);
      if (!row) {
        return problem(404, {
          code: "artifact-not-on-hub",
          detail: `No artifact ${id} on this hub.`,
        });
      }
      if (row.kind !== "canvas") {
        return problem(409, {
          code: "artifact-export-not-canvas",
          detail: `${row.name} is a ${row.kind}: only a canvas exports.`,
        });
      }
      // A canvas is always its session's: only a project's page outlives one.
      if (row.instanceId === null) {
        throw new Error(`Canvas ${row.name} is no session's.`);
      }
      const address = deps.previewAddress(row.instanceId);
      if (address instanceof ElysiaStatus) {
        return address;
      }
      const exported: CanvasExport = {
        ...canvasFile(id),
        png: pictureOf(id),
        ...address,
      };
      return exported;
    },

    /**
     * Writes the artifact into its session's project folder at
     * `artifacts/<name>/` as one commit by the session, so it outlives the
     * session and reaches every checkout of the project; a promote again
     * commits it as it stands then over the same folder. Stamps the doc's
     * `meta.promoted`. Refused outside a project, and when git refuses.
     */
    promote: async (instanceId: string, id: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = own(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const { projectId } = instance;
      if (!projectId) {
        return problem(409, {
          code: "artifact-promote-no-project",
          detail: NO_PROJECT,
        });
      }
      const folder = promotedFolder(row.name);
      if (folder instanceof ElysiaStatus) {
        return folder;
      }
      const at = new Date().toISOString();
      const files = promotedFiles(instance, row, at);
      const names = await folderFileNames(projectId, folder);
      if (names instanceof ElysiaStatus) {
        return notCommitted(row.name, names);
      }
      const there = new Set(names);
      const changed = await changeFolderFiles(
        projectId,
        {
          writes: Object.entries(files).map(([name, content]) => ({
            path: `${folder}/${name}`,
            content,
          })),
          deletes: PROMOTED_FILES.filter(
            (name) => !(name in files) && there.has(name)
          ).map((name) => `${folder}/${name}`),
        },
        {
          author: { name: sessionLabel(instance).name },
          message: `Promote ${row.kind} ${row.name} from session ${shortId(instance.id)}`,
        }
      );
      if (changed instanceof ElysiaStatus) {
        return notCommitted(row.name, changed);
      }
      const commit = changed.sha;
      const promoted: ArtifactPromotion = { commit, at };
      docs.transact(row.id, "hub", (doc) => setMeta(doc, "promoted", promoted));
      const kept: Promoted = { commit, path: `${folder}/` };
      return kept;
    },

    /** A draft canvas went out with a send: it is the session's to hold now. */
    sent: (instanceId: string, id: string) => {
      const mine = heldBy(instanceId, id);
      if (mine instanceof ElysiaStatus) {
        return mine;
      }
      const { row } = mine;
      if (row.kind !== "canvas") {
        return problem(409, {
          code: "artifact-sent-not-canvas",
          detail: `${row.name} is a ${row.kind}: only a canvas is sent from the composer.`,
        });
      }
      docs.transact(row.id, "hub", (doc) => setMeta(doc, "draft", false));
      const sent: { draft: false } = { draft: false };
      return sent;
    },

    /**
     * Brings an artifact to the front of session `instanceId`'s panel, at
     * `at`, and waits for a view to have it on screen ({@link Opened}); a
     * refusal when its server could not be started. The agent's show
     * (`artifact_show`) is of its own, one it made, or another session's of
     * its delegation tree ({@link viewable}), and opens in its own panel as
     * it stands, never the owner's, nothing of it changing. The person's is
     * of any artifact of the fleet a session holds: one this panel holds
     * ({@link inPanelOf}: what the session sees, and all its Library lists)
     * opens here as the agent's does; any other opens in the
     * panel of the session that holds it, which the answer's `href` takes
     * the person to (core `artifactStopHref`: that session as a tab beside
     * the one on screen, the artifact at `at`), so their press is never
     * refused for the session they pressed it in. The owner's show of one
     * with a held next version (or of that version, by its id) opens the
     * next version ({@link promote}); the person's shows what the panel has.
     */
    show: async (
      instanceId: string,
      id: string,
      by: PanelHand,
      at: ArtifactPlace = { top: true }
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const target = shownTarget(instance, id, by);
      if (target instanceof ElysiaStatus) {
        return target;
      }
      const { found, opens } = target;
      const link = artifactLink(opens.id, opens.title);
      const there = inItsSession(instance, found, opens, at);
      if (there) {
        const elsewhere: Shown = { ...there, link };
        return elsewhere;
      }
      const next =
        by === "agent" && opens.instanceId === instance.id
          ? db.heldOf(opens.id)
          : undefined;
      // The owner's own show opens the next version held (promote); any
      // other opens the version that stands, served live: a served
      // preview's server, a folder preview's files as its last create or
      // update wrote them.
      const row = next ? await promote(opens, next) : opens;
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const shown = await shownOrParked(
        row,
        instance.id,
        "card" in at ? at.card : null,
        by
      );
      if (!shown.started) {
        return openProblem(shown.stop, "artifact-show-unstarted", shown.why);
      }
      // The agent's show of its own asks again (needs.ts rule 2: a new show of it).
      if (by === "agent" && row.instanceId === instance.id) {
        askedNow(instance, row.id);
      }
      // Its link: what the agent names it by, and its tool row draws.
      const opened: Shown = { ...openedOf(shown), link };
      return markPickless(row, opened, by);
    },

    /** Whether session `instanceId` reads artifact `id` now, as `artifact_read` would ({@link madeOrRead}). */
    reads: (instanceId: string, id: string): boolean => {
      const instance = sessionOf(instanceId);
      return !(
        instance instanceof ElysiaStatus ||
        madeOrRead(instance, id) instanceof ElysiaStatus
      );
    },

    /**
     * `artifact_browse`: where session `instanceId`'s own browser opens
     * artifact `id`, for any artifact `artifact_read` reads ({@link
     * readTarget}), at its newest version ({@link newestVersion}): a next
     * version held for its owner's panel is what every browser opens. A
     * browser artifact is the browser itself, and opens nothing. A session in a workspace whose boundary cannot reach the
     * address ({@link ArtifactServiceDeps.workspaceReach}) is refused, in
     * words saying why, rather than handed an address it cannot open.
     */
    browse: async (instanceId: string, id: string) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const target = readTarget(instance, id);
      if (target instanceof ElysiaStatus) {
        return target;
      }
      const row = newestVersion(target);
      if (row.kind === "browser") {
        return problem(409, {
          code: "artifact-browse-browser",
          detail: `${row.name} is a browser: it is the browser your browser tool drives, so open its pages there.`,
        });
      }
      const pass = deps.browse(instance, row);
      if (pass instanceof ElysiaStatus) {
        return pass;
      }
      const bound = deps.ownWorkspace(instance);
      const [workspace] = bound ? deps.workspaces(bound) : [];
      const unreached = workspace
        ? await deps.workspaceReach(pass.url, workspace.machineId)
        : null;
      if (unreached) {
        return problem(409, {
          code: "artifact-browse-unreached",
          detail: `${unreached}. Ask your parent with handoff for what you need of ${row.name}.`,
        });
      }
      const browsed: Browsed & { link: string } = {
        ...pass,
        link: artifactLink(row.heldFor ?? row.id, row.title),
      };
      return browsed;
    },

    /**
     * Removes one of the session's artifacts (`artifact_delete`, the panel's
     * Remove); every view hears it on the frames it already follows. When
     * its panel showed it:
     * - the person's Remove shows the session's next newest artifact (a draft
     *   canvas still in the composer is not one), as closing a tab does;
     * - the agent's delete closes the panel: an agent taking something away
     *   never brings another artifact forward, not even one the person
     *   opened earlier, as if it wanted the person there (owner: "when u
     *   deleted the preview the preview pane switched to another preview so
     *   as a user i'm thinking u need someting from me on that view"). Only
     *   the person's own open, or an agent's show with its ask, comes
     *   forward.
     * A session up the delegation tree of a writer whose work item ended
     * removes that writer's too ({@link deletable}); the writer's panel that
     * showed it closes, else it hears its artifacts again.
     * Answers what the panel shows after.
     */
    remove: async (instanceId: string, id: string, by: PanelHand) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = deletable(instance, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const removed = {
        id: row.id,
        kind: row.kind,
        name: row.name,
        title: row.title,
      };
      const wasShown = deps.showing(instance.id) === row.id;
      const writerShown = row.instanceId !== instance.id && inPanel(row);
      // A project's page is its source in the project's folder: both go, the
      // source first, so a refused commit leaves the page as it was.
      if (isProjectPage(row)) {
        const refused = await deps.dropPage(instance, row.projectId, row.name);
        if (refused) {
          return refused;
        }
      }
      discard(row, instance.id);
      if (row.instanceId !== instance.id) {
        if (writerShown && row.instanceId !== null) {
          deps.close(row.instanceId);
        } else {
          relistOf(row);
        }
      }
      const after: Removed = {
        removed,
        showing: await shownAfterRemove(instance, by, wasShown),
      };
      return after;
    },

    /**
     * Session `instanceId`'s browser artifact, once its work item ended: it
     * goes from every list, and the panel that showed it closes. Its
     * browser itself is its project's (or its machine's), shared by every
     * session there, and stays. Nothing when it has none.
     */
    dropBrowser: (instanceId: string): void => {
      const row = db
        .ofInstance(instanceId)
        .find((one) => one.kind === "browser");
      if (!row) {
        return;
      }
      const shown = inPanel(row);
      discard(row);
      if (shown) {
        deps.close(instanceId);
      } else {
        deps.relist(instanceId);
      }
    },

    /**
     * Project `projectId`'s page `name` once its source left the folder
     * (hub kept-blocks.ts `pageSourcePaths` holds none now): it goes,
     * and the panel that showed it closes. Nothing when it has none.
     */
    sourceGone: (projectId: string, name: string): void => {
      const row = db.projectPage(projectId, name);
      if (!row) {
        return;
      }
      const shown = inPanel(row);
      discard(row);
      if (shown && row.instanceId !== null) {
        deps.close(row.instanceId);
      } else {
        relistOf(row);
      }
    },

    /**
     * A view's word that it has (or could not load) the artifact at the
     * revision it was opened at: the show waiting on that revision answers
     * from it. A word on a revision no show waits for is kept for one that
     * starts waiting (a fast page answers before the publish returns).
     */
    shown: (instanceId: string, id: string, ack: ShownAck) => {
      const row = viewed(instanceId, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      if (ack.ok && row.instanceId === instanceId) {
        db.update(row.id, { openedRevision: row.revision });
        // The person's look (needs.ts rule 6): their own mark in the doc, on every device.
        docs.transact(row.id, "hub", (doc) =>
          setMeta(doc, "lookedAt", new Date().toISOString())
        );
        deps.looked(row.id);
        deps.needsMoved();
      }
      const waiter = waiting.get(shownKey(row.id, ack.revision));
      if (waiter) {
        waiter.answer(ack);
      } else if (heard.get(row.id)?.revision !== ack.revision) {
        // Kept for a show that starts waiting on it: the first word on a
        // revision, until a show takes it or a newer revision is shown.
        heard.set(row.id, ack);
      }
      const said: { heard: true } = { heard: true };
      return said;
    },

    /**
     * A view's word that its frame takes the artifact in at `revision`
     * still (mounted, or at a load event): the show waiting on that
     * revision waits on, its quiet counted from now.
     */
    taking: (instanceId: string, id: string, word: ShownTaking) => {
      const row = viewed(instanceId, id);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      waiting.get(shownKey(row.id, word.revision))?.alive();
      const said: { heard: true } = { heard: true };
      return said;
    },

    /**
     * The pins on the session's artifacts (one, or all of them), with their
     * threads and anchors: `open` (unresolved), `resolved`, or `all`; with
     * `since`, only pins with something newer than it. Read by the session
     * itself (`bySession`, its comment_read tool), what it reads counts as
     * heard; the person's own reads of them (the app's pane) never do, or
     * every pin the app showed would be stamped heard and never delivered.
     */
    commentRead: (
      instanceId: string,
      query: {
        artifact?: string | undefined;
        bySession: boolean;
        filter: "open" | "resolved" | "all";
        since?: string | undefined;
      }
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const reads = query.bySession ? readable : panelRead;
      const asked =
        query.artifact === undefined
          ? undefined
          : reads(instance, query.artifact);
      if (asked instanceof ElysiaStatus) {
        return asked;
      }
      const rows = asked ? [asked] : db.ofInstance(instance.id);
      const readAt = new Date().toISOString();
      const newest = (pin: Pin) =>
        [pin.resolvedAt, pin.movedAt, ...pin.thread.map((entry) => entry.at)]
          .filter((at): at is string => !!at)
          .reduce((a, b) => (b > a ? b : a), pin.at);
      const artifacts = rows.flatMap((row) => {
        const doc = docs.doc(row.id);
        const groups = {
          ...Object.fromEntries(doc.getMap<InkGroup>("moved").entries()),
          ...Object.fromEntries(doc.getMap<InkGroup>("ink").entries()),
        };
        const pins = pinsToTell(readPins(doc).values())
          .filter((pin) =>
            query.filter === "all"
              ? true
              : (query.filter === "resolved") === !!pin.resolvedAt
          )
          .filter((pin) => !query.since || newest(pin) > query.since)
          .sort((a, b) => a.number - b.number);
        if (query.bySession && takes(instance, row)) {
          readHeard(row.id, pins, readAt, instance);
        }
        const answered = pins.map((pin) => {
          const inkBox = pin.ink ? groups[pin.ink]?.page : undefined;
          const link = linkOfPin(row.id, pin);
          return inkBox ? { ...pin, inkBox, link } : { ...pin, link };
        });
        const address = getMeta(doc, "sentUrl") ?? routeOf(row.id);
        const directions = directionsOf(row);
        return answered.length > 0
          ? [
              {
                id: row.id,
                kind: row.kind,
                name: row.name,
                link: artifactLink(row.id, row.title),
                address,
                ...(directions.length > 0 ? { directions } : {}),
                pins: answered,
              },
            ]
          : [];
      });
      const comments: CommentRead = { artifacts, at: readAt };
      return comments;
    },

    /**
     * The agent asks the person about elements of an artifact's screen, or
     * its whole layout (`artifact_ask`, core element-asks.ts): recorded as
     * its session's question standing on that artifact (deps
     * `elementQuestion`), drawn on the artifact's live preview wherever it
     * is open, and answered only by his own press there; an artifact of its
     * own comes to the front of its panel, as `artifact_show` brings it, so
     * the question opens on the screen it asks about. An artifact with no
     * page to draw it on (a canvas, the browser) asks nothing.
     */
    elementAsk: async (instanceId: string, asked: ElementAskInput) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const row = readTarget(instance, asked.artifact);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      if (row.kind === "canvas" || row.kind === "browser") {
        return problem(409, {
          code: "artifact-ask-no-page",
          detail: `${row.name} is a ${row.kind}: a question stands on a page, a preview or a design graph's story.`,
        });
      }
      const checked = await elementsChecked(instance, row, asked);
      if (checked instanceof ElysiaStatus) {
        return checked;
      }
      // Asked of the person only on a screen that can be shown to them.
      const unshown =
        (await pageUnbuilt(row)) ??
        (await unbuilt.changedOnceBuilt(row, () => Promise.resolve()));
      if (unshown !== null) {
        return problem(409, {
          code: "artifact-ask-unbuilt",
          detail: artifactToolWords.askUnbuilt(row.name, unshown),
        });
      }
      const { nearOf } = checked;
      const { task, waits } = asked;
      const question = deps.elementQuestion(instance, {
        kind: "question",
        questions: asked.questions.map((one) => ({
          question: one.question,
          header: one.header,
          kind: "look",
          multiSelect: false,
          options: one.options.map((option) => ({
            label: option.label,
            ...(option.next ? { next: option.next } : {}),
          })),
          ...(one.recommend ? { recommend: one.recommend } : {}),
        })),
        blocks: stops(waits),
        waits,
        ...(task ? { task } : {}),
        on: {
          artifact: row.id,
          asks: asked.questions.map((one) => ({
            ...(one.element
              ? { element: one.element, ...nearOf(one.element) }
              : {}),
            ...(one.options.every((option) => option.set)
              ? { sets: one.options.map((option) => option.set ?? {}) }
              : {}),
          })),
        },
      });
      if (row.instanceId !== instance.id) {
        return question;
      }
      const shown = await show(row, instance.id);
      return shown.opened
        ? question
        : { ...question, words: `${question.words} ${shown.why}` };
    },

    /**
     * The agent answers a pin in its thread, shown at once wherever the
     * artifact is open. A reply that needs the person's choice carries its
     * `question` in the shape `ask` takes: it is recorded as the session's
     * question standing on the pin (deps `pinQuestion`), which reaches the
     * person (or, from a delegate, its parent) as any of its questions
     * does, and the entry names it. Any other reply is a reply: it stays on
     * the page and waits on nobody.
     */
    commentReply: async (
      instanceId: string,
      pinId: string,
      reply: { files?: string[]; question?: unknown; text: string }
    ) => {
      const { files, text } = reply;
      const asker = deps.instance(instanceId);
      const question = await replyQuestion(asker, reply.question);
      if (question instanceof ElysiaStatus) {
        return question;
      }
      const found = pinIn(instanceId, pinId);
      if (found instanceof ElysiaStatus) {
        return found;
      }
      const { row, pin } = found;
      const entry: ThreadEntry = {
        id: crypto.randomUUID(),
        by: "agent",
        from: sentToOf(instanceId),
        text,
        at: new Date().toISOString(),
        ...(files && files.length > 0 ? { files: [...new Set(files)] } : {}),
      };
      const heldBytes = threadBytes(readPins(docs.doc(row.id)).values());
      if (heldBytes + entryBytes(entry) > COMMENT_LIMITS.bytes) {
        return problem(409, {
          code: "artifact-thread-full",
          detail: commentsFull(heldBytes, COMMENT_LIMITS.bytes, "reply"),
        });
      }
      const asked =
        question && asker
          ? deps.pinQuestion(asker, {
              kind: "question",
              ...question,
              pin: { artifact: row.id, id: pin.id, number: pin.number },
            })
          : undefined;
      const written: ThreadEntry = asked ? { ...entry, ask: asked.id } : entry;
      docs.transact(row.id, "hub", (doc) => {
        // A pin heard before the hub kept who heard it names the one that
        // answers. What the person wrote since stays owed: the reply may
        // have been written without it.
        if (!(pin.sentTo || pin.waitedAt || pinUnsent(pin))) {
          stampHeard(doc, pin, pin, written.at, { to: sentToOf(instanceId) });
        }
        writeEntry(doc, pin.id, written);
        answeredHere(doc, pin.id, written.at);
      });
      const replied: {
        asked?: string;
        entry: ThreadEntry;
        link: string;
        number: number;
        pin: string;
      } = {
        pin: pin.id,
        number: pin.number,
        link: linkOfPin(row.id, pin),
        entry: written,
        ...(asked ? { asked: asked.words } : {}),
      };
      return replied;
    },

    /**
     * Artifact `id`'s doc moved by the person's hand: each agent's reply on
     * its pins that carries a question still open is answered by his reply
     * after it in the thread, in his words, or dismissed by his resolve
     * (deps `pinAnswered`; one no longer open is left as it is).
     */
    pinThreadsMoved: (id: string): void => {
      for (const pin of readPins(docs.doc(id)).values()) {
        pin.thread.forEach((entry, at) => {
          if (entry.by !== "agent" || entry.ask === undefined) {
            return;
          }
          const reply = pin.thread
            .slice(at + 1)
            .find((after) => after.by === "person");
          if (reply) {
            deps.pinAnswered(entry.ask, { reply: reply.text });
          } else if (pin.resolvedAt && pin.resolvedBy === "person") {
            deps.pinAnswered(entry.ask, { resolved: "person" });
          }
        });
      }
    },

    /** The agent resolves a pin, with a last reply when given; the person can reopen it. */
    commentResolve: (instanceId: string, pinId: string, text?: string) => {
      const found = pinIn(instanceId, pinId);
      if (found instanceof ElysiaStatus) {
        return found;
      }
      const { row, pin } = found;
      const at = new Date().toISOString();
      const last = text
        ? {
            id: crypto.randomUUID(),
            by: "agent" as const,
            from: sentToOf(instanceId),
            text,
            at,
          }
        : undefined;
      // The last line goes in while the comments have the room for it.
      const said =
        last &&
        threadBytes(readPins(docs.doc(row.id)).values()) + entryBytes(last) <=
          COMMENT_LIMITS.bytes
          ? last
          : undefined;
      // The agent's resolve is an answer: the person's next look takes it in (core `newAnswer`).
      const resolved: Pin = {
        ...pin,
        thread: said ? [...pin.thread, said] : pin.thread,
        resolvedAt: at,
        resolvedBy: "agent",
      };
      // The agent's own resolve is not the person's to tell it of.
      docs.transact(row.id, "hub", (doc) => {
        if (said) {
          writeEntry(doc, pin.id, said);
        }
        writeResolve(doc, pin.id, { at, by: "agent" });
        answeredHere(doc, pin.id, at);
        if (pin.heard !== undefined) {
          writeDelivery(doc, pin.id, {
            notSent: pin.notSent,
            sentAt: pin.sentAt,
            sentTo: pin.sentTo,
            waitedAt: pin.waitedAt,
            heard: pinSaid(resolved),
          });
        }
      });
      // Its resolve closes what its replies asked there.
      for (const entry of pin.thread) {
        if (entry.by === "agent" && entry.ask !== undefined) {
          deps.pinAnswered(entry.ask, { resolved: "agent" });
        }
      }
      const done: {
        link: string;
        number: number;
        pin: string;
        resolvedAt: string;
      } = {
        pin: pin.id,
        number: pin.number,
        link: linkOfPin(row.id, pin),
        resolvedAt: at,
      };
      return done;
    },

    /**
     * The person changed artifact `id`'s doc: what of it the session hasn't
     * heard goes once quiet ({@link personMarked}). A comment they deleted
     * while it waited for its session's machine is taken back first, the ones
     * that waited beside it owed again.
     */
    personMarked: (id: string): void => {
      const row = db.get(id);
      const doc = row && docs.doc(id);
      const waits = doc && getMeta(doc, "waits");
      if (row?.instanceId && doc && waits && waitsOnItsMachine(waits)) {
        const again = deps.deletedWaiting(
          row.instanceId,
          id,
          new Set(readPins(doc).keys())
        );
        docs.transact(id, "hub", (live) => unhear(live, again));
      }
      personMarked(id);
    },
    wroteLast,

    /** Every question session `instanceId`'s delegation tree put to the person, open or answered ({@link askedBy}). */
    questions: (instanceId: string) => {
      const instance = sessionOf(instanceId);
      return instance instanceof ElysiaStatus ? instance : askedBy(instance);
    },

    /** What session `instanceId` put to the person outside a tool call, its own artifacts' (core parked.ts, {@link parkedOf}). */
    parked: (instanceId: string, every = false) => {
      const instance = sessionOf(instanceId);
      return instance instanceof ElysiaStatus
        ? instance
        : parkedOf(instance, every);
    },

    /** The same questions as session `instanceId`'s own screen lists them (core session-questions.ts). */
    sessionQuestions: (instanceId: string) => {
      const instance = sessionOf(instanceId);
      return instance instanceof ElysiaStatus
        ? instance
        : sessionQuestionsOf(instance);
    },

    /**
     * `question_close`: the session takes question `question` (it acted on
     * his answer, `why` his words quoted) or withdraws it (`why` what
     * superseded it). Kept in the artifact's doc
     * (`meta.questionsClosed`), the hub's alone to write; nothing is
     * deleted. Neither counts as asking the person (needs.ts), and a newer
     * answer of his to one taken stands answered again.
     */
    closeQuestion: (
      instanceId: string,
      asked: { as: QuestionClose["as"]; question: string; why: string }
    ) => {
      const instance = sessionOf(instanceId);
      if (instance instanceof ElysiaStatus) {
        return instance;
      }
      const asking = questionNamed(instance, asked.question);
      if (asking instanceof ElysiaStatus) {
        return asking;
      }
      const { row, question } = asking;
      const close: QuestionClose = {
        as: asked.as,
        at: new Date().toISOString(),
        by: instance.id,
        why: asked.why.trim(),
      };
      docs.transact(row.id, "hub", (doc) => {
        const meta = docMeta(doc);
        meta.set("questionsClosed", {
          ...closesOf(doc),
          [question.key]: close,
        });
      });
      console.log(
        `[artifacts] ${row.name} ${question.key} ${close.as} by ${instance.id}`
      );
      if (close.as === "withdrawn" && question.kind === "card") {
        // Its member in Decision rules has it no more, and stops.
        deps.decides.withdrawn(row.id, question.key.slice(CARD_KEY.length), {
          at: new Date(close.at),
          by: instance.id,
          question: question.words,
          why: close.why,
        });
      }
      deps.needsMoved();
      deps.questionsMoved(row.id);
      const closed: QuestionClosed = {
        as: close.as,
        link: question.link,
        words: question.words,
      };
      return closed;
    },

    /** Anyone changed artifact `id`'s doc, `by` whom: what waits on its answers moves ({@link answersMoved}). */
    answersMoved: (id: string, by: CanvasAuthor): void => {
      const row = db.get(id);
      if (deps.changing.keysOn(id).size > 0) {
        deps.changing.moved();
      }
      if (row) {
        answersMoved(row, by);
      }
    },

    /**
     * The page's pictures of the marks the person just made there (core
     * `MarkPictures`), each a crop round one pin (its ink's, when it stands
     * on ink), by the pin's id, kept on disk ({@link heldPictures}): the next
     * delivery carries the ones it delivers. A later post replaces a mark's
     * picture.
     */
    pictures: (instanceId: string, id: string, body: MarkPictures) => {
      const mine = heldBy(instanceId, id);
      if (mine instanceof ElysiaStatus) {
        return mine;
      }
      const { row } = mine;
      // On disk before the page hears it was held: a restart keeps it for the delivery.
      held.hold(row.id, body);
      const kept: { held: number } = { held: held.marks(row.id).length };
      return kept;
    },

    /**
     * After a restart: each artifact whose row says it owes its session
     * something not yet tried, or whose doc was written by a build that
     * keeps no such word (db/artifacts.ts `marksToDeliver`), has its
     * delivery scheduled again, so the person's marks and a sheet's saves
     * and errors written just before it went down still go, however long it
     * was down, and no other doc is loaded for them. Every page answered
     * whole and not sent goes too ({@link sendIfWhole}), to whoever holds it
     * now.
     */
    resumeMarks: async (): Promise<void> => {
      resumeOwed(db.marksToDeliver());
      // A page answered whole goes, however long ago: one whose writer had
      // ended waited for a holder before (sendAnswered). Read, it settles.
      // Only the rows that say they hold an answer not yet judged, each on a
      // turn of its own.
      for (const id of db.answersToSend()) {
        await nextTurn();
        const sendable = wholeToSend(id);
        if (sendable) {
          // The hub's own act, as docs.ts names the hub's writes.
          sendIfWhole(sendable.row, "agent");
        }
      }
    },

    /**
     * The person's Send (the panel's Send, a page's `cawco.send`): their
     * picks are applied (`sending`) and the session hears it has new
     * responses to read ({@link ArtifactServiceDeps.signal}), the note
     * (`body.text`) kept as `sentText` for `artifact_read`. Their comments
     * are not its to carry: they go by themselves ({@link marked}). With
     * `body.pins`, a comment's Try again after a delivery no one took: those
     * comments go now ({@link retry}), and the page's Send time stands. A
     * Send with nothing new is refused. Each Send says in the journal which
     * `route` took it and which control (`body.control`) it came from
     * ({@link saySend}).
     */
    send: async (
      instanceId: string,
      id: string,
      body: SendBody,
      route: string
    ) => {
      const mine = heldBy(instanceId, id);
      if (mine instanceof ElysiaStatus) {
        return mine;
      }
      const { instance, row } = mine;
      const doc = docs.doc(row.id);
      const state = stateOf(doc);
      const sent = await sentAs(instance, row, body, route);
      if (sent instanceof ElysiaStatus) {
        return sent;
      }
      const choices: ArtifactChoices = { choices: state, ...metaOf(doc) };
      return choices;
    },

    /**
     * The person's I'm done picking on a project's decision page (the
     * Decisions tab, the board's Set up: decisions.ts `send`), heard by
     * `to`: the session that wrote it while it stands, else the project's
     * Caw. The same Send as {@link send}'s, whoever hears it. Answers the
     * session that heard it, or why its project holds it.
     */
    notesOf,
    sendPage: async (id: string, route: string, to: PageHearer) => {
      const row = db.get(id);
      if (!row) {
        return problem(404, {
          code: "artifact-unknown",
          detail: artifactToolWords.noArtifact(id),
        });
      }
      const came = await sendPage(
        row,
        { control: "decisions-done" },
        route,
        to
      );
      // A Send that tells (sendPage's default) always answers what came of it.
      if (came === null) {
        throw new Error(`${labelOf(row)}: its Send told no one.`);
      }
      return came;
    },

    /**
     * Session `instanceId`'s status moved: running, it is told what the
     * person sent on its artifacts that it has not had (marks and answers,
     * its rows say, db/artifacts.ts `owingOf`), which no project holds. What
     * a project holds goes to it the same way (triggers.ts `statusMoved`).
     */
    statusMoved: (instanceId: string): void => {
      if (deps.instance(instanceId)?.status !== "running") {
        return;
      }
      for (const { id, marks } of db.owingOf(instanceId)) {
        if (coming(id)) {
          continue;
        }
        if (marks) {
          marked(id);
        } else {
          answersNow(id);
        }
      }
    },

    /**
     * What a project holds of what the person sent of artifact `id` moved
     * (triggers.ts `artifactWaits`): said on it, for every surface that
     * shows it. `by`: the session that has all of it now, which each send
     * that waited names from here on.
     */
    waits: (id: string, now: HeldSends | null, by?: string): void => {
      const was = db.get(id) ? getMeta(docs.doc(id), "waits") : undefined;
      if (!db.get(id) || Bun.deepEquals(was ?? null, now)) {
        return;
      }
      docs.transact(id, "hub", (live) => {
        const meta = docMeta(live);
        if (was && by !== undefined) {
          stampTaken(live, was, sentToOf(by));
        }
        if (now) {
          meta.set("waits", now);
        } else {
          meta.delete("waits");
        }
      });
      deps.needsMoved();
    },

    /**
     * What of artifact `id` waits for the machine its session is on moved
     * (away-sends.ts): said on it as what its project holds is
     * (`waits`), which stands before it. `of`: what the send that moved
     * carries, the session it is for, and, when it ended unsent, why.
     */
    awaiting(id: string, now: HeldSends | null, of: AwaitedSend): void {
      const row = db.get(id);
      const doc = row && docs.doc(id);
      const was = doc && getMeta(doc, "waits");
      if (!(row && doc) || (was && !waitsOnItsMachine(was))) {
        return;
      }
      if (of.ended !== null) {
        const why = of.ended;
        docs.transact(id, "hub", (live) => unhear(live, of.pins, why));
        if (of.picks) {
          answersUntaken(id, why, judge(row).answers);
        }
      } else if (now) {
        docs.transact(id, "hub", (live) => holdAgain(live, of));
      }
      const oldest =
        now && was && was.at < now.at ? { ...now, at: was.at } : now;
      // One taken back told no session: only a send that went names who has it.
      this.waits(id, oldest, of.gone ? of.by : undefined);
    },

    /**
     * What was held of artifact `id` before holds were said on it, each at
     * its time in `ats`, marked so once (server.ts `HELD_SENDS_SAID`): the
     * hub stamped each send right after its project held it, so the first
     * stamp at or after a hold is that send's.
     */
    markHeld: (id: string, ats: readonly string[]): void => {
      if (!db.get(id)) {
        return;
      }
      docs.transact(id, "hub", (live) => markWaited(live, ats));
    },
  };
};

/** What a send that waits for its machine carries of an artifact, whom it is for, and what became of it ({@link ArtifactService.awaiting}). */
export interface AwaitedSend extends CarriedOf {
  by: string;
  /** Why it ended unsent; null while it waits or once it went. */
  ended: string | null;
  /** Its session has it, or is being handed it. */
  gone: boolean;
}

/** Whether a page's hold is of its session's own machine (away-sends.ts), which it names, and not of its project's. */
const waitsOnItsMachine = ({ cause, why }: HeldSends): boolean =>
  cause === "machine" && why !== undefined;

/** What `of` carries, said to have reached a session whose machine had in fact fallen silent, held again. */
const holdAgain = (doc: Doc, { picks, pins }: CarriedOf): void => {
  for (const id of pins) {
    const pin = readPin(doc, id);
    if (pin?.sentAt && pin.sentTo) {
      writeDelivery(doc, id, {
        heard: pin.heard,
        sentAt: pin.sentAt,
        waitedAt: pin.sentAt,
      });
    }
  }
  const meta = docMeta(doc);
  if (picks && meta.get("sentAt") && meta.get("sentTo")) {
    meta.set("sentWaited", true);
    meta.delete("sentTo");
  }
};

/** Comments `pins`, whose waiting send no session had, owed again whole; `why` it ended unsent, said on each with its Try again. */
const unhear = (doc: Doc, pins: readonly string[], why?: string): void => {
  const at = new Date().toISOString();
  for (const id of pins) {
    const pin = readPin(doc, id);
    if (pin?.waitedAt) {
      for (const { sentAt, ...entry } of pin.thread) {
        if (entry.by === "person" && sentAt && sentAt >= pin.waitedAt) {
          writeEntry(doc, id, entry);
        }
      }
      writeDelivery(doc, id, why === undefined ? {} : { notSent: { at, why } });
    }
  }
};

/** Each send of `doc` that waited among what `was` says was held, heard by `to` now. */
const stampTaken = (doc: Doc, was: HeldSends, to: SentTo): void => {
  const meta = docMeta(doc);
  if (meta.get("sentWaited") && waitsStill(meta.get("sentAt"), was)) {
    meta.set("sentTo", to);
  }
  for (const pin of readPins(doc).values()) {
    if (waitsStill(pin.waitedAt, was)) {
      writeDelivery(doc, pin.id, {
        heard: pin.heard,
        notSent: pin.notSent,
        sentAt: pin.sentAt,
        sentTo: to,
      });
    }
  }
};

/** When each of the person's words in `pin`'s thread was sent. */
const sentOn = (pin: Pin): string[] =>
  pin.thread.flatMap((entry) =>
    entry.by === "person" && entry.sentAt ? [entry.sentAt] : []
  );

/** Each send of `doc` that was held, at `held`, marked so (core held-sends.ts): the first stamp at or after each hold. */
const markWaited = (doc: Doc, held: readonly string[]): void => {
  const meta = docMeta(doc);
  const page = meta.get("sentAt");
  const pins = [...readPins(doc).values()];
  const stamps = [...pins.flatMap(sentOn), ...(page ? [page] : [])].sort();
  const waited = new Set(
    held.map((at) => stamps.find((stamp) => stamp >= at) ?? "")
  );
  if (page && waited.has(page)) {
    meta.set("sentWaited", true);
  }
  for (const pin of pins) {
    const waitedAt = sentOn(pin).findLast((stamp) => waited.has(stamp));
    if (waitedAt) {
      writeDelivery(doc, pin.id, {
        heard: pin.heard,
        notSent: pin.notSent,
        sentAt: pin.sentAt,
        sentTo: pin.sentTo,
        waitedAt,
      });
    }
  }
};

export type Artifacts = ReturnType<typeof createArtifacts>;
