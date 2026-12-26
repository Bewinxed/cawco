/**
 * Decision rules (PRD §5.8): a choice an agent can't make alone is a decision
 * card with a kind, and the hub settles it by the member Decision rules name
 * for that kind: the project's table (`decides.md` in its hub folder, hub
 * decides-file.ts) over the fleet's. Members and kinds are fleet-wide. The
 * five built-in members are constants here ({@link BUILT_IN}); the members
 * the person adds and every kind are rows at the hub (`decides_members`,
 * `decides_kinds`). A card with no kind is the person's.
 *
 * A settled card's pick is signed by its member (choices.ts `SettledBy`); a
 * pick by the person is his, its why his note.
 */
import type { SettingSource } from "./areas";
import { decidesWords } from "./words/decides";

/** The id of a kind's decider: the five built in are constants, the rest are rows ({@link Member}). */
export const BUILT_IN_MEMBERS = [
  "you",
  "caw",
  "advisor",
  "practice",
  "asker",
] as const;
export type BuiltInMember = (typeof BUILT_IN_MEMBERS)[number];
/** The members with a picture of Caw's flock: every built-in but You. */
export type FlockMember = Exclude<BuiltInMember, "you">;
/** Whether `id` names one of Caw's flock. */
export const isFlockMember = (id: string): id is FlockMember =>
  id !== "you" && BUILT_IN_MEMBERS.some((one) => one === id);
/** How he hears about a member's answers: a push each time, or the catch-up. */
export const HEARS = ["each", "later"] as const;
export type Hear = (typeof HEARS)[number];

/**
 * Caw's poses a flock member may wear: each its `.riv` file (the dashboard's
 * `lib/assets/caw/`) and the box, in artboard units, framing his head and
 * what he holds (`[x, y, side]`).
 */
export const CAW_POSES = [
  { id: "ready", name: "Ready", file: "ready", box: [90, 110, 450] },
  { id: "idle", name: "Idle", file: "idle", box: [110, 70, 400] },
  { id: "asleep", name: "Asleep", file: "sleeping", box: [130, 140, 400] },
  { id: "head", name: "Head", file: "compacted", box: [44, 50, 520] },
  { id: "smiling", name: "Smiling", file: "head-smile", box: [44, 40, 520] },
  {
    id: "chart",
    name: "With a chart",
    file: "template-seo",
    box: [123, 106, 420],
  },
  {
    id: "sheets",
    name: "With reference sheets",
    file: "template-brand",
    box: [147, 93, 456],
  },
  {
    id: "easel",
    name: "At an easel",
    file: "template-design",
    box: [80, 130, 490],
  },
  {
    id: "laptop",
    name: "With a laptop",
    file: "template-code",
    box: [76, 110, 490],
  },
  {
    id: "rocket",
    name: "With a rocket",
    file: "template-launch",
    box: [60, 24, 540],
  },
  {
    id: "heart",
    name: "With a heart",
    file: "template-social",
    box: [100, 150, 470],
  },
  { id: "working", name: "At work", file: "working", box: [70, 140, 470] },
  { id: "done", name: "Done", file: "done", box: [76, 130, 440] },
  {
    id: "trying",
    name: "Against the wind",
    file: "trying",
    box: [70, 120, 470],
  },
] as const;
export type CawPoseId = (typeof CAW_POSES)[number]["id"];
const [FIRST_POSE, ...OTHER_POSES] = CAW_POSES;
export const CAW_POSE_IDS: [CawPoseId, ...CawPoseId[]] = [
  FIRST_POSE.id,
  ...OTHER_POSES.map((pose) => pose.id),
];

/** The identity marks a member wears, one per palette slot (the theme's `--color-mark-1` to `-8`). */
export const MARK_HUES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type MarkHue = (typeof MARK_HUES)[number];

/** `value` as a mark, or null when it is none of the eight. */
export const markHueOf = (value: number | null): MarkHue | null =>
  MARK_HUES.find((hue) => hue === value) ?? null;

/** What every member in Decision rules has, whatever it runs as. */
interface MemberFields {
  /** `you`, `caw`, `advisor`, `practice`, `asker`, or the slug of a member he added (a delegate type's name). */
  builtIn: boolean;
  /** How he hears about its answers; null for You, Caw and The agent, which have none. */
  hear: Hear | null;
  /** One of the eight identity marks (1–8); null for Caw's flock and You. */
  hue: MarkHue | null;
  id: string;
  /** One line under the name: what it does with a decision. */
  job: string;
  name: string;
  /** Caw's flock: the pose it wears; null for the rest. */
  pose: CawPoseId | null;
  /** In a sentence: "Roost iOS sends scope to the advisor". */
  subject: string;
}

/** An agent: Advisor, Common practice, or one he added; it runs as `delegateType`, the fleet delegate type. */
export interface AgentMember extends MemberFields {
  delegateType: string;
  type: "advisor" | "practice" | "agent";
}

/** You, Caw, The agent, or a person or channel he added: none runs as a delegate type. */
export interface PlainMember extends MemberFields {
  delegateType: null;
  type: "you" | "caw" | "asker" | "person" | "channel";
}

/**
 * A member he added whose stored row doesn't read: its type and its
 * delegate type disagree (an agent with none, a person or channel with
 * one). Kept, runs as nothing, and is never reached; `unread` says why, in
 * the words its card shows.
 */
export interface UnreadMember extends MemberFields {
  delegateType: null;
  type: "agent" | "person" | "channel";
  unread: string;
}

/** One member in Decision rules: built in, or one he added. */
export type Member = AgentMember | PlainMember | UnreadMember;

/** A kind of choice: built in, or one he added. */
export interface Kind {
  builtIn: boolean;
  /** The one line agents read to file a choice. */
  example: string;
  /** `look`, `behaviour`, `scope`, `approach`, `rules`, `tools`, or the slug of one he added. */
  id: string;
  name: string;
  position: number;
}

/** The fleet's Decision rules, whole: what `GET /api/decides` answers and the dashboard holds. */
export interface FleetDecides {
  kinds: Kind[];
  members: Member[];
  /** Caw's chosen pose, and each flock member's; absent: the default pose. */
  pictures: Partial<Record<FlockMember, CawPoseId>>;
  /** Every kind's member across the fleet, by kind id. */
  routes: Record<string, string>;
  /**
   * Set while the fleet's saved routes can't be read (hub migration 0406):
   * `routes` then sends every kind to `you`, never to core's seed. A save
   * of the routes clears it.
   */
  routesUnread?: true;
}

/** A project's table as the hub reads it. */
export interface DecidesTable {
  /** Where each kind's member came from: the project's decides.md, its area's, or the fleet's (core areas.ts). */
  from: Record<string, SettingSource>;
  /** decides.md's problems, the project's and its area's; the table is then every kind → `you`. */
  problems: string[];
  routes: Record<string, string>;
  /** Paths whose change needs a card the person picked (enforced later); empty when none. */
  yours: string[];
}

/** What a project's decides.md sets itself: the kinds it hands to a member, and its own paths. */
export interface DecidesOwn {
  /** Kind id → member id. */
  routes: Record<string, string>;
  yours: string[];
}

/**
 * The kinds every fleet starts with, in the order they are listed. `done`
 * is who marks a project's tasks done: on You, only you move a task into a
 * done stage and landed work waits in review (hub stages.ts `ruledStages`);
 * on The agent, the session that started a task marks it; on anyone else,
 * that decider checks each finished task first (hub acceptance-check.ts).
 */
const BUILT_IN_KINDS = [
  "look",
  "behaviour",
  "scope",
  "approach",
  "rules",
  "tools",
  "done",
] as const;
export type BuiltInKind = (typeof BUILT_IN_KINDS)[number];
/** The kinds' seed rows. */
export const KIND_SEED: Kind[] = BUILT_IN_KINDS.map((id, position) => ({
  id,
  name: decidesWords.kinds[id].name,
  example: decidesWords.kinds[id].example,
  builtIn: true,
  position,
}));

/** The fleet routes' seed: where each built-in kind goes until he says. */
export const DEFAULT_ROUTES: Record<BuiltInKind, BuiltInMember> = {
  look: "you",
  behaviour: "you",
  scope: "you",
  approach: "advisor",
  rules: "advisor",
  tools: "practice",
  done: "you",
};

/** The kind that says who marks a project's tasks done ({@link BUILT_IN_KINDS}). */
export const DONE_KIND = "done" satisfies BuiltInKind;

/** Whether a project's table routes marking tasks done to the person: only they move a task into a done stage. */
export const doneByYou = (routes: Record<string, string>): boolean =>
  (routes[DONE_KIND] ?? DEFAULT_ROUTES.done) === BUILT_IN.you.id;

/** Each flock member's pose until he picks one. */
const DEFAULT_POSES: Record<FlockMember, CawPoseId> = {
  caw: "ready",
  advisor: "chart",
  practice: "sheets",
  asker: "working",
};

/** A built-in member's fields but what it runs as. */
const builtIn = (id: BuiltInMember) => ({
  id,
  ...decidesWords[id],
  builtIn: true,
  hue: null,
  pose: id === "you" ? null : DEFAULT_POSES[id],
});

/** The built-in members as they stand until he changes them (the hub overlays `decides_settings`). */
export const BUILT_IN: {
  advisor: AgentMember;
  asker: PlainMember;
  caw: PlainMember;
  practice: AgentMember;
  you: PlainMember;
} = {
  you: { ...builtIn("you"), type: "you", delegateType: null, hear: null },
  caw: { ...builtIn("caw"), type: "caw", delegateType: null, hear: null },
  advisor: {
    ...builtIn("advisor"),
    type: "advisor",
    delegateType: "advisor",
    hear: "each",
  },
  practice: {
    ...builtIn("practice"),
    type: "practice",
    delegateType: "research",
    hear: "later",
  },
  asker: { ...builtIn("asker"), type: "asker", delegateType: null, hear: null },
};

/** A member's or kind's id: lowercase, digits and dashes, a letter first (a delegate type's name). */
export const DECIDES_ID = /^[a-z][a-z0-9-]{0,62}$/u;
const NOT_SLUG = /[^a-z0-9]+/gu;
const EDGE_DASHES = /^-+|-+$/gu;
const LEADING_DIGITS = /^[0-9-]+/u;

/** A name as its id: "Release checker" → `release-checker`; "" when nothing is left. */
export const slugOf = (name: string): string =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(NOT_SLUG, "-")
    .replace(EDGE_DASHES, "")
    .replace(LEADING_DIGITS, "")
    // @limit external: a DNS label, 63 characters (RFC 1035 section 2.3.4)
    .slice(0, 63)
    .replace(EDGE_DASHES, "");

/** The member `id` names among `fleet`'s, undefined when none. */
export const memberOf = (
  fleet: Pick<FleetDecides, "members">,
  id: string
): Member | undefined => fleet.members.find((member) => member.id === id);

/** The kind `id` names among `fleet`'s, undefined when none. */
export const kindOf = (
  fleet: Pick<FleetDecides, "kinds">,
  id: string | null
): Kind | undefined =>
  id === null ? undefined : fleet.kinds.find((kind) => kind.id === id);

/** A kind's name as a line says it; a card with none says so. */
export const kindName = (
  fleet: Pick<FleetDecides, "kinds">,
  id: string | null
): string => kindOf(fleet, id)?.name ?? id ?? decidesWords.noKind;

/** One sentence every session is told: what it launches with (hub delegation-tools.ts `sessionGuidance`) and the decision-page skill say. */
export const DECIDES_RULE =
  "A choice the code, the docs, practice and their earlier picks leave open is a decision card with its kind, which the hub settles by the project's decision rules: the work that depends on it waits on the card, and the rest goes on. A choice already made stays made: before a card, search for it with find (in a project, its decided pages' logs are decisions/<page>/log.md, by folder_read) and apply what you find.";

/** How a card's member stands for its writer's line: on it, could not start, settled by the writer, the person's, or unreachable. */
export type RouteState =
  | { state: "you" }
  | { state: "asker" }
  | { state: "running" }
  | { state: "failed"; why: string }
  | { state: "unreachable"; reason: string };

const DECIDES_FENCE = /^---\s*$/u;
const DECIDES_LINES = /\r?\n/u;
const INDENTED = /^\s/u;
const LINE = /^([^:]+):\s*(.*)$/u;
const LEADING = /^\.\//u;
/** The asker's name in a decides.md written before members: read as `asker`. */
const ASKER_ALIAS = "agent";

/** decides.md's block lines and what stood after it; no block, undefined. */
const decidesBlock = (
  content: string
): { block: string[] | undefined; notes: string } => {
  const lines = content.split(DECIDES_LINES);
  const start = lines.findIndex((line) => line.trim() !== "");
  const end =
    start >= 0 && DECIDES_FENCE.test(lines[start] ?? "")
      ? lines.findIndex((line, at) => at > start && DECIDES_FENCE.test(line))
      : -1;
  return end < 0
    ? { block: undefined, notes: content.trim() }
    : {
        block: lines.slice(start + 1, end),
        notes: lines
          .slice(end + 1)
          .join("\n")
          .trim(),
      };
};

/** What reading decides.md answers: the kinds it hands over and its own paths; or every problem it has. */
export type DecidesReading =
  | { ok: true; routes: Record<string, string>; yours: string[] }
  | { ok: false; problems: string[] };

/** What reading the block holds so far. */
interface BlockRead {
  /** The indented lines now are `Yours:` paths. */
  inYours: boolean;
  problems: string[];
  routes: Record<string, string>;
  yours?: string[];
}

/** One `Yours:` path as the diff names paths: from the repository's root. */
const yoursPath = (raw: string): { path: string } | { problem: string } => {
  const path = raw.trim().replace(LEADING, "");
  if (path.startsWith("/")) {
    return {
      problem: `Yours: ${path} is absolute; name it from the repository's root, like DESIGN.md.`,
    };
  }
  if (path.split("/").includes("..")) {
    return {
      problem: `Yours: ${path} climbs out of the repository with “..”.`,
    };
  }
  return { path };
};

/** One line at the margin: a kind's member, or `Yours:`. */
const marginLine = (
  read: BlockRead,
  text: string,
  fleet: Pick<FleetDecides, "kinds" | "members">
): void => {
  read.inYours = false;
  const line = LINE.exec(text);
  const name = line?.[1]?.trim() ?? "";
  const value = line?.[2]?.trim() ?? "";
  if (!line) {
    read.problems.push(
      `“${text}” is not a line of decides.md: a kind and its member (Approach: advisor), or Yours:.`
    );
    return;
  }
  if (name.toLowerCase() === "yours") {
    if (read.yours) {
      read.problems.push("Yours: is given twice; list every path under one.");
    } else if (value) {
      read.problems.push(
        `Yours: takes its paths on the indented lines under it, one each, not “${value}” beside it.`
      );
    }
    read.yours ??= [];
    read.inYours = true;
    return;
  }
  const kind = fleet.kinds.find(
    (each) => each.name.toLowerCase() === name.toLowerCase()
  );
  if (!kind) {
    read.problems.push(
      `“${name}” is not a kind; the kinds are ${fleet.kinds.map((each) => each.name).join(", ")}.`
    );
    return;
  }
  const said = value.toLowerCase();
  const id = said === ASKER_ALIAS ? "asker" : said;
  if (read.routes[kind.id] !== undefined) {
    read.problems.push(`${kind.name} is given twice.`);
  } else if (memberOf(fleet, id)) {
    read.routes[kind.id] = id;
  } else {
    read.problems.push(
      `“${value}” is not a member; a kind goes to ${fleet.members.map((member) => member.id).join(", ")}.`
    );
  }
};

/**
 * decides.md's block as the kinds it hands over and its paths, or every
 * problem it has: a kind's line is its name (any case) and a member's id;
 * `agent`, the asker's name before members, reads as `asker`. `Yours:`
 * opens the paths, one per indented line.
 */
export const readDecides = (
  content: string,
  fleet: Pick<FleetDecides, "kinds" | "members">
): DecidesReading => {
  const { block } = decidesBlock(content);
  if (!block) {
    return {
      ok: false,
      problems: [
        "decides.md holds no block: its lines go between a --- line and the next --- line.",
      ],
    };
  }
  const read: BlockRead = { inYours: false, problems: [], routes: {} };
  for (const line of block) {
    const text = line.trim();
    if (!text || text.startsWith("#")) {
      continue;
    }
    if (!INDENTED.test(line)) {
      marginLine(read, text, fleet);
    } else if (read.inYours) {
      const path = yoursPath(text);
      if ("problem" in path) {
        read.problems.push(path.problem);
      } else {
        read.yours?.push(path.path);
      }
    } else {
      read.problems.push(
        `“${text}” is indented outside Yours:; only Yours: takes lines under it.`
      );
    }
  }
  return read.problems.length > 0
    ? { ok: false, problems: read.problems }
    : { ok: true, routes: read.routes, yours: read.yours ?? [] };
};

/** Why `content` may not be a project's decides.md, every reason; empty when it may. The one check every write of it passes. */
export const decidesFileProblems = (
  content: string,
  fleet: Pick<FleetDecides, "kinds" | "members">
): string[] => {
  const reading = readDecides(content, fleet);
  return reading.ok ? [] : reading.problems;
};

/**
 * decides.md with `own` as its block: each kind it hands over in the kinds'
 * order, then `Yours:` and its paths. What stood after the block in `was`
 * (notes for people) is kept; a file with no block takes one at its head.
 */
export const decidesFileOf = (
  own: DecidesOwn,
  kinds: readonly Kind[],
  was: string | null
): string => {
  const block = [
    "---",
    ...kinds.flatMap((kind) => {
      const member = own.routes[kind.id];
      return member ? [`${kind.name}: ${member}`] : [];
    }),
    ...(own.yours.length > 0
      ? ["Yours:", ...own.yours.map((path) => `  ${path}`)]
      : []),
    "---",
  ].join("\n");
  const { notes } = decidesBlock(was ?? "");
  return notes ? `${block}\n${notes}\n` : `${block}\n`;
};
