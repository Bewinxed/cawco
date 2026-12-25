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
import { type ParkedItem, parkedId, parkedOpen } from "@cawco/core/parked";
import { transcriptWords } from "@cawco/core/words/transcript";
import { quote } from "@cawco/providers/quote";
import { untrack } from "svelte";
import { z } from "zod";
import { IconPen } from "#lib/icons.js";
import { hub } from "#lib/platform/hub.js";
import { hubAsk } from "#lib/platform/hub-read.js";
import {
  readJson,
  store,
  stored,
  storedKeys,
  unstore,
} from "#lib/platform/storage.js";
import { toast } from "#lib/platform/toasts.js";
import { track } from "#lib/platform/track.js";
import { browser } from "$app/env";
import { DraftKeeping } from "./draft-keeping";
import type { DraftStore } from "./draft-store";
import { openOneStore } from "./idb";
import { KeptDrafts, keyFor } from "./kept-drafts";
import { isGone, tab } from "./tabs";

const QuestionDraftSchema = z.object({
  /** The answers picked or written so far, by question. */
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
  /** The question the card shows. */
  current: z.number(),
  /** The question whose Other field stands open; null for none. */
  otherAt: z.number().nullable(),
  /** The person's own words for each question, whether they are its answer now or not. */
  others: z.record(z.string(), z.string()),
});
type QuestionDraft = z.output<typeof QuestionDraftSchema>;

const PickDraftSchema = z.object({
  /** Other's line stands open. */
  otherOpen: z.boolean(),
  /** What is written on Other's line. */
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
/** What earlier pages left on its way is stored ({@link takeLeft}). */
let taken: Promise<void> = Promise.resolve();

/** Keeps every ask's draft from now on; returns the stop. */
export function startAskDrafts(): () => void {
  keeps = true;
  taken = takeLeft().catch(() => undefined);
  return () => {
    keeps = false;
  };
}

/** The first words of a draft: his own, else what he picked. */
const firstWords = ({ fields }: AskRecord): string =>
  ("answers" in fields
    ? [...Object.values(fields.others), ...Object.values(fields.answers).flat()]
    : [fields.own]
  ).find((words) => words.trim() !== "") ?? "";

const kept = new KeptDrafts<AskRecord>({
  open: () => {
    opening ??= openOneStore("cawco-asks", STORE, "key");
    return opening;
  },
  store: STORE,
  read: (raw) => RecordSchema.safeParse(raw).data,
  keyOf: ({ key }) => key,
  under: (key, record) => ({ ...record, key }),
  dropped: (record) => {
    toast.info(transcriptWords.draftDropped(`"${quote(firstWords(record))}"`), {
      icon: IconPen,
    });
  },
});

/**
 * Before each record's key: the record as this browser was last asked to
 * store it, until it has. A write asked for as the page goes is dropped
 * where the one before it is still landing (WebKit: 2 of 20 reloads right
 * after a key), and this storage is written at once.
 */
const LEFT = "cawco-ask-left:";

/** `record` written as this tab's in `box`, and known until it is stored. */
async function keep(box: string, record: AskRecord): Promise<void> {
  const left = LEFT + record.key;
  const said = JSON.stringify(record);
  store("local", left, said);
  await kept.write([[box, record]]);
  if (stored("local", left) === said) {
    unstore("local", left);
  }
}

/** This tab's record in `box` is on its way no more. */
const letGo = (box: string): void =>
  unstore("local", LEFT + keyFor(box, tab()));

/** What pages that went left on its way, this tab's before a reload or a gone tab's, stored now. */
async function takeLeft(): Promise<void> {
  const left = storedKeys("local")
    .filter((key) => key.startsWith(LEFT))
    .flatMap((key) => readJson(key, RecordSchema.nullable(), null) ?? []);
  const theirs = await Promise.all(
    left.map(async (one) =>
      one.tab === undefined || one.tab === tab() || (await isGone(one.tab))
        ? [one]
        : []
    )
  );
  const records = theirs.flat();
  if (records.length > 0) {
    await kept.putBack(records);
    for (const { key } of records) {
      unstore("local", LEFT + key);
    }
  }
}

/** One ask's draft in this tab, the same for every card that draws the ask. */
class AskDraft<F extends QuestionDraft | PickDraft> {
  /** What is picked and typed; changed in place. */
  value = $state() as F;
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
      giveBack: (box) => {
        letGo(box);
        return kept.giveBack(box);
      },
      open: async (box, wanted) => {
        await taken;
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
        if (JSON.stringify(fields) === this.#blank) {
          letGo(box);
          return kept.write([[box, null]]);
        }
        return keep(box, {
          askedBy,
          box,
          fields,
          key: keyFor(box, tab()),
          tab: tab(),
          updatedAt: Date.now(),
        });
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

/** A parked pick's: its Other line, never the pick itself, which its artifact keeps as it is made. */
export const pickDrafts = new AskDrafts(PickDraftSchema, () => ({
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
const allKept = (): Promise<AskRecord[]> =>
  taken.then(() => kept.all()).catch(() => []);

/** Asks `ids` are over: their drafts go, every tab's. */
export async function endAskDrafts(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    questionDrafts.end(id);
    pickDrafts.end(id);
  }
  if (!keeps || ids.length === 0) {
    return;
  }
  for (const id of ids) {
    letGo(id);
  }
  const boxes = new Set((await allKept()).map((one) => kept.boxOf(one)));
  await Promise.all(
    ids.filter((id) => boxes.has(id)).map((id) => kept.end(id))
  );
}

/** Those of `asker`'s parked picks still waiting on the person, by id; null while the hub doesn't say. */
async function parkedNow(asker: string): Promise<Set<string> | null> {
  const read = await hubAsk(
    hub.api.instances({ id: asker }).parked.get({ query: { every: "1" } })
  );
  if (read.ok) {
    return new Set(read.value.items.filter(parkedOpen).map(parkedId));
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

/** The drafts of those of `items` that no longer wait on the person, dropped. */
export const endAnsweredPicks = (items: readonly ParkedItem[]): Promise<void> =>
  endAskDrafts(items.filter((item) => !parkedOpen(item)).map(parkedId));
