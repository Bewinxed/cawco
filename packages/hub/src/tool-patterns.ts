/**
 * The patterns CawCo's tools publish in their schemas, held to RE2's syntax.
 *
 * Antigravity validates the schema of each tool it loads upfront with Go's
 * RE2, which has no lookaround and no backreference, and one it cannot
 * compile fails the whole toolbox: no turn of any Antigravity session on any
 * machine starts ("agent executor error: building toolbox: tool …
 * advertises an invalid parameter schema … invalid or unsupported Perl
 * syntax: `(?!`", agy 1.5.29). Which tools load upfront moves by role and by
 * release, so every tool is held to it.
 */
import { DEFAULT_DELEGATE_TYPES } from "@cawco/core/delegate-types";
import { isRecord } from "@cawco/core/is-record";
import { RE2JS } from "re2js";
import { ASK_DEFINITION } from "./asks";
import { definedTools, toolViewOf, withFeedback } from "./delegation-mcp";

/** Each regex in JSON Schema `schema`, with where it stands: every `pattern`, and each key of a `patternProperties`. */
const patternsIn = (
  schema: unknown,
  at: string
): { at: string; pattern: string }[] => {
  if (Array.isArray(schema)) {
    return schema.flatMap((one, index) => patternsIn(one, `${at}/${index}`));
  }
  if (!isRecord(schema)) {
    return [];
  }
  return Object.entries(schema).flatMap(([key, value]) => {
    const here = `${at}/${key}`;
    if (key === "pattern" && typeof value === "string") {
      return [{ at: here, pattern: value }];
    }
    return [
      ...(key === "patternProperties" && isRecord(value)
        ? Object.keys(value).map((pattern) => ({ at: here, pattern }))
        : []),
      ...patternsIn(value, here),
    ];
  });
};

/** Why RE2 does not compile `pattern`, in its own words; none when it does. */
const refusedByRe2 = (pattern: string): string | undefined => {
  try {
    RE2JS.compile(pattern);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

/** Each pattern in a CawCo tool's schema that RE2 does not compile, as a line: the tool, where it stands, and RE2's words. Empty when every one does; `roles:check` fails otherwise. */
export const patternsOutsideRe2 = (): string[] =>
  [
    ...withFeedback(
      definedTools(toolViewOf(undefined, undefined, DEFAULT_DELEGATE_TYPES)),
      true
    ),
    ASK_DEFINITION.listed(),
  ].flatMap((tool) =>
    patternsIn(tool.inputSchema, "").flatMap(({ at, pattern }) => {
      const why = refusedByRe2(pattern);
      return why ? [`${tool.name} ${at} ${pattern}: ${why}`] : [];
    })
  );
