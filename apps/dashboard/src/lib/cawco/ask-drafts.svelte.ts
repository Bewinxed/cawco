/**
 * What the person has picked and typed on an ask and not sent, by the ask: a
 * question's or a browser ask's (transcript/Prompt), by its request id, and
 * a pick's parked in the composer (transcript/ParkedPrompt), by core
 * `parkedId`. Every card that draws one ask in this tab holds the same draft,
 * and it is kept as every unsent word is (kept-drafts.ts), so a reload, a
 * closed tab or a page the phone put away gives it back.
 *
 * It lives as long as its ask waits: answered, withdrawn or dismissed, here
 * or on another device ({@link endAskDrafts}), every tab's copy goes. An ask
 * that ended while no tab of this browser was open is read off the hub as one
 * next connects ({@link endStaleAskDrafts}).
 *
 * In a database of its own, for the reason Configure's drafts are
 * (config/drafts.svelte.ts). The app starts the keeping (start.ts
 * `startApp`); until then a draft is held in the page alone, so a story's
 * card never opens on what was picked in it before.
 */

import { ASK_USER_QUESTION } from "@cawco/core/ask-tools";
import { SIGN_IN_SHARE } from "@cawco/core/asks";
import { detach } from "@cawco/core/detach";
import { type ParkedItem, parkedId, parkedOver } from "@cawco/core/parked";
import { questionsOf } from "@cawco/core/question";
import type { UserQuestion } from "@cawco/core/session-messages";
import { transcriptWords } from "@cawco/core/words/transcript";
import { entryLine } from "@cawco/core/words-with-files";
import { quote } from "@cawco/providers/quote";
import { untrack } from "svelte";
import { z } from "zod";
import { IconPen } from "#lib/icons.js";
import { hub } from "#lib/platform/hub.js";
import { hubAsk } from "#lib/platform/hub-read.js";
import { toast } from "#lib/platform/toasts.js";
import { track } from "#lib/platform/track.js";
import { browser } from "$app/env";
import { DraftKeeping } from "./draft-keeping";
import type { DraftStore } from "./draft-store";
import { openOneStore } from "./idb";
import { KeptDrafts } from "./kept-drafts";
import { ComposerDraft } from "./transcript/composer-draft.svelte";

const QuestionDraftSchema = z.object({
  /** The answers picked or written so far, by question. */
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
  /** The question the card shows. */
  current: z.number(),
  /** The question whose Other field stands open; null for none. */
  otherAt: z.number().nullable(),
  /** The person's own words for each question, as the entry each is answered with (core words-with-files.ts), whether they are its answer now or not. */
  others: z.record(z.string(), z.string()),
  /** Who the person picked to keep a browser ask's sign-in; none until they pick. */
  share: SIGN_IN_SHARE.optional(),
});
type QuestionDraft = z.output<typeof QuestionDraftSchema>;

const PickDraftSchema = z.object({
  /** A several-pick card's options picked so far, by id: one pick alone is the answer, never a draft. */
  options: z.array(z.string()).default([]),
  /** Other has grown into its field. */
  otherOpen: z.boolean(),
  /** What is written in it, as the entry it is answered with (core words-with-files.ts). */
  own: z.string(),
});
type PickDraft = z.output<typeof PickDraftSchema>;

const RecordSchema = z.object({
  /** The session a parked pick was put by, whose list says whether it waits; absent on an ask, which the hub lists itself. */
  askedBy: z.string().optional(),
  box: z.string().optional(),
  fields: z.union([QuestionDraftSchema, PickDraftSchema]),
  key: z.string(),
  tab: z.string().optional(),
  taken: z.boolean().optional(),
  took: z.string().optional(),
  updatedAt: z.number(),
});
type AskRecord = z.output<typeof RecordSchema>;

const STORE = "drafts";
let opening: Promise<IDBDatabase> | null = null;
/** The app keeps the drafts ({@link startAskDrafts}). */
let keeps = false;

/** Keeps every ask's draft from now on; returns the stop. */
export function startAskDrafts(): () => void {
  keeps = true;
  return () => {
    keeps = false;
  };
}

/** The first words of a draft: his own, else what he picked. */
const firstWords = ({ fields }: AskRecord): string =>
  ("answers" in fields
    ? [...Object.values(fields.others), ...Object.values(fields.answers).flat()]
    : [fields.own]
  )
    .map(entryLine)
    .find(Boolean) ?? "";

const kept = new KeptDrafts<AskRecord>({
  notes: "asks",
  words: ({ askedBy, fields }) => ({ askedBy, fields }),
  lay: (words) =>
    RecordSchema.safeParse({
      ...(words as object),
      key: "",
      updatedAt: 0,
    }).data,
  open: () => {
    opening ??= openOneStore("cawco-asks", STORE, "key");
    return opening;
  },
  store: STORE,
  read: (raw) => RecordSchema.safeParse(raw).data,
  keyOf: ({ key }) => key,
  under: (key, record) => ({ ...record, key }),
  dropped: (record) => {
    // Picks alone have no words of his to name them by.
    const words = firstWords(record);
    if (words) {
      toast.info(transcriptWords.draftDropped(`"${quote(words)}"`), {
        icon: IconPen,
      });
    }
  },
});

/** The answers a question's, a permission's or a browser ask's card offers. */
export type AnswerPress = "allow" | "always" | "answer" | "deny";

/** An answer given and not landed: what was pressed, and what it went out as. */
interface SentAnswer {
  /** The command it went out as (stores/ledger.svelte.ts). */
  commandId: string | null;
  /** The button pressed last, for its pending and failed marks. */
  pressed: AnswerPress | null;
  /** What the hub refused a browser's take-over with. */
  takeRefused: string | null;
  /** A take-over on its way, which goes out as no command. */
  taking: boolean;
}

/** The person's own words for one question of an ask, as its composer writes them. */
export class OwnWords {
  /** The composer's: it holds a file on its way to the hub, which the ask's draft takes once it is there. */
  readonly draft = new ComposerDraft({ byReference: true });
  /** What of it the ask's draft holds, or the last it was filled with (transcript/OwnAnswer). */
  put = "";
}

/** One ask's draft in this tab, the same for every card that draws the ask. */
class AskDraft<F extends QuestionDraft | PickDraft> {
  /** What is picked and typed; changed in place. */
  value = $state() as F;
  /** Its answer on the way, this tab's alone: a card that comes back to the ask finds it out, and answers nothing twice. */
  readonly sent = $state<SentAnswer>({
    commandId: null,
    pressed: null,
    takeRefused: null,
    taking: false,
  });
  readonly #own = new Map<string, OwnWords>();
  readonly #blank: string;
  readonly #store: DraftStore<F>;
  readonly #id: string;
  #cards = 0;
  #keeping: DraftKeeping<F> | null = null;

  constructor(
    id: string,
    shape: z.ZodType<F>,
    blank: () => F,
    askedBy: string | undefined,
    /** The ask still waits; once it doesn't, nothing of its draft is written again. */
    waits: () => boolean
  ) {
    this.#id = id;
    this.value = blank();
    this.#blank = JSON.stringify(blank());
    this.#store = {
      empty: blank(),
      giveBack: (box) => kept.giveBack(box),
      open: async (box, wanted) => {
        const opened = await kept.openAtOnce(box, wanted);
        const fields = shape.safeParse(opened?.record.fields).data;
        return opened && fields && waits()
          ? { ...opened, content: fields }
          : null;
      },
      save: (box, fields) => {
        if (!waits()) {
          return kept.end(box);
        }
        const record = JSON.stringify(fields) !== this.#blank && {
          askedBy,
          fields,
          key: box,
          updatedAt: Date.now(),
        };
        return kept.write([[box, record || null]]);
      },
    };
  }

  get keep(): F {
    return $state.snapshot(this.value) as F;
  }

  get hasContent(): boolean {
    return JSON.stringify(this.value) !== this.#blank;
  }

  fill(fields: F): void {
    this.value = fields;
  }

  /** What the person writes of their own on question `asked` of it; a pick asks one, unnamed. */
  own(asked = ""): OwnWords {
    let words = this.#own.get(asked);
    if (!words) {
      words = new OwnWords();
      this.#own.set(asked, words);
    }
    return words;
  }

  /** A card draws the ask: its draft is read back with the first, and what waits is written as the last goes. Returns the card's going. */
  hold(): () => void {
    this.#cards += 1;
    if (keeps) {
      this.#keeping ??= new DraftKeeping(this.#store, this, this.#id);
    }
    return () => {
      this.#cards -= 1;
      if (this.#cards === 0) {
        this.#keeping?.stop();
        this.#keeping = null;
      }
    };
  }

  changed(): void {
    this.#keeping?.changed();
  }
}

/** The drafts of one kind of ask, by the ask's id. */
class AskDrafts<F extends QuestionDraft | PickDraft> {
  readonly #held = new Map<string, AskDraft<F>>();
  readonly #shape: z.ZodType<F>;
  readonly #blank: () => F;

  constructor(shape: z.ZodType<F>, blank: () => F) {
    this.#shape = shape;
    this.#blank = blank;
  }

  /** Ask `id`'s draft; on the server, which holds no one's, a blank one of its own. */
  of(id: string, askedBy?: string): AskDraft<F> {
    const had = this.#held.get(id);
    if (had) {
      return had;
    }
    const draft: AskDraft<F> = new AskDraft(
      id,
      this.#shape,
      this.#blank,
      askedBy,
      () => this.#held.get(id) === draft
    );
    if (browser) {
      this.#held.set(id, draft);
    }
    return draft;
  }

  /** Ask `id` is over: a card still folding away keeps what it shows, and writes none of it. */
  end(id: string): void {
    this.#held.delete(id);
  }
}

/** A question's card's, and a browser ask's own words. */
export const questionDrafts = new AskDrafts(QuestionDraftSchema, () => ({
  answers: {},
  current: 0,
  otherAt: null,
  others: {},
}));

/** A parked pick's: its Other line, and a several-pick card's picks before its Answer. */
export const pickDrafts = new AskDrafts(PickDraftSchema, () => ({
  options: [],
  otherOpen: false,
  own: "",
}));

/** Keeps `draft` while the card that calls this stands; null for an ask with nothing to pick or write. Call while the card initialises. */
export function keepAskDraft(
  draft: () => AskDraft<QuestionDraft> | AskDraft<PickDraft> | null
): void {
  $effect(() => {
    const held = draft();
    return untrack(() => held?.hold());
  });
  $effect(() => {
    const held = draft();
    // Reads every field, so any change to one is written.
    track(held?.keep);
    held?.changed();
  });
}

/** Every draft kept, any tab's; none where the browser refuses the database, which kept none. */
const allKept = (): Promise<AskRecord[]> => kept.all().catch(() => []);

/** What was in a question's card, for the question that took its place, asking `questions`: under the new words where it asks one thing, a pick only while it is still an option, his own words as the answer they were. */
const carriedFields = (
  { answers, others }: QuestionDraft,
  questions: readonly UserQuestion[]
): QuestionDraft => {
  const [only] = questions;
  const byText = new Map(questions.map((one) => [one.question, one]));
  const asked = (text: string): UserQuestion | undefined =>
    byText.get(text) ?? (questions.length === 1 ? only : undefined);
  const said = Object.entries(others).flatMap(([text, words]) => {
    const now = asked(text);
    return now && words.trim() ? [[now.question, words] as const] : [];
  });
  const picked = Object.entries(answers).flatMap(([text, answer]) => {
    const now = asked(text);
    const labels = new Set(now?.options.map((option) => option.label));
    const own = others[text]?.trim();
    const stands = [answer]
      .flat()
      .every((one) => labels.has(one) || one === own);
    return now && stands ? [[now.question, answer] as const] : [];
  });
  const open = questions.findIndex((one) =>
    said.some(([text]) => text === one.question)
  );
  return {
    answers: Object.fromEntries(picked),
    current: Math.max(0, open),
    otherAt: open < 0 ? null : open,
    others: Object.fromEntries(said),
  };
};

/** The asks whose drafts are on their way to the ask that took their place: neither ended nor stale meanwhile. */
const carrying = new Set<string>();

/**
 * Ask `id` came with `input`: what he had picked and typed in the ones it
 * replaced (`replaces`, hub asks.ts) and not sent is in it, in this tab at
 * once and wherever it is kept.
 */
export function carryAskDrafts(
  id: string,
  input: Record<string, unknown>
): void {
  const replaces = z.array(z.string()).safeParse(input.replaces).data ?? [];
  const questions = questionsOf(ASK_USER_QUESTION, input) ?? [];
  if (replaces.length === 0 || questions.length === 0) {
    return;
  }
  for (const was of replaces) {
    const draft = questionDrafts.of(was);
    if (draft.hasContent) {
      questionDrafts.of(id).fill(carriedFields(draft.keep, questions));
    }
    questionDrafts.end(was);
    carrying.add(was);
  }
  if (!keeps) {
    return;
  }
  detach(
    allKept()
      .then(async (records) => {
        const theirs = records.find(
          (one) => replaces.includes(kept.boxOf(one)) && "answers" in one.fields
        );
        if (theirs && "answers" in theirs.fields) {
          const fields = carriedFields(theirs.fields, questions);
          await kept.write([[id, { fields, key: id, updatedAt: Date.now() }]]);
        }
        await Promise.all(replaces.map((was) => kept.end(was)));
      })
      .finally(() => {
        for (const was of replaces) {
          carrying.delete(was);
        }
      }),
    "carry an ask's draft"
  );
}

/** Asks `ids` are over: their drafts go, every tab's. */
export async function endAskDrafts(asks: readonly string[]): Promise<void> {
  const ids = asks.filter((id) => !carrying.has(id));
  for (const id of ids) {
    questionDrafts.end(id);
    pickDrafts.end(id);
  }
  if (!keeps || ids.length === 0) {
    return;
  }
  const boxes = new Set((await allKept()).map((one) => kept.boxOf(one)));
  await Promise.all(
    ids.filter((id) => boxes.has(id)).map((id) => kept.end(id))
  );
}

/** Those of `asker`'s parked picks still waiting on the person, or to be back on their list, by id; null while the hub doesn't say. */
async function parkedNow(asker: string): Promise<Set<string> | null> {
  const read = await hubAsk(
    hub.api.instances({ id: asker }).parked.get({ query: { every: "1" } })
  );
  if (read.ok) {
    return new Set(
      read.value.items.filter((item) => !parkedOver(item)).map(parkedId)
    );
  }
  return read.refused.response.status === 404 ? new Set() : null;
}

/**
 * The drafts of asks that ended with no tab here to hear it, dropped:
 * `waiting` is every ask the hub held as this tab connected, asked for at
 * `askedAt` (ms); a draft written since is of an ask the answer may not know.
 */
export async function endStaleAskDrafts(
  waiting: ReadonlySet<string>,
  askedAt: number
): Promise<void> {
  const records = (await allKept()).filter((one) => one.updatedAt < askedAt);
  const stale = await Promise.all(
    [...Map.groupBy(records, (one) => one.askedBy)].map(
      async ([asker, theirs]) => {
        const now = asker === undefined ? waiting : await parkedNow(asker);
        return now
          ? theirs.map((one) => kept.boxOf(one)).filter((box) => !now.has(box))
          : [];
      }
    )
  );
  await endAskDrafts(stale.flat());
}

/** The drafts of those of `items` that are over for the person, dropped. */
export const endAnsweredPicks = (items: readonly ParkedItem[]): Promise<void> =>
  endAskDrafts(items.filter(parkedOver).map(parkedId));
