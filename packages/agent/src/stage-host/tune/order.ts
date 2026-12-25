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
 */

import type { TuneOrderAsk, TuneTurned } from "@cawco/core/stage-tune";
import { baseOf, utilityName } from "@cawco/core/tailwind-class";
import type { CssParse } from "./css-source";
import { utilitiesOf } from "./setter/utility";
import { longhandsOf } from "./shorthand";
import {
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

/** Whether two classes set a longhand in common that the later of them wins: neither's alone important. */
const contend = (a: readonly Written[], b: readonly Written[]): boolean =>
  a.some((one) =>
    b.some(
      (other) =>
        BANG.test(one.value) === BANG.test(other.value) &&
        longhandsOf(one.property).some((longhand) =>
          longhandsOf(other.property).includes(longhand)
        )
    )
  );

/** Class `mine` of a utility the keep moves and class `other`, beside it on an element, where the later of the two changes; null where it doesn't, or they set nothing in common. */
function turnedBy(
  mine: string,
  other: string,
  { after, before, twin }: Orders
): TuneTurned | null {
  const own = [
    ...(writtenBy(before, mine) ?? []),
    ...(writtenBy(after, twin(mine)) ?? []),
  ];
  if (other === mine || !contend(own, writtenBy(before, other) ?? [])) {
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
  return lists.map((list) => {
    for (const mine of list.filter(moves)) {
      for (const other of list) {
        const turned = turnedBy(mine, other, orders);
        if (turned) {
          return turned;
        }
      }
    }
    return null;
  });
}
