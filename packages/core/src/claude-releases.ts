/**
 * CLAUDE MODELS NEWER THAN A MACHINE'S CLAUDE CODE. Claude Code lists the
 * models its own build knows, so a model released after it is missing from
 * the list until it updates, though it starts by its full name there all the
 * same (Opus 5.6, released 2026-12-21, on 2.1.345 of 12-11). models.dev names
 * a model as it is released, so the newest release of each line an account
 * lists (Opus, Sonnet, ...) is offered beside Claude Code's own rows until
 * they name it. A line the account lists nothing of is not offered: only
 * Claude Code says which lines an account has.
 */
import {
  array,
  object,
  optional,
  record,
  safeParse,
  string,
  unknown,
} from "valibot";
import type { ModelInfo } from "./harness/kinds";
import { LONG_CONTEXT } from "./model-names";

/** A Claude model's line and version, as its id spells them: `claude-opus-5-6`, `claude-haiku-4-5-20251001`. */
const CLAUDE_ID =
  /^claude-(?<line>[a-z]+)-(?<major>\d+)(?:-(?<minor>\d{1,2}))?(?<dated>-\d{8})?$/u;

/** What models.dev's names lead with and Claude Code's leave out: "Claude Opus 5.6". */
const MAKER = /^Claude /u;

interface ClaudeModel {
  /** The id ends in a snapshot's date. */
  dated: boolean;
  line: string;
  major: number;
  minor: number;
}

const claudeModel = (id: string): ClaudeModel | undefined => {
  const said = CLAUDE_ID.exec(id.replace(LONG_CONTEXT, ""))?.groups;
  return said?.line && said.major
    ? {
        line: said.line,
        major: Number(said.major),
        minor: Number(said.minor ?? 0),
        dated: said.dated !== undefined,
      }
    : undefined;
};

const newer = (a: ClaudeModel, b: ClaudeModel): boolean =>
  a.major === b.major ? a.minor > b.minor : a.major > b.major;

/** The part of models.dev's answer read here: Anthropic's models, each read on its own. */
const SourceSchema = object({
  anthropic: object({ models: record(string(), unknown()) }),
});

const SourceModelSchema = object({
  name: string(),
  reasoning_options: optional(
    array(object({ type: string(), values: optional(array(unknown())) }))
  ),
  release_date: optional(string()),
  status: optional(string()),
});

/**
 * The newest model of each Claude line models.dev lists, as rows a picker
 * offers; undefined when the answer is not in its shape. One it marks
 * (`status`: alpha, beta, deprecated) is no release.
 */
export const claudeReleasesIn = (raw: unknown): ModelInfo[] | undefined => {
  const source = safeParse(SourceSchema, raw);
  if (!source.success) {
    return undefined;
  }
  const newest = new Map<string, { model: ClaudeModel; row: ModelInfo }>();
  for (const [id, said] of Object.entries(source.output.anthropic.models)) {
    const model = claudeModel(id);
    const read = safeParse(SourceModelSchema, said);
    if (!(model && read.success) || model.dated || read.output.status) {
      continue;
    }
    const held = newest.get(model.line);
    if (held && !newer(model, held.model)) {
      continue;
    }
    const { name, reasoning_options, release_date } = read.output;
    const levels = (reasoning_options ?? [])
      .filter((option) => option.type === "effort")
      .flatMap((option) => option.values ?? [])
      .filter((level) => typeof level === "string");
    newest.set(model.line, {
      model,
      row: {
        value: id,
        resolvedModel: id,
        displayName: name.replace(MAKER, ""),
        ...(release_date ? { released: release_date } : {}),
        ...(levels.length > 0
          ? { supportsEffort: true, supportedEffortLevels: levels }
          : {}),
      },
    });
  }
  return [...newest.values()].map(({ row }) => row);
};

/**
 * `rows`, one account's list from its Claude Code, with each of `releases`
 * newer than every model of its line there.
 */
export const withClaudeReleases = (
  rows: ModelInfo[],
  releases: readonly ModelInfo[]
): ModelInfo[] => {
  const listed = rows.flatMap(
    (row) => claudeModel(row.resolvedModel ?? row.value) ?? []
  );
  const ahead = releases.filter((release) => {
    const model = claudeModel(release.value);
    const line = listed.filter((one) => one.line === model?.line);
    return (
      model !== undefined &&
      line.length > 0 &&
      line.every((one) => newer(model, one))
    );
  });
  return ahead.length > 0 ? [...rows, ...ahead] : rows;
};
