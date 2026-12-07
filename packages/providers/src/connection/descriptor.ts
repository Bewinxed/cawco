/**
 * The generic `connection` provider (provider spec §2.9): any connection's
 * read-only MCP tool, called on an interval as a connector poll, each item
 * in its answer a record keyed by the id and version its paths name. Its
 * watch's settings hold the call (`tool`, `args`, `intervalS`) and the
 * paths (`itemsPath`, `idPath`, `versionPath`); a record's container is
 * its watch's id. Pure: no SDK.
 */

/** How a relay's sender signs, as its watch's settings hold it (connection/webhook.ts). */
export const HOOK_SCHEMES = [
  "stripe",
  "hmac-header",
  "standard-webhooks",
] as const;
export type HookScheme = (typeof HOOK_SCHEMES)[number];

/** The shortest interval a connector poll takes, s: the one poll loop's period. */
// @limit measured: the Projects PRD's one poll loop reads every watch each 60 s (.design-foundations/plans/2026-10-06-projects.md:585); a connector poll is due no sooner than the others
export const CONNECTOR_MIN_S = 60;

/** A connector poll's call and paths, as its watch's settings hold them. */
export interface ConnectorCall {
  args: Record<string, unknown>;
  /** A dot path to each item's id. */
  idPath: string;
  /** Seconds between calls, {@link CONNECTOR_MIN_S} or more. */
  intervalS: number;
  /** A dot path to the array of items in the answer; empty: the answer is the array. */
  itemsPath: string;
  tool: string;
  /** A dot path to each item's version (`updated_at`). */
  versionPath: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A watch's settings read as its connector poll's call. */
export const connectorCallOf = (settings: object): ConnectorCall => {
  const read = new Map<string, unknown>(Object.entries(settings));
  const text = (field: string): string => {
    const value = read.get(field);
    return typeof value === "string" ? value : "";
  };
  const args = read.get("args");
  const intervalS = read.get("intervalS");
  return {
    tool: text("tool"),
    args: isObject(args) ? args : {},
    intervalS: typeof intervalS === "number" ? intervalS : CONNECTOR_MIN_S,
    itemsPath: text("itemsPath"),
    idPath: text("idPath"),
    versionPath: text("versionPath"),
  };
};

/** What an event route's source pattern matches of a connector poll: `conn:<connection>:<tool>`. */
export const connectionSource = (connection: string, tool: string): string =>
  `conn:${connection}:${tool}`;

/** A value at a dot path (`fields.version`); the whole value for an empty path. */
export const valueAt = (value: unknown, path: string): unknown =>
  path
    .split(".")
    .filter(Boolean)
    .reduce<unknown>(
      (into, part) =>
        isObject(into)
          ? new Map<string, unknown>(Object.entries(into)).get(part)
          : undefined,
      value
    );

/** A scalar as a key part; anything else is no id. A part is bounded only by its item: its columns are unbounded text. */
export const keyPart = (value: unknown): string | undefined =>
  typeof value === "string" || typeof value === "number"
    ? String(value)
    : undefined;

const INTEGER = /^-?\d+$/u;
const DECIMAL = /^-?\d+\.\d+$/u;
/** An ISO 8601 date or time (`2026-11-05`, `2026-11-05T12:00:00Z`), which `Date.parse` reads the same everywhere. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/u;

/** A record's version as something to order by: a number, or an ISO time in ms; undefined when it is neither. */
const rankOf = (
  version: string
):
  | { kind: "number"; value: bigint | number }
  | { kind: "time"; value: number }
  | undefined => {
  if (INTEGER.test(version)) {
    return { kind: "number", value: BigInt(version) };
  }
  if (DECIMAL.test(version)) {
    return { kind: "number", value: Number(version) };
  }
  const ms = ISO_DATE.test(version) ? Date.parse(version) : Number.NaN;
  return Number.isNaN(ms) ? undefined : { kind: "time", value: ms };
};

/**
 * How two versions of a connector poll's records order: negative when `a`
 * is older, 0 when they are the same, positive when `a` is newer. Numbers
 * order as numbers and ISO times as times; undefined when either is
 * missing, the two are of different kinds, or one is neither (an opaque
 * revision string), which has no order, only sameness.
 */
export const versionOrder = (
  a: string | null | undefined,
  b: string | null | undefined
): number | undefined => {
  if (a === null || a === undefined || b === null || b === undefined) {
    return;
  }
  if (a === b) {
    return 0;
  }
  const x = rankOf(a);
  const y = rankOf(b);
  if (!(x && y) || x.kind !== y.kind) {
    return;
  }
  // A bigint and a number compare by value with `<` and `>`.
  if (x.value > y.value) {
    return 1;
  }
  return x.value < y.value ? -1 : 0;
};

/** `value` with the field at the dot path `path` left out, copied where it differs; the value itself for an empty path or one it lacks. */
export const withoutPath = (value: unknown, path: string): unknown => {
  const [head, ...rest] = path.split(".").filter(Boolean);
  if (head === undefined || !isObject(value) || !Object.hasOwn(value, head)) {
    return value;
  }
  if (rest.length === 0) {
    return Object.fromEntries(
      Object.entries(value).filter(([key]) => key !== head)
    );
  }
  return { ...value, [head]: withoutPath(value[head], rest.join(".")) };
};

/** JSON with every object's keys in order, so two equal values always write the same text. */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    isObject(held)
      ? Object.fromEntries(
          Object.entries(held).sort(([a], [b]) => a.localeCompare(b, "en"))
        )
      : held
  );

/**
 * The newest of a poll's versions by {@link versionOrder}, among those of
 * the kind most of them are (numbers or ISO times); undefined when none
 * orders.
 */
export const newestVersion = (
  versions: Iterable<string>
): string | undefined => {
  const byKind = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const version of versions) {
    const rank = rankOf(version);
    if (!rank) {
      continue;
    }
    counts.set(rank.kind, (counts.get(rank.kind) ?? 0) + 1);
    const newest = byKind.get(rank.kind);
    if (newest === undefined || (versionOrder(version, newest) ?? 0) > 0) {
      byKind.set(rank.kind, version);
    }
  }
  let kind: string | undefined;
  for (const [each, count] of counts) {
    if (kind === undefined || count > (counts.get(kind) ?? 0)) {
      kind = each;
    }
  }
  return kind === undefined ? undefined : byKind.get(kind);
};
