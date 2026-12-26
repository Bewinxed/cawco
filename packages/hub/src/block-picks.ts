/**
 * A Pick in an agent's block (core views-library.ts `Pick`, tsk-599): a
 * question the person answers by pressing an option where the agent drew
 * it. A fence is the reply's text, so the hub reads it: a question nobody
 * recorded sends no push and holds no work. Each Pick is asked as the
 * session's own question (asks.ts `blockQuestion`), one ask row of kind
 * `question` carrying the block it stands in (core asks.ts `block`), so it
 * reaches every screen and push, outlives restarts, is answered once
 * wherever it is answered first, and its answer reaches the session as any
 * answer does, waking it.
 *
 * Read at each assistant frame that is the session's own ({@link
 * createBlockPicks} `frame`, called from the agent socket's turn flow).
 * For each Pick of each named `openui` fence, by the session's block
 * questions under the same block name and Pick id:
 * - one raised from this same reply (`block.at`): nothing, the reply read again;
 * - one answered and not dismissed: nothing, its answer is kept by the id;
 * - one open asking the same question with the same options: nothing,
 *   unless it is off his list while what it asks about is changed;
 * - else it is asked, in place of the open one if there is one.
 *
 * An open question whose block's newest fence no longer holds its Pick is
 * withdrawn by its asker, saying so. A Pick that can't be asked raises
 * nothing, and its session is told why under the ask origin, which wakes it.
 */

import type { AskedQuestion, AskRecord } from "@cawco/core/asks";
import {
  type BlockPick,
  type BlockPickOption,
  type BlockPickRecord,
  type BlockPicksRead,
  inlineBlocksIn,
  pickQuestion,
  shownOfBlock,
} from "@cawco/core/inline-blocks";
import type { InstanceRow } from "@cawco/core/protocol";
import type { NeutralAssistantMessage } from "@cawco/core/session-messages";
import { noticeWords } from "@cawco/core/words/notices";
import { transcriptWords } from "@cawco/core/words/transcript";
import type { ElementNode } from "@openuidev/lang-core";
import type { Asks } from "./asks";
import type { DbShape } from "./db";
import { blockElementsNamed } from "./decision-program";
import { uuidOf } from "./named-uuid";
import { replyBlockText } from "./reply-blocks";

/** A prop's text, trimmed; undefined for anything else or an empty one. */
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const isElement = (value: unknown): value is ElementNode =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  value.type === "element";

/** An Option's answer, as its question reads it. */
const optionOf = (node: ElementNode): BlockPickOption => {
  const next = textOf(node.props.next);
  const shows = shownOfBlock(node.props.shows);
  return {
    label: typeof node.props.label === "string" ? node.props.label : "",
    ...(next ? { next } : {}),
    ...(node.props.recommended === true ? { recommended: true } : {}),
    ...(node.props.irreversible === true ? { irreversible: true } : {}),
    ...(shows ? { shows } : {}),
  };
};

/** A Pick element as its question reads it. */
const pickOf = (node: ElementNode): BlockPick => {
  const { props } = node;
  const said = (key: string) => {
    const text = textOf(props[key]);
    return text ? { [key]: text } : {};
  };
  const options = Array.isArray(props.options)
    ? props.options.filter(isElement).filter((one) => one.typeName === "Option")
    : [];
  return {
    id: typeof props.id === "string" ? props.id : "",
    question: typeof props.question === "string" ? props.question : "",
    options: options.map(optionOf),
    multiple: props.multiple === true,
    ...said("stopped"),
    ...said("goesOn"),
    ...said("kind"),
    ...said("since"),
    ...said("why"),
    ...said("doubt"),
  };
};

/** A named fence: its Picks, and the designs its Previews name. */
interface BlockDrawn {
  name: string;
  picks: BlockPick[];
  previews: string[];
}

/**
 * Every Pick the named fences of `text` hold, by block name, in the order
 * they stand; a name written twice in one text is its last fence's.
 */
const blockPicksIn = (text: string): BlockDrawn[] => {
  const byName = new Map<string, BlockDrawn>();
  for (const { name, source } of inlineBlocksIn(text)) {
    byName.delete(name);
    byName.set(name, {
      name,
      picks: blockElementsNamed(source, "Pick").map(pickOf),
      previews: blockElementsNamed(source, "Preview").flatMap(
        ({ props }) => textOf(props.artifact) ?? []
      ),
    });
  }
  return [...byName.values()];
};

/** A question as two of a Pick's compare: its card's words and pictures, and what waits on it. */
const questionKey = ({ questions, waits, since }: AskedQuestion): string =>
  JSON.stringify({ questions, waits, since });

/** A block question's record as a reader of its block reads it (core `BlockPickRecord`). */
const recordOf = (ask: AskRecord): BlockPickRecord[] => {
  const { asked } = ask;
  if (asked.kind !== "question" || !asked.block) {
    return [];
  }
  const result = ask.answer?.result;
  let outcome: BlockPickRecord["outcome"] = null;
  if (result) {
    outcome = result.behavior === "allow" ? "answered" : "dismissed";
  }
  const said =
    result?.behavior === "allow"
      ? Object.values(result.answers ?? {}).flat()
      : [];
  return [
    {
      askId: ask.id,
      block: asked.block.name,
      pick: asked.block.pick,
      state: ask.state,
      outcome,
      answers: said,
      by: ask.answer?.by ?? null,
    },
  ];
};

export interface BlockPicksDeps {
  readonly asks: Pick<Asks, "blockQuestion" | "withdrawOwn">;
  /** Whether an open question is off the person's list while what it asks about is changed (changing.ts): its Pick drawn again asks it again. */
  readonly changing: (askId: string) => boolean;
  readonly db: Pick<DbShape["asks"], "blockQuestionsOf">;
  /** The artifact a block's Preview names, by its whole id; undefined for a name that is none's. */
  readonly designNamed: (
    instanceId: string,
    name: string
  ) => string | undefined;
  /** The session as the hub holds it now. */
  readonly instance: (instanceId: string) => InstanceRow | undefined;
  /** Says `text` to a session as the hub's quiet note, which the person reads no line of: its next turn reads it, and it starts none. */
  readonly note: (instanceId: string, text: string) => void;
  /** Says `text` to a session as CawCo's own word about an ask (core `ASK_TOLD_ORIGIN`); `line` is what the person reads of it. */
  readonly tell: (instanceId: string, text: string, line: string) => void;
}

export const createBlockPicks = (deps: BlockPicksDeps) => {
  /** One Pick of block `name` in the reply `at`, asked, kept, or refused to its session. */
  const pickDrawn = (
    instance: InstanceRow,
    { name, previews }: BlockDrawn,
    at: string,
    pick: BlockPick,
    held: AskRecord[]
  ): void => {
    const own = held.filter(
      (one) =>
        one.asked.kind === "question" &&
        one.asked.block?.name === name &&
        one.asked.block.pick === pick.id
    );
    if (
      own.some(
        (one) =>
          (one.asked.kind === "question" && one.asked.block?.at === at) ||
          (one.state === "answered" && one.answer?.result.behavior === "allow")
      )
    ) {
      return;
    }
    const asked = pickQuestion(name, at, pick);
    if (typeof asked === "string") {
      deps.tell(
        instance.id,
        transcriptWords.blockPickRefused(name, pick.id, asked),
        noticeWords.askTold.refused
      );
      return;
    }
    const open = own.find((one) => one.state === "open");
    if (
      open?.asked.kind === "question" &&
      questionKey(open.asked) === questionKey(asked) &&
      !deps.changing(open.id)
    ) {
      return;
    }
    const shows = previews.flatMap(
      (one) => deps.designNamed(instance.id, one) ?? []
    );
    try {
      const { words } = deps.asks.blockQuestion(
        instance,
        asked.block && shows.length > 0
          ? { ...asked, block: { ...asked.block, shows } }
          : asked,
        open?.id
      );
      deps.note(instance.id, words);
    } catch (error) {
      deps.tell(
        instance.id,
        transcriptWords.blockPickRefused(
          name,
          pick.id,
          error instanceof Error ? error.message : String(error)
        ),
        noticeWords.askTold.refused
      );
    }
  };

  return {
    /** A session's own assistant frame: raises, replaces or withdraws its blocks' questions. */
    frame(instanceId: string, message: NeutralAssistantMessage): void {
      const text = replyBlockText(message);
      if (text === null) {
        return;
      }
      const blocks = blockPicksIn(text);
      if (blocks.length === 0) {
        return;
      }
      const instance = deps.instance(instanceId);
      if (!instance) {
        return;
      }
      const at = message.uuid ?? uuidOf(`block-picks\u0000${text}`);
      const held = deps.db.blockQuestionsOf(instance.id);
      for (const block of blocks) {
        const { name, picks } = block;
        for (const pick of picks) {
          pickDrawn(instance, block, at, pick, held);
        }
        const kept = new Set(picks.map((pick) => pick.id));
        for (const one of held) {
          const { asked } = one;
          if (
            one.state === "open" &&
            asked.kind === "question" &&
            asked.block?.name === name &&
            asked.block.at !== at &&
            !kept.has(asked.block.pick)
          ) {
            deps.asks.withdrawOwn(
              instance,
              one.id,
              transcriptWords.blockPickGone
            );
          }
        }
      }
    },

    /** The session's block questions, whatever their state, the oldest raised first. */
    read(instanceId: string): BlockPicksRead {
      return {
        picks: deps.db.blockQuestionsOf(instanceId).flatMap(recordOf),
      };
    },
  };
};

export type BlockPicks = ReturnType<typeof createBlockPicks>;
