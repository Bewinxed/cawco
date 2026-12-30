/**
 * Where a project's utility stands among Tailwind's classes once a write in
 * its body is made. Tailwind sorts its utilities by what each declares (the
 * properties, then how many, then the name), so a class added to an
 * `@utility`'s `@apply` moves the utility itself: `w-plain` of
 * `@apply px-2` prints after `px-6` and wins over it, and of
 * `@apply px-2 xl:px-4` before it, and loses. The drawing holds every
 * element at the utility's own value; one whose class list has a class it
 * changes places with takes that class's instead.
 *
 * Tailwind is asked, never its order worked out here: the project's own
 * design system loaded once more with a twin of the utility as the keep
 * leaves it, and of every utility that applies it, each named so it sorts
 * by its name as the first does.
 *
 * And where a class a write adds stands to each class its elements carry
 * ({@link placesOf}), which decides between two that nothing else tells
 * apart: one in a class list that joins wins only where it is printed later.
 */

import type { Flow } from "@cawco/core/flow";
import {
  manualStep,
  planKeyOf,
  planOf,
  type TuneClassPlace,
  type TuneMerged,
  type TuneMergedAsk,
  type TuneOrderAsk,
  type TunePlacedAsk,
  type TunePlan,
  type TuneTurned,
} from "@cawco/core/stage-tune";
import { baseOf, utilityName } from "@cawco/core/tailwind-class";
import type { CssParse } from "./css-source";
import { droppedFor } from "./setter/merged";
import { mergeNamed } from "./setter/merger";
import { utilitiesOf } from "./setter/utility";
import { longhandsOf } from "./shorthand";
import {
  sampleOf,
  type Tailwind,
  tailwindOf,
  type Written,
  writtenAfter,
  writtenBy,
} from "./tailwind";
import { sourceText } from "./text";
import { textsAfter } from "./write";

/** What a twin's name ends in: past the end of its utility's own, so it sorts where that does against any other name. */
const TWIN = "-cawco";
const APPLY = /(@apply\s+)([^;{}]+)/gu;
const WORDS = /\S+/gu;
const BANG = /!important\s*$/iu;

type CssNode = ReturnType<CssParse>;

/** Class `name`, its utility's name its twin's, under the variants and importance it has. */
function twinOf(name: string): string {
  const { base, variants } = baseOf(name);
  const own = utilityName(name);
  return `${variants}${base.replace(own, () => `${own}${TWIN}`)}`;
}

/** What an `@utility`'s block holds, as text: `node` of `text`'s stylesheet. */
const bodyOf = (node: CssNode, text: string): string => {
  const { end, start } = node.source ?? {};
  const block = text.slice(start?.offset ?? 0, (end?.offset ?? 0) + 1);
  return block.slice(block.indexOf("{") + 1, block.lastIndexOf("}"));
};

/** Every `@utility` of a stylesheet's text by its name, its body. */
function bodiesIn(
  parse: CssParse,
  file: string,
  text: string
): Map<string, string> {
  return new Map(
    (parse(text, { from: file }).nodes ?? []).flatMap((node) =>
      node.type === "atrule" && node.name === "utility"
        ? [[(node.params ?? "").trim(), bodyOf(node, text)] as const]
        : []
    )
  );
}

/** A body with each class its `@apply`s list of a utility in `twins` its twin's. */
const twinned = (body: string, twins: ReadonlySet<string>): string =>
  body.replace(
    APPLY,
    (_, apply: string, list: string) =>
      `${apply}${list.replace(WORDS, (one) => (twins.has(utilityName(one)) ? twinOf(one) : one))}`
  );

/** The utilities a keep of `changes` leaves another body of, and every one that applies one of them, however deep, each with its body as the keep leaves it. */
async function bodiesAfter(
  root: string,
  tw: Tailwind,
  parse: CssParse,
  changes: TuneOrderAsk["changes"]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [file, { now, was }] of await textsAfter(root, changes)) {
    const before = bodiesIn(parse, file, was);
    for (const [name, body] of bodiesIn(parse, file, now)) {
      // One left with nothing in it builds no more: said of the Removes themselves (core `emptiedUtilities`).
      if (body.trim() && before.has(name) && before.get(name) !== body) {
        out.set(name, body);
      }
    }
  }
  const { exact } = utilitiesOf(parse, tw.entry);
  // A map's walk reaches what is added on the way.
  for (const [name] of out) {
    for (const [other, { node, text }] of exact) {
      const body = bodyOf(node, text);
      const applying = [...body.matchAll(APPLY)].some(([, , list]) =>
        (list ?? "").match(WORDS)?.some((one) => utilityName(one) === name)
      );
      if (applying && !out.has(other)) {
        out.set(other, body);
      }
    }
  }
  return out;
}

/** Whether two classes set a longhand in common on an element of `flow` that the later of them wins: neither's alone important. */
const contend = (
  a: readonly Written[],
  b: readonly Written[],
  flow: Flow
): boolean =>
  a.some((one) =>
    b.some(
      (other) =>
        BANG.test(one.value) === BANG.test(other.value) &&
        longhandsOf(one.property, flow).some((longhand) =>
          longhandsOf(other.property, flow).includes(longhand)
        )
    )
  );

/** Class `mine` of a utility the keep moves and class `other`, beside it on an element, where the later of the two changes; null where it doesn't, or they set nothing in common. */
function turnedBy(
  mine: string,
  other: string,
  { after, before, twin }: Orders,
  flow: Flow
): TuneTurned | null {
  const own = [
    ...(writtenBy(before, mine) ?? []),
    ...(writtenBy(after, twin(mine)) ?? []),
  ];
  if (other === mine || !contend(own, writtenBy(before, other) ?? [], flow)) {
    return null;
  }
  const wins = writtenAfter(after, twin(other), twin(mine));
  if (wins === writtenAfter(before, other, mine)) {
    return null;
  }
  return wins ? { by: other, over: mine } : { by: mine, over: other };
}

/** The project's Tailwind before a keep and after, and a class as the second names it. */
interface Orders {
  after: Tailwind;
  before: Tailwind;
  twin: (name: string) => string;
}

/**
 * For each class list asked of, the first two of its classes that change
 * places once `changes` are kept, and set something in common, so the
 * element shows the other's: null where none do.
 */
export async function ordersTurned(
  root: string,
  before: Tailwind,
  parse: CssParse,
  { changes, lists }: TuneOrderAsk
): Promise<(TuneTurned | null)[]> {
  const bodies = await bodiesAfter(root, before, parse, changes);
  const twins = new Set(bodies.keys());
  const text = [...bodies].map(
    ([name, body]) => `@utility ${name}${TWIN} {${twinned(body, twins)}}`
  );
  const after =
    twins.size === 0
      ? null
      : await tailwindOf(
          root,
          before.entry,
          `${sourceText(before.entry)}\n${text.join("\n")}\n`
        );
  if (!after) {
    return lists.map(() => null);
  }
  const moves = (name: string): boolean => twins.has(utilityName(name));
  const orders: Orders = {
    after,
    before,
    twin: (name) => (moves(name) ? twinOf(name) : name),
  };
  return lists.map(({ classes, flow }) => {
    for (const mine of classes.filter(moves)) {
      for (const other of classes) {
        const turned = turnedBy(mine, other, orders, flow);
        if (turned) {
          return turned;
        }
      }
    }
    return null;
  });
}

/** The class lists a write adds, one for each of its steps and for a value typed by hand; of its one step for a Remove's. */
function listsAdded({ plan, step }: TunePlacedAsk): string[][] {
  const change = planOf(plan);
  if (!change) {
    return [];
  }
  const typed = planKeyOf(change, manualStep(sampleOf(change.property)));
  const keys =
    step === undefined
      ? [...Object.values(change.keys), ...(typed === null ? [] : [typed])]
      : [change.keys[step] ?? ""];
  return keys
    .map((key) => key.match(WORDS) ?? [])
    .filter((list) => list.length > 0);
}

/**
 * How the class a write adds stands to each of `classes`: printed after it,
 * or before, by one ask of Tailwind's own order (`getClassOrder` numbers a
 * list against itself). A merge that drops a class for the added one leaves
 * that one alone on the element, wherever it is printed.
 */
export function placesOf(
  tw: Tailwind,
  asked: TunePlacedAsk,
  flow: Flow
): TuneClassPlace[] {
  const { classes, plan } = asked;
  const { mergers = [], merges = null } = planOf(plan) ?? {};
  const through = mergers.length > 0 ? mergers.map(mergeNamed) : [null];
  const lists = listsAdded(asked);
  const ranks = new Map(
    tw.system.getClassOrder([...new Set([...classes, ...lists.flat()])])
  );
  const standsTo = (added: string, other: string): boolean | null => {
    const [mine, theirs] = [ranks.get(added), ranks.get(other)];
    if (typeof mine !== "bigint" || typeof theirs !== "bigint") {
      return null;
    }
    const after = added === other || mine > theirs;
    if (merges === false || !droppedFor(through, tw, other, new Set([added]))) {
      return after;
    }
    return merges || after ? true : null;
  };
  /** The class of one step that sets something `other` does; the first where none is told to. */
  const against = (list: readonly string[], other: string): string =>
    list.find((one) =>
      contend(writtenBy(tw, one) ?? [], writtenBy(tw, other) ?? [], flow)
    ) ??
    list[0] ??
    "";
  return classes.map((other) => {
    const told = new Set(
      lists.map((list) => standsTo(against(list, other), other))
    );
    const [first = null] = told;
    if (told.size <= 1) {
      return first;
    }
    return told.has(null) ? null : "steps";
  });
}

/** A class list as a write leaves it before its merge: its class in the place of the one it replaces, right after the one it goes in beside, else last. */
function listWith(
  { from, scope, text }: TunePlan,
  list: readonly string[],
  added: readonly string[]
): string[] {
  const old: readonly string[] = text.match(WORDS) ?? [];
  const at = list.findIndex((one) => old.includes(one));
  if (at !== -1) {
    return [
      ...list.slice(0, at),
      ...added,
      ...list.slice(at).filter((one) => !old.includes(one)),
    ];
  }
  const beside = scope === "every" ? list.indexOf(from) : -1;
  const end = beside === -1 ? list.length : beside + 1;
  return [...list.slice(0, end), ...added, ...list.slice(end)];
}

/** What each list of `asked` loses to the project's own mergers once its write stands in it (core `TuneMergedAsk`): the merge of the list as it is, less the merge of it written. */
export function listsMerged(
  tw: Tailwind,
  { lists, plan: text }: TuneMergedAsk
): TuneMerged {
  const plan = planOf(text);
  const through = (plan?.mergers ?? []).flatMap((key) => mergeNamed(key) ?? []);
  if (!plan || through.length === 0) {
    return {
      lost: lists.map(() => ({})),
      over: lists.map(() => ({})),
      sets: {},
    };
  }
  const typed = planKeyOf(plan, manualStep(sampleOf(plan.property)));
  const steps = Object.entries({
    ...plan.keys,
    ...(typed === null ? {} : { "": typed }),
  }).map(([token, key]) => [token, key.match(WORDS) ?? []] as const);
  const keeps = (list: readonly string[]): readonly string[] =>
    through.reduce<readonly string[]>(
      (kept, { of }) => of(kept.join(" "))?.match(WORDS) ?? kept,
      list
    );
  const gone = new Set<string>(plan.text.match(WORDS));
  const over: Record<string, string>[] = [];
  const lost = lists.map((list) => {
    const before = keeps(list).filter((one) => !gone.has(one));
    const inPlace: Record<string, string> = {};
    over.push(inPlace);
    return Object.fromEntries(
      steps.flatMap(([token, added]) => {
        const written = listWith(plan, list, added);
        const after = new Set(keeps(written));
        const own = added.find((one) => !after.has(one));
        // The one that has it dropped: a later class of the list the merge doesn't keep it beside.
        const by =
          own &&
          written
            .slice(written.indexOf(own) + 1)
            .find((one) => after.has(one) && !keeps([own, one]).includes(own));
        if (by) {
          inPlace[token] = by;
        }
        const loses = before.filter((one) => !after.has(one));
        return loses.length > 0 ? [[token, loses]] : [];
      })
    );
  });
  const names = new Set(lost.flatMap((each) => Object.values(each).flat()));
  return {
    lost,
    over,
    sets: Object.fromEntries(
      [...names].map((name) => [
        name,
        [...new Set((writtenBy(tw, name) ?? []).map((one) => one.property))],
      ])
    ),
  };
}
