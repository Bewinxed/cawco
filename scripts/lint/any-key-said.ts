/**
 * A key whose schema takes any value (`z.unknown()`, `z.any()`) says whether
 * it may be missing: `.optional()`, or `.nonoptional()` where the object is
 * refused without it.
 *
 * zod 4 (from 4.4) takes `{ key: undefined }` for `z.object({ key: z.unknown() })`
 * and refuses `{}`, though the reader is handed `unknown` for both. JSON and
 * most senders leave out a key with no value, so a schema written to take
 * anything dropped the whole message: the Decisions tab heard none of its
 * page's, a signed-out Claude Code account read as unanswered, and a
 * credential split across two streamed deltas went out whole. The type can't
 * tell the two apart (both read `unknown`), so the schema says it.
 *
 * Read of each key of an object literal handed to zod's `object`,
 * `looseObject`, `strictObject`, `extend` or `safeExtend`: the key's own
 * chain down to `z.unknown()` or `z.any()`, or a name whose type is one of
 * the two. An object that is `.partial()` at once has every key optional. A
 * record's or an array's values are no keys: no finding.
 *
 * golar.config.ts runs it over the files the switch check reads;
 * scripts/lint/fixtures/any-key.ts holds what it must report and what it
 * must let stand.
 */
import { defineRule } from "golar/unstable";
import {
  isCallExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  type Node,
  type SourceFile,
} from "golar/unstable-tsgo";

const MESSAGE =
  "A key of any value that doesn't say whether it may be missing: zod refuses the whole object without it. Write `.optional()` and read it as unset, or `.nonoptional()` where the object is no use without it.";

/** zod's calls that take an object's keys. */
const TAKES_KEYS = new Set([
  "extend",
  "looseObject",
  "object",
  "safeExtend",
  "strictObject",
]);
/** What a file this rule can report on holds: any other is asked no type (golar.config.ts). */
export const TAKES_AN_OBJECT = new RegExp(
  `\\b(?:${[...TAKES_KEYS].join("|")})\\b`,
  "u"
);
/** What a schema's chain says of a missing key: that it may be, that it may not, or what stands in for it. */
const SAYS = new Set([
  "catch",
  "default",
  "exactOptional",
  "nonoptional",
  "nullish",
  "optional",
  "prefault",
]);
/** The schemas of any value, by their maker and by their type. */
const ANY_MAKERS = new Set(["any", "unknown"]);
const ANY_TYPES = new Set(["ZodAny", "ZodUnknown"]);

/** The name a call is made by (`object` of `z.object(...)`), when it is a method's. */
const methodOf = (node: Node): string | undefined =>
  isCallExpression(node) && isPropertyAccessExpression(node.expression)
    ? node.expression.name.text
    : undefined;

/** Whether `call`'s own result is made partial at once (`z.object({...}).partial()`). */
const madePartial = (call: Node): boolean => {
  const access = call.parent;
  return (
    isPropertyAccessExpression(access) &&
    access.expression === call &&
    access.name.text === "partial" &&
    isCallExpression(access.parent) &&
    access.parent.expression === access &&
    access.parent.arguments.length === 0
  );
};

/** The keys `node` hands zod for an object, when it is a call that does and leaves them as they are. */
const keysOf = (node: Node): readonly Node[] => {
  if (
    !(isCallExpression(node) && TAKES_KEYS.has(methodOf(node) ?? "")) ||
    madePartial(node)
  ) {
    return [];
  }
  const [keys] = node.arguments;
  return keys && isObjectLiteralExpression(keys) ? keys.properties : [];
};

export const anyKeySaid = defineRule({
  name: "house/any-key-said",
  setup(context) {
    const { program } = context;
    const file: SourceFile = context.sourceFile;

    /** Whether a key's schema takes any value and leaves unsaid that it may be missing. */
    const unsaid = (value: Node): boolean => {
      let at = value;
      while (
        isCallExpression(at) &&
        isPropertyAccessExpression(at.expression)
      ) {
        const { expression: receiver, name } = at.expression;
        if (isIdentifier(receiver) && receiver.text === "z") {
          return ANY_MAKERS.has(name.text);
        }
        if (SAYS.has(name.text)) {
          return false;
        }
        at = receiver;
      }
      return (
        isIdentifier(at) &&
        ANY_TYPES.has(program.getTypeAtLocation(at)?.symbol?.name ?? "")
      );
    };

    const visit = (node: Node): void => {
      for (const key of keysOf(node)) {
        const value = isPropertyAssignment(key)
          ? key.initializer
          : isShorthandPropertyAssignment(key) && key.name;
        if (value && unsaid(value)) {
          context.report({
            message: MESSAGE,
            range: { begin: key.getStart(file), end: key.end },
          });
        }
      }
      node.forEachChild(visit);
    };
    file.forEachChild(visit);
  },
});
