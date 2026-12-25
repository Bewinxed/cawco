/**
 * A form an MCP server or a plugin puts to its client (an elicitation), as
 * the question card every harness's form is asked on (core
 * session-messages.ts `UserQuestion`): one question a field, and the
 * person's answers back as the server's fields take them. An answer that
 * fits its field is sent; one that doesn't is asked for again, saying what
 * the field needs ({@link answeredForm}).
 *
 * Codex hands over the server's own schema, an object of flat fields: text,
 * a number, yes or no, one choice or several (modelcontextprotocol.io/
 * specification/2025-11-25/client/elicitation, "Requested Schema"). One that
 * asks for anything else has no card ({@link formOf}). OpenCode hands over
 * fields of its own, which are the same kinds ({@link askedForm}).
 */

import { isRecord } from "@cawco/core/is-record";
import type { UserAnswers, UserQuestion } from "@cawco/core/session-messages";
import { formWords as WORDS } from "@cawco/core/words/form";
import { z } from "zod";
import type { JsonValue } from "./codex-protocol/json.gen";

/** Between an ask's id and what tells its next asking from it: a form whose answers didn't fit is asked again under an id of its own, as the hub keeps an answered ask by its id. */
const AGAIN = "-again-";

/** The id a form asked under `id` is asked again under. */
export const askedAgainAs = (id: string): string =>
  `${id.split(AGAIN)[0]}${AGAIN}${crypto.randomUUID()}`;

/** The id the form asked under `id` goes by at the hub, whose open asks are `held`: the one it was last asked again under, if it was. */
export const heldAs = (
  id: string,
  held: readonly string[] | undefined
): string => held?.findLast((one) => one.startsWith(`${id}${AGAIN}`)) ?? id;

/** A choice of a field: what the person reads, and the value the server takes. */
interface Choice {
  readonly description?: string | null | undefined;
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
  /** Whether it must be answered, where it is asked at all ({@link Field.when}). */
  readonly required: boolean;
  /** What the other fields must say for this one to count; its answer goes nowhere otherwise. */
  readonly when: readonly Condition[];
}

/** That field `key` says `value`, or (`neq`) that it doesn't. */
interface Condition {
  readonly key: string;
  readonly op: "eq" | "neq";
  readonly value: boolean | number | string;
}

/** A form as its card asks it, and what its answers are held to. */
export interface AskedForm {
  readonly fields: readonly Field[];
  readonly schema: z.ZodType;
}

const Titled = z.object({
  const: z.string(),
  description: z.string().nullish(),
  title: z.string(),
});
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
export type FieldSchema = z.infer<typeof FieldSchema>;
const FormSchema = z.object({
  type: z.literal("object"),
  properties: z.record(z.string(), FieldSchema),
  required: z.array(z.string()).nullish(),
});

const titled = (choices: readonly z.infer<typeof Titled>[]): Choice[] =>
  choices.map((one) => ({
    description: one.description,
    label: one.title,
    value: one.const,
  }));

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
      ? choices.map(({ description, label, value }) => ({
          label,
          description: [suggested(value), description]
            .filter(Boolean)
            .join(". "),
        }))
      : filled.map((value) => ({
          label: String(value),
          description: WORDS.suggested,
        }))),
    ...(required ? [] : [{ label: WORDS.leaveOut, description: "" }]),
  ];
};

/** A field as {@link askedForm} takes it: its schema, and whether and when it must be answered. */
export interface FormField {
  readonly key: string;
  readonly required: boolean;
  readonly schema: FieldSchema;
  readonly when?: readonly Condition[] | undefined;
}

/** `fields` as a card asks them, their answers held to `schema`; `context` is said over the first. */
export const askedForm = (
  fields: readonly FormField[],
  schema: z.ZodType,
  context?: string
): AskedForm => {
  // A card's answers come back by their question's words, so no two say the same.
  const asked = new Set<string>();
  return {
    schema,
    fields: fields.map(({ key, required, schema: field, when }, at): Field => {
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
          ...(at === 0 && context ? { context } : {}),
          header: name,
          multiSelect: kind === "many",
          options: optionsOf(field, choices, required && !when?.length),
          question,
        },
        required,
        when: when ?? [],
      };
    }),
  };
};

/**
 * `server`'s form as a card asks it, or why it has none: its schema names a
 * field no question stands for.
 */
export const formOf = (
  server: string,
  message: string,
  requested: unknown
): { readonly form: AskedForm } | { readonly unshown: string } => {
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
  return {
    form: askedForm(
      Object.entries(properties).map(([key, field]) => ({
        key,
        required: required?.includes(key) ?? false,
        schema: field,
      })),
      schema,
      WORDS.asks(server, message)
    ),
  };
};

/** What the person answered `field`, as the server takes it; undefined for one left out. A choice written in their own words goes as written, for the server's own rules to judge. */
const taken = (
  { choices, kind }: Pick<Field, "choices" | "kind">,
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
  form: AskedForm,
  answers: UserAnswers
):
  | { readonly content: Record<string, JsonValue> }
  | { readonly again: UserQuestion[] } => {
  const said = new Map(
    form.fields.map(({ key, ...field }) => [
      key,
      taken(field, answers[field.question.question]),
    ])
  );
  // One whose condition the other answers don't meet is no part of the form.
  const counted = form.fields.filter(({ when }) =>
    when.every(
      ({ key, op, value }) => (said.get(key) === value) === (op === "eq")
    )
  );
  const content = Object.fromEntries(
    counted.flatMap(({ key }): [string, JsonValue][] => {
      const value = said.get(key);
      return value === undefined ? [] : [[key, value]];
    })
  );
  const held = form.schema.safeParse(content);
  const at = new Set<PropertyKey | undefined>([
    ...(held.error?.issues.map(({ path }) => path[0]) ?? []),
    ...counted
      .filter(({ key, required }) => required && said.get(key) === undefined)
      .map(({ key }) => key),
  ]);
  if (at.size === 0) {
    return { content };
  }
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
            context: [question.context, ...why].filter(Boolean).join("\n\n"),
          }
        : question
    ),
  };
};
