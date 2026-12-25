/**
 * An MCP server's form (an elicitation) that Codex puts to its client, as
 * the question card every harness's form is asked on (core
 * session-messages.ts `UserQuestion`): one question a field, and the
 * person's answers back as the server's fields take them.
 *
 * A form's schema is an object of flat fields: text, a number, yes or no,
 * one choice or several (modelcontextprotocol.io/specification/2025-11-25/
 * client/elicitation, "Requested Schema"). One that asks for anything else
 * has no card ({@link formOf}).
 */

import { isRecord } from "@cawco/core/is-record";
import type { UserAnswers, UserQuestion } from "@cawco/core/session-messages";
import { codexWords } from "@cawco/core/words/codex";
import { z } from "zod";
import type { JsonValue } from "./codex-protocol/json.gen";

const WORDS = codexWords.form;

/** A choice of a field: what the person reads, and the value the server takes. */
interface Choice {
  readonly label: string;
  readonly value: boolean | string;
}

interface Field {
  readonly choices: readonly Choice[];
  readonly key: string;
  readonly kind: "choice" | "many" | "number" | "text";
  /** What the field is called, as its card's header says it. */
  readonly name: string;
  /** What it takes, for an answer that isn't it. */
  readonly needs: string;
  readonly question: UserQuestion;
}

/** A form as its card asks it, and what its answers are held to. */
export interface CodexForm {
  readonly fields: readonly Field[];
  /** The server's own words. */
  readonly message: string;
  readonly schema: z.ZodType;
  readonly server: string;
}

const Titled = z.object({ const: z.string(), title: z.string() });
const FieldSchema = z.object({
  default: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.string())])
    .nullish(),
  description: z.string().nullish(),
  enum: z.array(z.string()).nullish(),
  enumNames: z.array(z.string()).nullish(),
  items: z
    .object({
      anyOf: z.array(Titled).nullish(),
      enum: z.array(z.string()).nullish(),
    })
    .nullish(),
  format: z.enum(["email", "uri", "date", "date-time"]).nullish(),
  maximum: z.number().nullish(),
  maxItems: z.number().nullish(),
  maxLength: z.number().nullish(),
  minimum: z.number().nullish(),
  minItems: z.number().nullish(),
  minLength: z.number().nullish(),
  oneOf: z.array(Titled).nullish(),
  title: z.string().nullish(),
  type: z.enum(["array", "boolean", "integer", "number", "string"]),
});
type FieldSchema = z.infer<typeof FieldSchema>;
const FormSchema = z.object({
  type: z.literal("object"),
  properties: z.record(z.string(), FieldSchema),
  required: z.array(z.string()).nullish(),
});

const titled = (choices: readonly z.infer<typeof Titled>[]): Choice[] =>
  choices.map((one) => ({ label: one.title, value: one.const }));

/** The choices a field offers; none for one the person writes in. */
const choicesOf = (field: FieldSchema): Choice[] => {
  if (field.type === "boolean") {
    return [
      { label: WORDS.yes, value: true },
      { label: WORDS.no, value: false },
    ];
  }
  const from = field.type === "array" ? field.items : field;
  const named =
    field.type === "array" ? field.items?.anyOf : (field.oneOf ?? undefined);
  return named
    ? titled(named)
    : (from?.enum ?? []).map((value, at) => ({
        label: field.enumNames?.[at] ?? value,
        value,
      }));
};

const kindOf = (
  field: FieldSchema,
  choices: readonly Choice[]
): Field["kind"] => {
  if (field.type === "array") {
    return "many";
  }
  if (choices.length > 0) {
    return "choice";
  }
  return field.type === "string" ? "text" : "number";
};

/** The span `from` to `to`, either of which may be open, in words; none when both are. */
const spanOf = (
  from: number | null | undefined,
  to: number | null | undefined
): string | undefined => {
  if (typeof from === "number" && typeof to === "number") {
    return WORDS.needs.between(from, to);
  }
  if (typeof from === "number") {
    return WORDS.needs.atLeast(from);
  }
  return typeof to === "number" ? WORDS.needs.atMost(to) : undefined;
};

/** What `field` takes, in words. */
const needsOf = (field: FieldSchema, kind: Field["kind"]): string => {
  const { needs } = WORDS;
  switch (kind) {
    case "choice":
      return needs.choice;
    case "many": {
      const span = spanOf(field.minItems, field.maxItems);
      return span ? `${needs.choices}, ${span}` : needs.choices;
    }
    case "number":
      return [
        field.type === "integer" ? needs.wholeNumber : needs.number,
        spanOf(field.minimum, field.maximum),
      ]
        .filter(Boolean)
        .join(" ");
    case "text": {
      const span = spanOf(field.minLength, field.maxLength);
      return [
        field.format ? needs.formats[field.format] : needs.text,
        span && `${span} ${needs.characters}`,
      ]
        .filter(Boolean)
        .join(" ");
    }
    default:
      return kind satisfies never;
  }
};

/** The options its card shows: the field's choices, or the value the server filled in; and, for one it doesn't require, leaving it out, as a card is sent only once every question has an answer. */
const optionsOf = (
  field: FieldSchema,
  choices: readonly Choice[],
  required: boolean
): UserQuestion["options"] => {
  const filled = [field.default ?? []].flat();
  const suggested = (value: unknown) =>
    filled.some((one) => one === value) ? WORDS.suggested : "";
  return [
    ...(choices.length > 0
      ? choices.map(({ label, value }) => ({
          label,
          description: suggested(value),
        }))
      : filled.map((value) => ({
          label: String(value),
          description: WORDS.suggested,
        }))),
    ...(required ? [] : [{ label: WORDS.leaveOut, description: "" }]),
  ];
};

/**
 * `server`'s form as a card asks it, or why it has none: its schema names a
 * field no question stands for.
 */
export const formOf = (
  server: string,
  message: string,
  requested: unknown
): { readonly form: CodexForm } | { readonly unshown: string } => {
  const read = FormSchema.safeParse(requested);
  if (!read.success) {
    return { unshown: WORDS.unread };
  }
  const { properties, required } = read.data;
  let schema: z.ZodType;
  try {
    schema = z.fromJSONSchema(isRecord(requested) ? requested : {});
  } catch {
    return { unshown: WORDS.unread };
  }
  // A card's answers come back by their question's words, so no two say the same.
  const asked = new Set<string>();
  const fields = Object.entries(properties).map(([key, field], at): Field => {
    const choices = choicesOf(field);
    const kind = kindOf(field, choices);
    const name = field.title ?? key;
    const words = field.description ?? name;
    const question = asked.has(words) ? `${words} (${key})` : words;
    asked.add(question);
    return {
      choices,
      key,
      kind,
      name,
      needs: needsOf(field, kind),
      question: {
        ...(at === 0 ? { context: WORDS.asks(server, message) } : {}),
        header: name,
        multiSelect: kind === "many",
        options: optionsOf(field, choices, required?.includes(key) ?? false),
        question,
      },
    };
  });
  return { form: { fields, message, schema, server } };
};

/** What the person answered `field`, as the server takes it; undefined for one left out. A choice written in their own words goes as written, for the server's own rules to judge. */
const taken = (
  { choices, kind }: Field,
  answer: string | string[] | undefined
): JsonValue | undefined => {
  const said = [answer ?? []].flat().filter((one) => one !== WORDS.leaveOut);
  const [first] = said;
  if (first === undefined) {
    return;
  }
  const chosen = (label: string) =>
    choices.find((one) => one.label === label)?.value ?? label;
  switch (kind) {
    case "many":
      return said.map(chosen);
    case "choice":
      return chosen(first);
    case "number": {
      const number = Number(first);
      return first.trim() === "" || Number.isNaN(number) ? first : number;
    }
    case "text":
      return first;
    default:
      return kind satisfies never;
  }
};

/**
 * The person's `answers` to `form` as its server takes them, or the card
 * again, its first question saying which answers don't fit the server's own
 * schema and what each field needs: sent as they are, the server would fail
 * the call.
 */
export const answeredForm = (
  form: CodexForm,
  answers: UserAnswers
):
  | { readonly content: Record<string, JsonValue> }
  | { readonly again: UserQuestion[] } => {
  const content = Object.fromEntries(
    form.fields.flatMap((field): [string, JsonValue][] => {
      const value = taken(field, answers[field.question.question]);
      return value === undefined ? [] : [[field.key, value]];
    })
  );
  const held = form.schema.safeParse(content);
  if (held.success) {
    return { content };
  }
  const at = new Set(held.error.issues.map(({ path }) => path[0]));
  const why = form.fields
    .filter(({ key }) => at.has(key))
    .map(({ name, needs, question }) =>
      WORDS.refused(
        name,
        [answers[question.question] ?? ""].flat().join(", "),
        needs
      )
    );
  return {
    again: form.fields.map(({ question }, nth) =>
      nth === 0
        ? {
            ...question,
            context: [question.context, ...why].join("\n\n"),
          }
        : question
    ),
  };
};
