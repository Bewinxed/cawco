/**
 * One CawCo tool, as every harness's model reads it: the one door between
 * a tool's domain answer and the words an agent decides on.
 *
 * A tool's `run` answers its domain value once, typed, the same whoever
 * asks: the shape the hub's HTTP routes answer programs, the dashboard and
 * the app. Its presenter renders that value as the agent reads it (names,
 * titles, states, times in plain words, the short handle a later call takes).
 * `response_format: "detailed"` answers the value itself, as JSON.
 *
 * The answer is `content` only. Claude Code 2.1.302 and OpenCode 2.0.29
 * hand the model a result's `structuredContent` in place of its `content`
 * whenever it carries one, with or without an `outputSchema` (measured
 * 2026-10-22: a stub tool's `content` never reached either model), so a
 * result carries none: what the model reads is this text. pi reads
 * `content` (agent delegation.ts). Beside it a tool that ends the turn
 * carries one `_meta` mark ({@link ToolOptions.endsTurn}).
 */

import { END_TURN_META } from "@cawco/core/no-reply";
import type {
  CallToolResult,
  ToolAnnotations,
} from "@modelcontextprotocol/sdk/types.js";
import { ElysiaStatus } from "elysia";
import { z } from "zod";
import type { AnyProblem } from "./refusal";

/** A picture beside the words: a canvas's latest, as `artifact_read` answers it, or a project folder's, as `folder_read` does. */
export interface Picture {
  data: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
}

/**
 * A run's answer without its problems (Elysia's `problem()`), by Elysia's own mark on
 * its status: what a presenter reads. A refusal is the call's error.
 */
export type Answered<R> = Exclude<R, { readonly "~status": true }>;

/** Whether a run's answer is one, not a refusal. */
export const answered = <R>(answer: R): answer is Answered<R> =>
  !(answer instanceof ElysiaStatus);

/** A refusal's sentence: its problem's `detail`. */
const refusalWords = (refused: unknown): string =>
  refused instanceof ElysiaStatus ? refused.response.detail : String(refused);

/**
 * The `_meta` key a refusal's result carries its problem's `code` under:
 * which refusal it is, for usability feedback to group reports of it by
 * (usability-feedback.ts). The tool door takes it off before the result
 * leaves the hub (delegation-mcp.ts `answer`).
 */
const REFUSAL_CODE_META = "cawco/refusalCode";

/** A refusal's `_meta`: its problem's code, when it has one. */
const refusalMeta = (refused: unknown): Pick<CallToolResult, "_meta"> =>
  refused instanceof ElysiaStatus && typeof refused.response.code === "string"
    ? { _meta: { [REFUSAL_CODE_META]: refused.response.code } }
    : {};

/** The code a refusal's result carries ({@link REFUSAL_CODE_META}), when it carries one. */
export const refusalCode = (result: CallToolResult): string | undefined => {
  const code = result._meta?.[REFUSAL_CODE_META];
  return typeof code === "string" ? code : undefined;
};

/** `result` without the refusal's code ({@link REFUSAL_CODE_META}), as a harness reads it. */
export const withoutRefusalCode = (result: CallToolResult): CallToolResult => {
  if (!(result._meta && REFUSAL_CODE_META in result._meta)) {
    return result;
  }
  const { [REFUSAL_CODE_META]: _code, ...meta } = result._meta;
  const { _meta: _all, ...rest } = result;
  return Object.keys(meta).length > 0 ? { ...rest, _meta: meta } : rest;
};

/** What a presenter gives: words, or words with pictures. */
export type Presented = string | { pictures: Picture[]; text: string };

/** How an agent reads a tool's answer, knowing what the call asked. */
export type Presenter<R, A = never> = (answer: R, asked: A) => Presented;

/**
 * A tool whose answer is a sentence already: there is nothing more to give,
 * so it takes no `response_format`.
 */
export const sentence: Presenter<string, unknown> = (text) => text;

/** The answer whole, as the hub keeps it. */
const asJson = (answer: unknown): Presented => JSON.stringify(answer);

const RESPONSE_FORMATS = ["concise", "detailed"] as const;
export type ResponseFormat = (typeof RESPONSE_FORMATS)[number];

/**
 * `response_format`, the same on every tool that has a whole record to give,
 * its meaning said on the parameter itself, where a harness shows it.
 */
const responseFormat = () =>
  z
    .enum(RESPONSE_FORMATS)
    .optional()
    .describe(
      "concise (default): the answer in words. detailed: the hub's whole record as JSON, for when the words leave out what you need."
    );

/**
 * The one key CawCo adds to a call's arguments that no tool takes: the
 * session credential and call id CawCo's OpenCode plugin stamps into each
 * `cawco_*` call (agent opencode-plugin.ts `admit`), which the hub reads and
 * takes off before a tool runs (delegation-mcp.ts `answer`). Claude Code
 * sends its tool_use id in `_meta` and pi its call id beside the arguments
 * (agent delegation.ts `callDelegationTool`), so neither adds a key.
 *
 * What a harness is shown never says `additionalProperties: false`: OpenCode's
 * own `opencode.tool.input.repair` hook deletes every key such a schema does
 * not name (anomalyco/opencode/packages/core/src/plugin/tool-input-repair.ts:
 * `if (!declared && schema.additionalProperties === false && !patterned &&
 * !composed)`), and the refusal is said at the call, by the hub, either way.
 */
const STAMPED_KEY = "__cawco";

/** No value: names the type of a tool's arguments on its definition, for tool-args.ts to read. */
declare const argsTaken: unique symbol;

/** What a tool takes, as a caller writes it: read off the definition's zod input. */
export interface Takes<A> {
  readonly [argsTaken]?: A;
}

export interface McpTool {
  annotations?: ToolAnnotations;
  /** The call: arguments parsed, the domain answer run and presented. */
  call: (args: unknown) => Promise<CallToolResult>;
  description: string;
  inputSchema: Record<string, unknown>;
  name: string;
  /** Why `args` is not a call of this tool, in the words its call throws; undefined when it parses. */
  refusal: (args: unknown) => string | undefined;
}

/** A tool as a listing reads it: its name, words and schema, which need no call. */
export type ToolDefinition = Omit<McpTool, "call" | "refusal">;

/**
 * A tool's definition, whose call is handed what it acts through (`on`) as
 * it is called: its name, words and schema need nothing of it, so listing
 * it builds no session's actions ({@link toolOn}, {@link bindTool}).
 */
export interface McpToolOn<C> extends Omit<McpTool, "call"> {
  call: (args: unknown, on: C) => Promise<CallToolResult>;
}

export interface ToolOptions<R, A> {
  annotations?: ToolAnnotations;
  /** The detailed form, when it is more than the answer as JSON (a picture beside it). */
  detailed?: Presenter<R, A>;
  /**
   * Its result ends the turn at the call: no model step follows, so nothing
   * is written after it (core no-reply.ts {@link END_TURN_META}).
   */
  endsTurn?: true;
  /** The whole answer to a call that does not parse, in place of zod's words and {@link inputHelp}. */
  inputError?: string;
  /** One sentence on the input's shape, after what a malformed call got wrong. */
  inputHelp?: string;
}

const resultOf = (presented: Presented): CallToolResult =>
  typeof presented === "string"
    ? { content: [{ type: "text", text: presented }] }
    : {
        content: [
          { type: "text", text: presented.text },
          ...presented.pictures.map((picture) => ({
            type: "image" as const,
            data: picture.data,
            mimeType: picture.mimeType,
          })),
        ],
      };

/**
 * One tool: its zod input as JSON Schema (with `response_format` when its
 * answer is more than a sentence), and its call, which parses the input,
 * runs it, and presents the answer.
 */
export function tool<T extends z.ZodRawShape, R, N extends string = string>(
  name: N,
  description: string,
  input: T,
  /** The domain answer; `format`, for a tool whose detailed form reads more (find's neighbouring turns). */
  run: (args: z.infer<z.ZodObject<T>>, format: ResponseFormat) => Promise<R>,
  present: Presenter<Answered<R>, z.infer<z.ZodObject<T>>>,
  options: ToolOptions<Answered<R>, z.infer<z.ZodObject<T>>> = {}
): McpTool & { name: N } & Takes<z.input<z.ZodObject<T>>> {
  const defined = toolOn<undefined>()(
    name,
    description,
    input,
    (args, format) => run(args, format),
    present,
    options
  );
  return { ...defined, call: (args) => defined.call(args, undefined) };
}

/**
 * A tool's definition apart from its handler: its name, words, input and
 * presenter, which a listing reads and which need nothing the handler acts
 * through. `run` makes the tool of a handler bound to what it closes over;
 * `listed` is the definition alone, a call of which refuses. The answer's
 * type is the presenter's: a handler answers it, or a problem.
 */
export function defineTool<
  T extends z.ZodRawShape,
  P,
  N extends string = string,
>(
  name: N,
  description: string,
  input: T,
  present: Presenter<P, z.infer<z.ZodObject<T>>>,
  options: ToolOptions<P, z.infer<z.ZodObject<T>>> = {}
) {
  return {
    run: (
      run: (
        args: z.infer<z.ZodObject<T>>,
        format: ResponseFormat
      ) => Promise<P | AnyProblem>
    ) => tool(name, description, input, run, present, options),
    listed: () =>
      tool(
        name,
        description,
        input,
        (): Promise<P | AnyProblem> =>
          Promise.reject(new Error(`${name} is listed here, not called`)),
        present,
        options
      ),
  };
}

/** A tool definition bound to what it acts through: a tool whose call takes its arguments alone. */
export const bindTool = <C, N extends string>(
  defined: McpToolOn<C> & { name: N },
  on: C
): McpTool & { name: N } => ({
  ...defined,
  call: (args) => defined.call(args, on),
});

/**
 * {@link tool}, its run handed what it acts through (`on`) at call time
 * ({@link McpToolOn}): `toolOn<C>()(name, words, input, (args, format, on) => …)`.
 */
export const toolOn =
  <C>() =>
  <T extends z.ZodRawShape, R, N extends string = string>(
    name: N,
    description: string,
    input: T,
    run: (
      args: z.infer<z.ZodObject<T>>,
      format: ResponseFormat,
      on: C
    ) => Promise<R>,
    present: Presenter<Answered<R>, z.infer<z.ZodObject<T>>>,
    options: ToolOptions<Answered<R>, z.infer<z.ZodObject<T>>> = {}
  ): McpToolOn<C> & { name: N } & Takes<z.input<z.ZodObject<T>>> => {
    const formats = present !== sentence;
    const shape = formats
      ? { ...input, response_format: responseFormat() }
      : input;
    // Every tool refuses a key it does not take: a misspelt setting is said,
    // never dropped. The stamped key alone is admitted, and taken off here.
    const schema = z.strictObject(
      { ...shape, [STAMPED_KEY]: z.unknown().optional() },
      options.inputError ? { error: options.inputError } : undefined
    );
    const inputSchema = z.toJSONSchema(z.object(shape), {
      target: "draft-07",
      io: "input",
    });
    const takes =
      Object.keys(shape).length > 0
        ? `${name} takes, as a JSON Schema: ${JSON.stringify(inputSchema)}`
        : `${name} takes no arguments.`;
    // A tool's own input error is its whole answer; any other, what was
    // wrong, what it takes when a key was not one or a value is missing or of
    // another type, then the shape. What it takes is said whole: a session
    // that runs across an update may still hold the fields of the build
    // before, and calls right the second time from this answer alone.
    const refusalOf = (error: z.ZodError): string => {
      const unknown = error.issues.some(
        ({ code }) => code === "unrecognized_keys" || code === "invalid_type"
      );
      return (
        options.inputError ??
        [
          z.prettifyError(error),
          ...(unknown ? [takes] : []),
          ...(options.inputHelp ? [options.inputHelp] : []),
        ].join("\n")
      );
    };
    return {
      name,
      description,
      inputSchema,
      ...(options.annotations ? { annotations: options.annotations } : {}),
      refusal: (args) => {
        const parsed = schema.safeParse(args);
        return parsed.success ? undefined : refusalOf(parsed.error);
      },
      call: async (args, on) => {
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          throw new Error(refusalOf(parsed.error));
        }
        // Legitimate: zod's object inference over the generic shape T is not relatable inside this function (https://github.com/colinhacks/zod/issues/4619).
        const {
          response_format: format,
          [STAMPED_KEY]: _stamp,
          ...rest
        } = parsed.data as {
          [STAMPED_KEY]?: unknown;
          response_format?: ResponseFormat;
        } & z.infer<z.ZodObject<T>>;
        // Legitimate, as above (https://github.com/colinhacks/zod/issues/4619).
        const asked = rest as z.infer<z.ZodObject<T>>;
        const answer = await run(asked, format ?? "concise", on);
        // A refusal the run returned is the call's error, in its own words,
        // its code beside them.
        if (!answered(answer)) {
          return {
            isError: true,
            content: [{ type: "text", text: refusalWords(answer) }],
            ...refusalMeta(answer),
          };
        }
        const detailed = options.detailed ?? asJson;
        const result = resultOf(
          format === "detailed"
            ? detailed(answer, asked)
            : present(answer, asked)
        );
        return options.endsTurn
          ? { ...result, _meta: { [END_TURN_META]: true } }
          : result;
      },
    };
  };
