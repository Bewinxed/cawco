/**
 * An agent's block in its reply (tsk-330): a fenced code block whose info
 * string is `openui name="…"`, holding an OpenUI Lang program over the block
 * library (views-library.ts `blockLibrary`). The transcript draws it in
 * place of the code; a later fence under the same name in the same
 * conversation is its newer version. A fence with no name, or a name it
 * can't read, stays code.
 *
 * Kept as an artifact, a block is a `page` whose program is the block's
 * (hub decision-program.ts reads which library a program is written over
 * from its root, {@link programLibraryOf}), named by its name's slug
 * ({@link inlineBlockSlug}), so the transcript knows the artifact again.
 */

import {
  type CardQuestion,
  type CardWaits,
  cardQuestionRefusal,
  QUESTION_KINDS,
  type Shown,
  stops,
} from "./ask-card";
import type { AskAnswer, AskedQuestion, AskState } from "./asks";
import { DECISION_ID } from "./decision-id";
import { fencedBlocks } from "./markdown-code";
import { nameSlug } from "./name-slug";
import { transcriptWords } from "./words/transcript";

/** A block's fence language. */
export const INLINE_BLOCK_LANG = "openui";

const SPACES = /\s+/gu;
/** `name="…"` in a fence's info string, after its language. */
const NAME = /(?:^|\s)name\s*=\s*"([^"\n]*)"/u;

/**
 * The name a fence gives its block, from its language and the rest of its
 * info string (its first word, and what follows it); null when the fence
 * is no block: another language, no name, or an empty one.
 */
export const inlineBlockName = (
  lang: string | undefined,
  meta: string | undefined
): string | null => {
  if (lang !== INLINE_BLOCK_LANG) {
    return null;
  }
  const name = NAME.exec(meta ?? "")?.[1]
    ?.replace(SPACES, " ")
    .trim();
  return name || null;
};

/** One block in a text, in order: its name and its program as written. */
export interface InlineBlockFence {
  name: string;
  source: string;
}

/**
 * Every block `text` holds, in order: each fenced code block whose info
 * string names a block ({@link inlineBlockName}), with its program. A fence
 * still open at the text's end (a reply being written) counts, its program
 * as far as it goes. Cheap on a text with none: one `includes`.
 */
export const inlineBlocksIn = (text: string): InlineBlockFence[] => {
  if (!text.includes(INLINE_BLOCK_LANG)) {
    return [];
  }
  return fencedBlocks(text).flatMap((block) => {
    const name = inlineBlockName(block.lang, block.meta);
    return name ? [{ name, source: block.code }] : [];
  });
};

/** The artifact name a block is kept under: its name as a slug (name-slug.ts). */
export const inlineBlockSlug = (name: string): string =>
  nameSlug(name) || "block";

/** `root = Name(` at a statement's start: the component a program's root is. */
const ROOT = /^\s*root\s*=\s*([A-Za-z_][\w]*)\s*\(/mu;

/**
 * The library a page's program is written over, by its root's component: a
 * decision page's root is `Decisions`; a block's is `Column`. Any other
 * root is read as a decision page's, whose checks name what is wrong.
 */
export const programLibraryOf = (program: string): "decisions" | "block" =>
  ROOT.exec(program)?.[1] === "Column" ? "block" : "decisions";

/**
 * Where a file a block's Image, Video or Audio names is read: an absolute
 * path on the machine of the session that wrote it (hub `GET
 * /api/agents/:machineId/media`, as `show_image` shows one), or a path in
 * its project's folder (`GET /api/projects/:id/folder/raw`, as a report's
 * outputs are drawn). Kept as a page, the hub copies each beside the page.
 */
export type BlockFile =
  { on: "machine"; path: string } | { on: "folder"; path: string };

/** A scheme at a name's start (`https:`, `data:`, `file:`): a web address, never a file. */
const SCHEME = /^[a-z][a-z0-9+.-]*:/iu;
const DOT_SLASH = /^(?:\.\/)+/u;

/** Where `file` is read from; null when it names no file a block may show: empty, a web address, or a path that climbs (`..`). */
export const blockFile = (file: string): BlockFile | null => {
  const path = file.trim();
  if (
    !path ||
    SCHEME.test(path) ||
    path.startsWith("//") ||
    path.split("/").includes("..")
  ) {
    return null;
  }
  return path.startsWith("/")
    ? { on: "machine", path }
    : { on: "folder", path: path.replace(DOT_SLASH, "") };
};

/**
 * One answer of a block's Pick (views-library.ts `Option`), as the question
 * reads it: its label, what happens next, whether its agent recommends it,
 * whether it can't be undone, and what shows it (core ask-card.ts `Shown`,
 * read from its `shows` by {@link shownOfBlock}).
 */
export interface BlockPickOption {
  irreversible?: boolean;
  label: string;
  next?: string;
  recommended?: boolean;
  shows?: Shown;
}

/**
 * A block's Pick (views-library.ts `Pick`, tsk-599): a question the person
 * answers in the block, kept by the block's name and its id, with the
 * card's parts its agent writes (core ask-card.ts).
 */
export interface BlockPick {
  doubt?: string;
  goesOn?: string;
  id: string;
  kind?: string;
  multiple: boolean;
  options: BlockPickOption[];
  question: string;
  since?: string;
  stopped?: string;
  why?: string;
}

/** Claude Code's mark of the option it recommends, which a Pick's answer carried before 2026-12-07. */
const RECOMMENDED_MARK = /\s*\(recommended\)\s*$/iu;

/** An answer's label without the mark of a recommendation an older answer carried. */
export const answerLabel = (said: string): string =>
  said.replace(RECOMMENDED_MARK, "");

/** A block element as the parser hands it: its component's name and its props. */
interface BlockNode {
  props: Record<string, unknown>;
  typeName: string;
}

const isBlockNode = (value: unknown): value is BlockNode =>
  typeof value === "object" &&
  value !== null &&
  "typeName" in value &&
  typeof value.typeName === "string" &&
  "props" in value &&
  typeof value.props === "object" &&
  value.props !== null;

/** A prop's text, trimmed; undefined for anything else or an empty one. */
const propText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/**
 * What an Option's `shows` is, as its question keeps it: an Image's or a
 * Video's file, a Preview's artifact and frame, a Diagram's Mermaid;
 * undefined for any other component, which only its block draws.
 */
export const shownOfBlock = (node: unknown): Shown | undefined => {
  if (!isBlockNode(node)) {
    return;
  }
  const { props } = node;
  const file = propText(props.file);
  const alt = propText(props.alt) ?? propText(props.caption) ?? "";
  switch (node.typeName) {
    case "Image":
      return file ? { image: file, alt } : undefined;
    case "Video":
      return file ? { video: file, alt } : undefined;
    case "Preview": {
      const artifact = propText(props.artifact);
      const frame = propText(props.frame);
      return artifact ? { artifact, ...(frame ? { frame } : {}) } : undefined;
    }
    case "Diagram": {
      const mermaid = propText(props.mermaid);
      return mermaid ? { diagram: mermaid } : undefined;
    }
    default:
      return;
  }
};

/** Why a Pick can't be asked, in a sentence its agent reads; null when it can. */
const pickRefusal = (pick: BlockPick): string | null => {
  if (!DECISION_ID.test(pick.id)) {
    return transcriptWords.blockPickId(pick.id);
  }
  if (!pick.question.trim()) {
    return transcriptWords.blockPickNoQuestion;
  }
  if (pick.options.length < 2) {
    return transcriptWords.blockPickFewOptions;
  }
  const labels = pick.options.map((one) => one.label.trim());
  if (labels.includes("")) {
    return transcriptWords.blockPickNoLabel;
  }
  const twice = labels.find((label, at) => labels.indexOf(label) !== at);
  if (twice !== undefined) {
    return transcriptWords.blockPickSameLabel(twice);
  }
  const recommended = pick.options.filter((one) => one.recommended);
  if (recommended.length > 1) {
    return transcriptWords.blockPickRecommended;
  }
  if (recommended.length === 1 && !pick.why?.trim()) {
    return transcriptWords.blockPickWhy;
  }
  if (!(pick.stopped?.trim() || pick.goesOn?.trim())) {
    return transcriptWords.blockPickWaiting;
  }
  if (!QUESTION_KINDS.some((kind) => kind === pick.kind)) {
    return transcriptWords.blockPickKind(
      QUESTION_KINDS.map((kind) => `"${kind}"`).join(", ")
    );
  }
  return null;
};

/**
 * A Pick as the question its block asks (core asks.ts `QUESTION_ASKED`):
 * one card question (core ask-card.ts) with its options' pictures, its
 * recommendation and what waits on it, kept by the block's name, the
 * Pick's id and `at`, the reply that drew it. A sentence, for its agent,
 * when it can't be asked.
 */
export const pickQuestion = (
  block: string,
  at: string,
  pick: BlockPick
): AskedQuestion | string => {
  const refused = pickRefusal(pick);
  if (refused) {
    return refused;
  }
  const recommended = pick.options.find((one) => one.recommended);
  const why = pick.why?.trim();
  const doubt = pick.doubt?.trim();
  const question: CardQuestion = {
    question: pick.question.trim(),
    multiSelect: pick.multiple,
    ...(pick.kind ? { kind: pick.kind } : {}),
    options: pick.options.map((one) => ({
      label: one.label.trim(),
      ...(one.next?.trim() ? { next: one.next.trim() } : {}),
      ...(one.irreversible ? { irreversible: true } : {}),
      ...(one.shows ? { shows: one.shows } : {}),
    })),
    ...(recommended && why
      ? {
          recommend: {
            option: recommended.label.trim(),
            why,
            ...(doubt ? { doubt } : {}),
          },
        }
      : {}),
  };
  const shown = cardQuestionRefusal(question);
  if (shown) {
    return shown;
  }
  const waits: CardWaits = {
    ...(pick.stopped?.trim() ? { stopped: pick.stopped.trim() } : {}),
    ...(pick.goesOn?.trim() ? { goesOn: pick.goesOn.trim() } : {}),
  };
  const since = pick.since?.trim();
  return {
    kind: "question",
    questions: [question],
    blocks: stops(waits),
    waits,
    ...(since ? { since } : {}),
    block: { name: block, pick: pick.id, at },
  };
};

/**
 * A block's Pick as the session's question stands
 * (`GET /api/instances/:id/block-picks`): its ask, by the block's name and
 * the Pick's id; whether it was answered or dismissed; the labels answered
 * (an older answer's read by {@link answerLabel}); and who answered, where.
 */
export interface BlockPickRecord {
  answers: string[];
  askId: string;
  block: string;
  by: AskAnswer | null;
  outcome: "answered" | "dismissed" | null;
  pick: string;
  state: AskState;
}

/** `GET /api/instances/:id/block-picks`: a session's block questions, whatever their state, newest last. */
export interface BlockPicksRead {
  picks: BlockPickRecord[];
}
