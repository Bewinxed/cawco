/**
 * Artifacts as an agent reads them: what is in the person's panel and whose
 * move it is, what they picked and wrote on each, their pins and threads.
 * Each artifact, pin and session by its link (core references.ts), labelled
 * by its name or title: the artifact's id inside the link, its name what
 * every artifact tool takes back (handles.ts); a pin's handle after its link,
 * what comment_reply and comment_resolve take. The whole record (every id,
 * hash and time, a decision page's program) is the detailed form.
 */

import type { ArtifactPickAsked } from "@cawco/core/artifact-kinds";
import { pinStandsOn } from "@cawco/core/comments/deliver";
import type { Pin, ThreadEntry } from "@cawco/core/comments/model";
import type { PageFault } from "@cawco/core/page-faults";
import { artifactLink } from "@cawco/core/references";
import { shortId, shortSha } from "@cawco/core/short-id";
import type {
  CanvasDirection,
  CanvasSpec,
  DesignMap,
  PageError,
} from "@cawco/core/stage";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { decidesWords } from "@cawco/core/words/decides";
import {
  decidedByLine,
  recordedFromLead,
} from "@cawco/core/words/decides-lines";
import { layoutWords } from "@cawco/core/words/layout-guides";
import { measureWords } from "@cawco/core/words/stage-measure";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import type { renderSaid } from "../artifacts/component";
import type {
  ArtifactList,
  ArtifactRead,
  ArtifactStatus,
  Browsed,
  Cited,
  CommentRead,
  ComponentRead,
  ComponentWritten,
  Created,
  DecisionAnswer,
  DesignChanged,
  DesignMapSaid,
  Opened,
  PageBroken,
  Promoted,
  QuestionClosed,
  Removed,
  Revised,
  Settled,
  Shown,
} from "../artifacts/shapes";
import type { Picture, Presented } from "../mcp-tool";
import type { UnlandedOn } from "../unlanded-work";
import {
  ago,
  ahead,
  count,
  lines,
  listed,
  quote,
  valueExcerpt,
  valueWords,
  verbatim,
} from "./words";

/** What `artifact_update` with only `ask` or `title` (or both) answers: the head's new words. */
export interface HeadChanged {
  ask?: string;
  id: string;
  pick?: ArtifactPickAsked;
  since?: string;
  title?: string;
}

/** What a design graph's own change answers: a states file's write, or the canvas's new spec. */
export type ComponentChanged =
  | ComponentWritten
  | DesignChanged
  | { id: string; revision: number; spec: CanvasSpec; unbuilt?: string };

/** `artifact_update`'s answer, by the change it made. */
export type Updated =
  | { answer: HeadChanged; change: "head" }
  | { answer: Revised; change: "statements" }
  | { answer: ComponentChanged; change: "component" }
  | { answer: ArtifactRead; change: "page" };

/** What `comment_reply` answers. */
export interface CommentReplied {
  /** What the agent reads of the question its reply carried, when it carried one. */
  asked?: string;
  entry: ThreadEntry;
  /** The pin's link, `[label](cawco:pin/<artifact>/<number>)`. */
  link: string;
  number: number;
  pin: string;
}

/** What `comment_resolve` answers. */
export interface CommentResolved {
  /** The pin's link. */
  link: string;
  number: number;
  pin: string;
  resolvedAt: string;
}

/** A decision page's cards' links, as the agent names each to the person. */
const cardLinkLines = (
  heading: string,
  cards: Record<string, string> | undefined,
  routes: Record<string, string> | undefined
): string[] => {
  const links = Object.entries(cards ?? {}).map(
    ([id, link]) => routes?.[id] ?? link
  );
  if (links.length === 0) {
    return [];
  }
  return [
    routes ? `${heading.slice(0, -1)}, and who decides each:` : heading,
    ...links.map((link) => `- ${link}`),
  ];
};

/** An artifact as an agent names it: its link labelled by its title, then its kind and the name its tools take, `[Pricing tiers](cawco:artifact/<id>) (page pricing)`. */
const named = (artifact: {
  id: string;
  kind: string;
  name: string;
  title: string;
}): string =>
  `${artifactLink(artifact.id, artifact.title)} (${artifact.kind} ${artifact.name})`;

/** Whose move an artifact is, in words. */
const moveWords = (waitingOn: ArtifactStatus["waitingOn"]): string => {
  if (waitingOn.length === 2) {
    return "waiting on you and the person";
  }
  if (waitingOn[0] === "person") {
    return "waiting on the person";
  }
  return waitingOn[0] === "session" ? "waiting on you" : "nobody's move";
};

/** Whether the person has it on screen, and has opened it. */
const screenWords = (status: ArtifactStatus): string => {
  if (!status.shown) {
    return "in the panel, not on screen";
  }
  return status.opened ? "on screen, opened" : "on screen, not opened yet";
};

/** One artifact of the panel as a line. */
const statusLine = (status: ArtifactStatus, now: number): string => {
  const facts = [
    screenWords(status),
    ...(status.picks
      ? [
          `${status.picks.made}/${status.picks.asked} picked${status.picks.unsent > 0 ? `, ${status.picks.unsent} unsent` : ""}`,
        ]
      : []),
    ...(status.picksAwaiting > 0
      ? [`${count(status.picksAwaiting, "sent pick")} to read`]
      : []),
    ...(status.unread > 0 ? [`${count(status.unread, "change")} unread`] : []),
    ...(status.pins > 0 ? [`${count(status.pins, "open pin")}`] : []),
    ...(status.sent
      ? [
          status.sentBy === "hub"
            ? artifactToolWords.listSentByHub
            : artifactToolWords.listSentByPerson,
        ]
      : []),
    moveWords(status.waitingOn),
    ...(status.sessionLink ? [`made in ${status.sessionLink}`] : []),
    ...(status.madeByLink ? [`put here by ${status.madeByLink}`] : []),
    `changed ${ago(status.updatedAt, now)}`,
  ];
  return `- ${named(status)}, ${status.does}: ${quote(status.ask)} · ${facts.join(" · ")}`;
};

/** `artifact_list`: a page of every artifact the session's tools act on, or of those `waiting` on a move, newest first with browser tabs last. */
export const artifactListWords = (
  list: ArtifactList,
  { waiting }: { waiting?: boolean | undefined }
): string => {
  const now = Date.now();
  if (list.total === 0) {
    return waiting
      ? "No artifact waits on you or the person."
      : "No artifacts: artifact_create opens one in the person's panel.";
  }
  return lines(
    `${count(list.total, "artifact")}${waiting ? " waiting on a move" : ""}, newest first${waiting ? "" : ", browser tabs last"}; every artifact tool takes the name after its kind:`,
    list.artifacts.map((status) => statusLine(status, now)),
    list.next_cursor &&
      `More past this page. Next page: cursor ${list.next_cursor}${waiting ? ", with waiting" : ""}.`
  );
};

/** One choice's answer as a line. */
const answerLine = (answer: DecisionAnswer, now: number): string => {
  const asked = `${answer.id}${answer.question ? ` ${quote(answer.question)}` : ""}`;
  const note =
    answer.answer !== "open" && answer.answer !== "words" && answer.note
      ? `; note ${verbatim(answer.note)}`
      : "";
  const earlier =
    answer.answer !== "open" && answer.earlierRevision
      ? ", on an earlier revision"
      : "";
  switch (answer.answer) {
    case "open":
      return `- ${asked}: ${answer.withdrawn ? `withdrawn ${ago(answer.withdrawn.at, now)}, asking no one: ${verbatim(answer.withdrawn.why)}` : "no pick yet"}${answer.note ? `; note ${verbatim(answer.note)}` : ""}`;
    case "picked":
      return `- ${asked}: picked ${listed(answer.options.map((option) => (option.label ? `${option.id} ${quote(option.label)}` : option.id)))} ${ago(answer.at, now)}${earlier}${note}${answer.settled ? `. ${decidedByLine(answer.settled)}${answer.settled.sources.length > 0 ? `: ${answer.settled.sources.join(", ")}` : ""}` : ""}${answer.from ? `. ${recordedFromLead(answer.from)} ${verbatim(answer.from.quote)}` : ""}`;
    case "cleared":
      return `- ${asked}: picked, then cleared ${ago(answer.at, now)}${earlier}; nothing picked now${note}`;
    case "words":
      return `- ${asked}: ${decidesWords.inOwnWords} ${verbatim(answer.note)} ${ago(answer.at, now)}${earlier}`;
    case "dismissed":
      return `- ${asked}: dismissed without a pick ${ago(answer.at, now)}${earlier}${answer.note ? `, saying ${verbatim(answer.note)}` : ", with no words"}`;
    case "gone":
      return `- ${asked}: picked ${listed(answer.options)} ${ago(answer.at, now)}, but the page no longer offers ${listed(answer.gone)}${earlier}${note}`;
    default:
      return String(answer);
  }
};

/** The person's entries that answer no choice: a page's `cawco.set` values and notes. */
const valueLines = (read: ArtifactRead, now: number): string[] => {
  const asked = new Set((read.decisions ?? []).map((answer) => answer.id));
  return Object.entries(read.state)
    .filter(([key]) => !asked.has(key))
    .map(([key, entry]) => {
      const said = [
        ...(entry.options.length > 0
          ? [`picked ${listed(entry.options)}`]
          : []),
        ...(entry.value === null || entry.value === undefined
          ? []
          : [`set ${valueWords(entry.value)}`]),
        ...(entry.dismissed ? ["dismissed without a pick"] : []),
        ...(entry.note
          ? [
              entry.ownWords
                ? `${decidesWords.inOwnWords} ${verbatim(entry.note)}`
                : `note ${verbatim(entry.note)}`,
            ]
          : []),
      ];
      return `- ${key}: ${said.length > 0 ? said.join("; ") : "cleared"} ${ago(entry.at, now)}${entry.earlierRevision ? ", on an earlier revision" : ""}`;
    });
};

/** A page's or preview's send, in words; a canvas has no Send to speak of. */
const sentWords = (read: ArtifactRead, now: number): string => {
  if (read.kind === "canvas") {
    return "";
  }
  const last = read.answeredAt
    ? ` ${artifactToolWords.readLastAnswer(ago(read.answeredAt, now))}`
    : "";
  if (read.sentAt === null) {
    return `${artifactToolWords.readNotSent}${last}`;
  }
  // The hub's send is no act of his: he may be nowhere near the page.
  return `${
    read.sentBy === "hub"
      ? artifactToolWords.readSentByHub(ago(read.sentAt, now))
      : artifactToolWords.readSentByPerson(
          ago(read.sentAt, now),
          read.sentText ? verbatim(read.sentText) : null
        )
  }${last}`;
};

/** A stage or served preview's state, in words. */
const stageWords = (
  read: Pick<ArtifactRead, "stage" | "unreached">
): string[] => [
  ...(read.stage
    ? [
        `${artifactToolWords.stageAt(read.stage.runs, read.stage.dir, read.stage.status)}${read.stage.message ? `, ${read.stage.message}` : ""}.`,
        ...(read.stage.runs === "serve" && read.stage.start
          ? [read.stage.start.words]
          : []),
      ]
    : []),
  ...(read.unreached
    ? [
        `Its stage could not be reached (${read.unreached.down}): ${read.unreached.why}`,
      ]
    : []),
];

/** The picture a read answered, as an image beside the words; a canvas or frame with none says so. */
const picturesOf = (read: ArtifactRead): Picture[] =>
  typeof read.png === "string"
    ? [{ data: read.png, mimeType: "image/png" }]
    : [];

/** A page's error in words: its message, and its place in the project's source when the page's stack named one. */
const pageErrorWords = (error: PageError): string =>
  error.file
    ? `${error.message} (${error.file}${error.line === null ? "" : `:${error.line}`})`
    : error.message;

/** The sections a browser was still drawing as the read answered, and those a read's render did not draw, each with the read that draws it alone. */
const undrawnLines = (render: ReturnType<typeof renderSaid>): string[] => {
  const asked = render.undrawn?.filter((one) => one.asked) ?? [];
  const others = render.undrawn?.filter((one) => !one.asked) ?? [];
  return [
    ...(render.drawing ? [render.drawing] : []),
    ...(render.unopened ? [render.unopened] : []),
    ...(asked.length > 0
      ? [
          stageRenderWords.undrawnHead,
          ...(render.plansUnread ? [stageRenderWords.plansUnread] : []),
          ...asked.map((one) =>
            stageRenderWords.undrawn(one, !render.plansUnread)
          ),
        ]
      : []),
    ...(others.length > 0 ? [stageRenderWords.notAsked(others)] : []),
  ];
};

/** What a render found of the states themselves: stories that differ only by width, labels that say code, frames that look alike. */
const findingLines = (render: ReturnType<typeof renderSaid>): string[] => [
  ...(render.widthOnly ?? []).map(stageRenderWords.widthOnly),
  ...(render.codeNamed ?? []).map((one) =>
    stageRenderWords.codeNamed(one.story, one.word)
  ),
  ...(render.alike ?? []).map(stageRenderWords.alike),
];

/** What tells a direction apart, as a read says it beside its name: the answer that picks it, the args it sets, else its states file. */
const directionBy = ({
  answer,
  args,
  file,
}: NonNullable<ComponentRead["directions"]>[number]): string => {
  if (answer !== undefined) {
    return `answer ${JSON.stringify(answer)}`;
  }
  return args ? `${file} with ${JSON.stringify(args)}` : file;
};

/** A design's directions, and how one is read; or, where they are its one story's answers, what each press in it says. */
const directionLines = (directions: ComponentRead["directions"]): string[] => {
  if (!directions?.length) {
    return [];
  }
  return directions.some((one) => one.answer !== undefined)
    ? [
        `Its directions, each an answer its one story gives as they press it: ${directions.map((one) => `${one.name} (${JSON.stringify(one.answer)})`).join("; ")}.`,
      ]
    : [
        `Its directions: ${directions.map((one) => (one.args ? `${one.name} (${JSON.stringify(one.args)})` : `${one.name} (${one.file})`)).join("; ")}. A frame of one is read with state: { story, direction: "<its name>" }.`,
      ];
};

/** The direction the person picked, his answer in his own words, or his dismissal of the pick, on a design with directions. */
const pickedLines = (
  read: Pick<ComponentRead, "dismissed" | "picked" | "words">
): string[] => {
  const { dismissed, picked, words } = read;
  if (picked === undefined) {
    return [];
  }
  if (words) {
    return [
      `The person answered the pick in his own words, no pick: ${verbatim(words.words)}.`,
    ];
  }
  if (dismissed) {
    return [
      `The person dismissed the pick without picking a direction${dismissed.note ? `, saying ${verbatim(dismissed.note)}` : ", with no words"}.`,
    ];
  }
  return [
    picked
      ? `The person picked the direction ${picked.name} (${directionBy(picked)}).`
      : "The person has picked no direction yet.",
  ];
};

/** A frame's layout, on a read with `layout`: with `since`, only the findings that came or went since its last read. */
const layoutLines = (read: ComponentRead): string[] => {
  if (!read.layout) {
    return [];
  }
  return layoutWords.lines(
    read.layout,
    read.layoutBefore === undefined ? undefined : { before: read.layoutBefore }
  );
};

/** What a read asked of its frame besides its picture: the piece `state.part` named, and its motion at `state.strip`'s points. */
const askedLines = ({ part, strip }: ComponentRead): string[] => [
  ...(part ? [stageRenderWords.part(part)] : []),
  ...(strip ? stageRenderWords.strip(strip) : []),
];

/**
 * What a browser met drawing a design (`faults`) that its stage tells too:
 * the stage's line names the place in the source, so the error stands there
 * once, `metToo` adding who else met it, and `told` holds each one said.
 */
const metByBoth = (faults: readonly PageFault[]) => {
  const told = new Set<PageFault>();
  const metToo = (message: string | null | undefined): string => {
    // The stage's words may open with the story that threw, and end in what it threw.
    const same = faults.filter(
      (fault) =>
        fault.kind === "error" &&
        fault.message !== "" &&
        !told.has(fault) &&
        message?.endsWith(fault.message)
    );
    for (const fault of same) {
      told.add(fault);
    }
    return same.length > 0
      ? artifactToolWords.metToo([
          ...new Set(
            same.flatMap((fault) =>
              fault.kind === "error" ? (fault.stories ?? []) : []
            )
          ),
        ])
      : "";
  };
  return { metToo, told };
};

/** A design graph's read: its frames, stories, moves, the person's dials and pick, each a line; `metToo`, what else met an error of its stage's ({@link metByBoth}). */
const componentLines = (
  read: ComponentRead,
  metToo: ReturnType<typeof metByBoth>["metToo"]
): string[] => {
  const { render } = read;
  return [
    ...(read.errors?.length
      ? [
          "Compile errors:",
          ...read.errors.map(
            (one) =>
              `- ${one.file}${one.line === null ? "" : `:${one.line}`}: ${one.message ?? "no message"}${metToo(one.message)}`
          ),
        ]
      : []),
    ...(render
      ? [
          `Frames, as ${render.by} drew them:`,
          ...render.frames.map(
            (frame) =>
              `- ${frame.direction} · ${frame.story}${frame.label ? ` ${quote(frame.label)}` : ""} · ${frame.interaction} · ${stageRenderWords.drawnAt(frame.width, frame.scheme, null)} · ${frame.state} · ${frame.box.w}×${frame.box.h}${frame.error ? ` · ${pageErrorWords(frame.error)}${metToo(frame.error.message)}` : ""}`
          ),
          ...(render.cut ? [render.cut] : []),
          ...(render.unnamed.length > 0
            ? [
                `Stories with no name of their own: ${render.unnamed.join(", ")}.`,
              ]
            : []),
          ...findingLines(render),
          ...(render.pageErrors?.length
            ? [
                `The stage's page errors: ${render.pageErrors.map((error) => pageErrorWords(error) + metToo(error.message)).join("; ")}`,
              ]
            : []),
          ...undrawnLines(render),
        ]
      : [
          "No browser has drawn it since its files changed: read with render: true.",
        ]),
    ...(read.stories?.length
      ? [
          "Stories:",
          ...read.stories.map(
            (story) =>
              `- ${story.name}${story.label ? ` ${quote(story.label)}` : ""}: ${story.interactions.join(", ") || "not drawn"}${story.argsChanged.length > 0 ? `; sets ${story.argsChanged.join(", ")}` : ""}`
          ),
        ]
      : []),
    ...(read.moves?.length
      ? [
          "Moves:",
          ...read.moves.map(
            (move) =>
              `- ${move.from} → ${move.to}: ${count(move.animations.length, "animation")}${move.error ? `; ${pageErrorWords(move.error)}` : ""}`
          ),
        ]
      : []),
    ...(read.dials === undefined
      ? []
      : [
          `The person's dials, under the story each was turned on: ${valueExcerpt(read.dials, 600)}`,
        ]),
    ...(read.tuned === undefined
      ? []
      : [`What they tuned: ${valueExcerpt(read.tuned, 600)}`]),
    ...directionLines(read.directions),
    ...(read.pick === "none"
      ? ["They are there to compare: no pick is asked of the person."]
      : []),
    ...pickedLines(read),
    ...(read.frame
      ? [`The frame asked: ${valueExcerpt(read.frame, 2000)}`]
      : []),
    ...askedLines(read),
    ...layoutLines(read),
    ...(read.measured ? measureWords.lines(read.measured) : []),
    ...(read.story
      ? [
          `Story ${read.story.name}: args ${valueExcerpt(read.story.args, 1500)}; code ${valueExcerpt(read.story.code, 1500)}`,
        ]
      : []),
    ...(read.weight
      ? [stageRenderWords.weight(read.weight.modules, read.weight.bytes)]
      : []),
    ...(read.verify ? [read.verify] : []),
    ...(read.hint ? [read.hint] : []),
  ];
};

/** A page's choices and the values set beside them; that there are none, on a page or preview. */
const pickLines = (read: ArtifactRead, now: number): string[] => {
  const decisions = read.decisions ?? [];
  const answered = decisions.filter(
    (answer) => answer.answer === "picked"
  ).length;
  const values = valueLines(read, now);
  const none =
    read.kind !== "canvas" &&
    read.kind !== "component" &&
    decisions.length === 0 &&
    values.length === 0;
  return [
    ...(decisions.length > 0
      ? [`Choices (${answered} of ${decisions.length} picked):`]
      : []),
    ...decisions.map((answer) => answerLine(answer, now)),
    ...(values.length > 0
      ? ["What the person set beside them:", ...values]
      : []),
    ...(none ? ["Nothing picked, noted or set on it."] : []),
    ...(read.removed?.length
      ? [`Taken out since: ${listed(read.removed)}.`]
      : []),
  ];
};

/** A canvas's outline, what the person changed on it, and its picture. */
const canvasLines = (read: ArtifactRead, now: number): string[] => {
  if (read.kind !== "canvas") {
    return [];
  }
  const outline = read.outline?.trim()
    ? lines("Outline:", read.outline)
    : "The canvas is empty.";
  const changed = read.changed?.length
    ? `The person changed ${listed(read.changed)}.`
    : "The person changed nothing since.";
  const drawnAt = read.pictureAt
    ? `Its picture was drawn ${ago(read.pictureAt, now)}`
    : null;
  let picture = drawnAt
    ? `${drawnAt}.`
    : "No picture of it has been drawn yet.";
  if (read.pictureBehind) {
    picture = drawnAt
      ? `${drawnAt}, before your last write: no screen drew it again in time.`
      : "No picture of it has been drawn since your last write: no screen drew it in time.";
  }
  return [
    outline,
    changed,
    ...(read.changedUnderYou?.length
      ? [`Changed under you: ${listed(read.changedUnderYou)}.`]
      : []),
    picture,
  ];
};

/** What a write to it did: elements written, deleted or not found, a states file's lines. */
const writeLines = (read: ArtifactRead): string[] => [
  ...(read.wrote?.length ? [`Wrote ${listed(read.wrote)}.`] : []),
  ...(read.deleted?.length ? [`Deleted ${listed(read.deleted)}.`] : []),
  ...(read.missing?.length
    ? [`No such element: ${listed(read.missing)}.`]
    : []),
  ...(read.edit
    ? [
        `Wrote ${read.edit.file}:${read.edit.lines.from}-${read.edit.lines.to}${read.edit.formatted ? `, formatted by ${read.edit.formatted}` : ""}.`,
      ]
    : []),
];

/** `artifact_read`: what the person did on it, in words, its picture beside them. */
export const artifactReadWords = (
  read: ArtifactRead | ComponentRead
): Presented => {
  const now = Date.now();
  const both = metByBoth(read.faults ?? []);
  const component = "errors" in read && componentLines(read, both.metToo);
  const met = read.faults?.filter((fault) => !both.told.has(fault)) ?? [];
  const text = lines(
    `${named(read)}, revision ${read.revision}.`,
    sentWords(read, now),
    read.draft && "The person has it open in the composer and has not sent it.",
    read.held && artifactToolWords.readsNext(read.held),
    read.movedBy && artifactToolWords.movedBy(read.movedBy.by, read.movedBy.at),
    pickLines(read, now),
    (met.length > 0 || !!read.faultsDropped) && [
      artifactToolWords.faultsHead(read.revision),
      ...met.map(artifactToolWords.pageFault),
    ],
    !!read.faultsDropped && artifactToolWords.faultsDropped(read.faultsDropped),
    canvasLines(read, now),
    writeLines(read),
    read.workspace &&
      `It previews a server of workspace ${shortId(read.workspace)}.`,
    stageWords(read),
    component,
    read.program !== undefined &&
      'Its program is in response_format: "detailed"; artifact_update\'s statements revise it.',
    `Read at seq ${read.seq}: since: ${read.seq} reads only what changes after this.`,
    read.pictureCut &&
      artifactToolWords.pictureCut(read.pictureCut.drawn, read.pictureCut.of),
    read.saved && artifactToolWords.pictureSaved(read.saved)
  );
  const pictures = picturesOf(read);
  return pictures.length > 0 ? { text, pictures } : text;
};

/**
 * An answer as the hub keeps it, less its `route`: a bare path on the hub's
 * preview listener that opens nowhere an agent can reach (artifact_browse
 * answers the address its browser loads). The HTTP wire keeps it: installed
 * apps decode it.
 */
const withoutRoute = <T extends object>(
  answer: T & { route?: string }
): Omit<T, "route"> => {
  const { route: _route, ...rest } = answer;
  return rest;
};

/** `artifact_create`, detailed: the hub's whole answer as JSON, less its route. */
export const artifactCreatedDetailed = (created: Created): Presented =>
  JSON.stringify(withoutRoute(created));

/** `artifact_read`, detailed: the hub's whole read as JSON, its picture as an image beside it. */
export const artifactReadDetailed = (whole: ArtifactRead): Presented => {
  const read = withoutRoute(whole);
  const { png, ...rest } = read;
  const pictures = picturesOf(read);
  const text = JSON.stringify(
    png === undefined
      ? rest
      : { ...rest, png: pictures.length > 0 ? "beside" : png }
  );
  return pictures.length > 0 ? { text, pictures } : text;
};

/** Whether a show or create put it on the person's screen, in words. */
const openedWords = (opened: Opened): string =>
  opened.opened
    ? "It is on the person's screen."
    : `Not on screen: ${opened.why}`;

/** What a program left broken on the picks and the links between pages. */
const brokenLines = (broken: PageBroken | undefined): string[] =>
  broken
    ? [
        ...(broken.picked?.length
          ? [
              `Decisions taken out that the person had picked (their picks are kept): ${listed(broken.picked)}.`,
            ]
          : []),
        ...Object.entries(broken.options ?? {}).map(
          ([decision, options]) =>
            `${decision}: the person picked ${listed(options)}, which the page no longer offers.`
        ),
        ...Object.entries(broken.after ?? {}).map(
          ([decision, cards]) =>
            `${decision} is gone, and ${listed(cards)} come after it: no link is made.`
        ),
        ...(broken.unlinked?.length
          ? [
              `Its afters name no decision of the project: ${listed(broken.unlinked)}.`,
            ]
          : []),
      ]
    : [];

/** `artifact_create`: whether it opened, and what a decision page or canvas came to. */
/** What a create or show of an artifact that holds no pick says: where it stands, and where a choice goes. */
const ASKS_NOTHING =
  "It puts no pick to the person, so it waits on no one; they find it in Files. A choice for them goes on a decision page's cards, a design graph's directions, or ask.";

export const artifactCreatedWords = (created: Created): string =>
  lines(
    `Made ${named(created)}. ${openedWords(created.opened ? { opened: true } : { opened: false, why: created.why ?? "no view said why" })}`,
    created.asksNothing && ASKS_NOTHING,
    markedLine(created.marked),
    created.held,
    created.note,
    cardLinkLines(
      "Its cards, as you name each to the person:",
      created.cards,
      created.routes
    ),
    !!created.dropped?.length &&
      `Components the library does not have, dropped: ${listed(created.dropped)}.`,
    brokenLines(created.broken),
    created.weight &&
      `It loads ${count(created.weight.files, "file")}, ${created.weight.bytes} bytes at most.`,
    !!created.errors?.length && [
      "Compile errors:",
      ...created.errors.map(
        (one) =>
          `- ${one.file}${one.line === null ? "" : `:${one.line}`}: ${one.message ?? "no message"}`
      ),
    ],
    created.stage &&
      `Its ${created.stage.runs === "serve" ? "server" : "stage"}: ${created.stage.status}${created.stage.message ? `, ${created.stage.message}` : ""}.${created.stage.runs === "serve" && created.stage.start ? ` ${created.stage.start.words}` : ""}`,
    created.render && [
      `Frames, as ${created.render.by} drew them:`,
      ...created.render.frames.map(
        (frame) =>
          `- ${frame.direction} · ${frame.story} · ${frame.interaction} · ${stageRenderWords.drawnAt(frame.width, frame.scheme, null)} · ${frame.state} · ${frame.box.w}×${frame.box.h}${frame.error ? ` · ${pageErrorWords(frame.error)}` : ""}`
      ),
      ...(created.render.cut ? [created.render.cut] : []),
      ...undrawnLines(created.render),
    ],
    !!created.moves?.length &&
      `${count(created.moves.length, "move")} between its stories.`,
    created.outline !== undefined &&
      (created.outline.trim()
        ? lines("Outline:", created.outline)
        : "The canvas is empty."),
    !!created.wrote?.length && `Wrote ${listed(created.wrote)}.`,
    created.hint
  );

/** A decision page's revision: what its statements did, its decisions and cards now, what it broke. */
const revisedWords = (revised: Revised): string => {
  const said = (verb: string, names: string[]) =>
    names.length > 0 ? [`${verb} ${listed(names)}`] : [];
  const statements = [
    ...said("added", revised.statements.added),
    ...said("rewrote", revised.statements.replaced),
    ...said("dropped, as nothing reaches them,", revised.statements.removed),
  ];
  return lines(
    `Revised to revision ${revised.revision}${statements.length > 0 ? `: ${statements.join("; ")}` : ""}.`,
    revised.held && artifactToolWords.revisedNext(revised.held),
    `Its decisions now: ${listed(revised.decisions) || "none"}.`,
    cardLinkLines(
      "The cards it put in or rewrote, as you name each to the person:",
      revised.cards,
      revised.routes
    ),
    markedLine(revised.marked),
    revised.moved.added.length > 0 &&
      `New decisions: ${listed(revised.moved.added)}.`,
    revised.moved.removed.length > 0 &&
      `Decisions taken out (a pick on one is kept): ${listed(revised.moved.removed)}.`,
    !!revised.dropped?.length &&
      `Components the library does not have, dropped: ${listed(revised.dropped)}.`,
    brokenLines(revised.broken)
  );
};

/** A design graph's change: its new spec, or a states file's write and its frames. */
const componentChangedWords = (changed: ComponentChanged): string => {
  if ("hint" in changed) {
    return lines(
      `The design folder is at revision ${changed.revision}, its files changed in place: an open panel takes them by hot reload.`,
      !!changed.errors.length && [
        "Compile errors:",
        ...changed.errors.map(
          (one) =>
            `- ${one.file}${one.line === null ? "" : `:${one.line}`}: ${one.message ?? "no message"}`
        ),
      ],
      `Its stage: ${changed.stage.status}${changed.stage.message ? `, ${changed.stage.message}` : ""}.`,
      changed.held,
      changed.hint
    );
  }
  if ("spec" in changed) {
    return `The design graph is at revision ${changed.revision}: ${count(changed.spec.edges?.length ?? 0, "edge")}, ${count(Object.keys(changed.spec.group ?? {}).length, "group")}, ${count(changed.spec.dials?.length ?? 0, "dial")}, ${count(changed.spec.directions?.length ?? 0, "direction")}.${changed.unbuilt ? ` ${openedWords({ opened: false, why: changed.unbuilt })}` : ""}`;
  }
  return lines(
    `Wrote ${changed.file}:${changed.lines.from}-${changed.lines.to}${changed.formatted ? `, formatted by ${changed.formatted}` : ""}.`,
    changed.story
      ? `Story ${changed.story.name}: args ${valueExcerpt(changed.story.args, 1500)}.`
      : "The story it named is gone.",
    changed.render === "unseen"
      ? "No browser drew it within the wait: read with render: true."
      : [
          "Its frames, as drawn:",
          ...changed.render.map(
            (frame) =>
              `- ${frame.direction} · ${frame.story} · ${frame.interaction} · ${stageRenderWords.drawnAt(frame.width, frame.scheme, null)} · ${frame.state} · ${frame.box.w}×${frame.box.h}${frame.error ? ` · ${pageErrorWords(frame.error)}` : ""}`
          ),
        ]
  );
};

/** What an update changed on the page, each by its link, as the agent names it to the person. */
const markedLine = (marked: string[] | undefined): string | false =>
  !!marked?.length &&
  `What it changed, as you name each to the person: ${marked.join(", ")}.`;

/** A page's change: the page as it reads now, led by its link, and what it changed first when the answer carries it. */
const pageChangedWords = (
  answer: ArtifactRead & { link?: string }
): Presented => {
  const { marked, link: _link, ...rest } = answer;
  const read = artifactReadWords(rest);
  const naming = markedLine(marked);
  if (!naming) {
    return read;
  }
  return typeof read === "string"
    ? lines(naming, read)
    : { ...read, text: lines(naming, read.text) };
};

/** `artifact_update`: what the change came to. */
export const artifactUpdatedWords = (updated: Updated): Presented => {
  switch (updated.change) {
    case "head":
      return [
        updated.answer.title === undefined
          ? null
          : `It is titled ${quote(updated.answer.title)} now.`,
        updated.answer.ask === undefined
          ? null
          : `Its head now asks ${quote(updated.answer.ask)}.`,
        updated.answer.pick === undefined
          ? null
          : `Its pick is ${updated.answer.pick} now.`,
        updated.answer.since === undefined
          ? null
          : `Its question is before the person, opening with ${quote(updated.answer.since)}.`,
      ]
        .filter((line) => line !== null)
        .join(" ");
    case "statements":
      return revisedWords(updated.answer);
    case "component":
      return componentChangedWords(updated.answer);
    case "page":
      return pageChangedWords(updated.answer);
    default:
      return String(updated);
  }
};

/** `artifact_update`, detailed: the hub's own answer for the change, as JSON. */
export const artifactUpdatedDetailed = (updated: Updated): Presented =>
  updated.change === "page"
    ? artifactReadDetailed(updated.answer)
    : JSON.stringify(withoutRoute(updated.answer));

/** `artifact_show`: the artifact by its link, and whether it is on the person's screen. */
export const artifactShownWords = (shown: Shown): string =>
  `${shown.link}: ${openedWords(shown)}${shown.asksNothing ? ` ${ASKS_NOTHING}` : ""}`;

/** `artifact_browse`: the address to load, and until when; a design's directions each at its own address. */
export const artifactBrowsedWords = (
  browsed: Browsed & { link: string }
): string => {
  const loaded = `Load ${browsed.url} in your browser tool to open ${browsed.link}. It opens in that browser until ${ahead(browsed.expiresAt)} (15 minutes) or this session ends; call again for a fresh one.`;
  const directions = browsed.directions
    ?.map((one) => `${one.name}: ${one.url}`)
    .join("; ");
  return directions
    ? `${loaded} It opens on the first direction; once it has loaded, each direction opens in that browser at its own address. ${directions}.`
    : loaded;
};

/** `artifact_promote`. */
export const artifactPromotedWords = (promoted: Promoted): string =>
  `Committed to ${promoted.path} in the project's folder (commit ${shortSha(promoted.commit)}).`;

/** `artifact_delete`: what the panel shows now. */
export const artifactRemovedWords = (removed: Removed): string => {
  const what = `Removed ${quote(removed.removed.name)} (${removed.removed.kind}).`;
  return removed.showing
    ? `${what} Your panel shows ${named(removed.showing)} now.`
    : `${what} Your panel shows nothing now.`;
};

/** One pin's thread, oldest first, each entry a line. */
const threadLines = (thread: ThreadEntry[], now: number): string[] =>
  thread.map((entry) => {
    const who = entry.by === "agent" ? "you" : "the person";
    const attached = entry.attachments?.length
      ? ` (attached ${listed(entry.attachments.map((one) => one.name))})`
      : "";
    const files = entry.files?.length
      ? ` (changed ${listed(entry.files)})`
      : "";
    const unsent =
      entry.by === "person" && !entry.sentAt ? ", not sent yet" : "";
    return `  - ${who}, ${ago(entry.at, now)}${unsent}: ${entry.text.trim() ? verbatim(entry.text) : "no words"}${attached}${files}`;
  });

/** A whole id in a line of words. */
const WHOLE_ID = /[0-9a-f]{8}-[0-9a-f-]{27}/u;

/** Whether a pin is open or resolved, in words. */
const pinState = (pin: Pin, now: number): string => {
  if (pin.resolvedAt) {
    return `resolved ${ago(pin.resolvedAt, now)}`;
  }
  return pin.movedAt
    ? "open, its element gone from the page since a revision"
    : "open";
};

/** One pin: what it stands on, its state, its thread. */
const pinLines = (
  pin: Pin & {
    inkBox?: { h: number; w: number; x: number; y: number };
    link: string;
  },
  directions: readonly CanvasDirection[] | undefined,
  now: number
): string[] => {
  const [heading, ...facts] = pinStandsOn(pin, undefined, directions);
  return [
    heading ?? `## ${pin.number}.`,
    ...facts.map((fact) =>
      fact.startsWith("- Inside the artifact ")
        ? fact.replace(WHOLE_ID, (id) => shortId(id))
        : fact
    ),
    ...(pin.inkBox
      ? [
          `- Ink: ${Math.round(pin.inkBox.w)} × ${Math.round(pin.inkBox.h)} px at ${Math.round(pin.inkBox.x)}, ${Math.round(pin.inkBox.y)} in the page`,
        ]
      : []),
    `- ${pin.link}: ${pinState(pin, now)}, left ${ago(pin.at, now)}; its handle ${shortId(pin.id)}`,
    ...threadLines(pin.thread, now),
  ];
};

/** `comment_read`: each artifact's pins, what each stands on, and its thread. */
export const commentReadWords = (
  read: CommentRead,
  asked: { filter?: "open" | "resolved" | "all" }
): string => {
  const now = Date.now();
  const filter = asked.filter ?? "open";
  if (read.artifacts.length === 0) {
    return `No ${filter === "all" ? "" : `${filter} `}pins. New ones reach you by themselves. Read at ${read.at}: since takes it.`;
  }
  return lines(
    read.artifacts.flatMap((artifact) => [
      `# ${artifact.link} (${artifact.kind}): ${count(artifact.pins.length, filter === "all" ? "pin" : `${filter} pin`)}${artifact.address.endsWith(`/${artifact.id}`) ? "" : `, marked at ${artifact.address}`}`,
      ...artifact.pins.flatMap((pin) =>
        pinLines(pin, artifact.directions, now)
      ),
    ]),
    "comment_reply and comment_resolve take a pin's handle; name a pin to the person by its link.",
    `Read at ${read.at}: since takes it, for only what is newer. New pins reach you by themselves.`
  );
};

/** `comment_reply`. */
export const commentRepliedWords = (replied: CommentReplied): string =>
  `Answered ${replied.link} in its thread, where they read it${replied.entry.files?.length ? `, naming ${listed(replied.entry.files)}` : ""}. Name the pin to the person by that link.${replied.asked ? ` Its question: ${replied.asked}` : ""}`;

/** `artifact_ask`: where the question stands, and how its answer reaches the session. */
export const artifactAskedWords = (asked: { words: string }): string =>
  asked.words;

/** `comment_resolve`. */
export const commentResolvedWords = (resolved: CommentResolved): string =>
  `Resolved ${resolved.link}. The person can reopen it.`;

/** The unlanded work on a component, a line per folder that holds some, and what could not be read for it; nothing where no one has any. */
const unlandedLines = ({ unread, work }: UnlandedOn): string[] => {
  const now = Date.now();
  return [
    ...work.map(
      ({ changedAt, commits, held, session, uncommitted }) =>
        `  Unlanded work: ${session} has ${[
          commits > 0 ? count(commits, "commit") : "",
          uncommitted ? "uncommitted changes" : "",
        ]
          .filter(Boolean)
          .join(
            " and "
          )} on it${changedAt ? `, last changed ${ago(changedAt, now)}` : ""}${held ? "; its work ended and is held" : ""}.`
    ),
    ...(unread.length > 0
      ? [`  Unlanded work not read: ${listed(unread)}.`]
      : []),
  ];
};

/** `design_map`: the library as an index by folder, each component's card when detailed, one component's with its props. */
export const designMapWords = (map: DesignMapSaid): string => {
  type Card = DesignMap["components"][number];
  const linkWords = (links: Card["madeOf"]) =>
    typeof links === "number"
      ? String(links)
      : listed(
          links.map(
            (link) =>
              `${link.name}${link.at ? ` (${link.at})` : ` (${link.file})`}`
          )
        ) || "none";
  const roots = listed(
    map.roots
      .filter((root) => map.total === 0 || root.components > 0)
      .map(
        (root) =>
          `${count(root.components, "component")} in ${root.dir} (${root.toolchain})`
      )
  );
  const head =
    map.total === 0
      ? `No components under ${map.dir}: ${roots}.`
      : `${count(map.total, "component")} under ${map.dir}: ${roots}.`;
  const detailed = map.components.some((card) => Array.isArray(card.madeOf));
  // Concise: names by folder, each with its uses and states where it has any.
  const byFolder = new Map<string, string[]>();
  for (const card of map.components) {
    const at = card.file.lastIndexOf("/");
    const folder = at === -1 ? "." : card.file.slice(0, at);
    const notes = [
      typeof card.usedIn === "number" && card.usedIn > 0
        ? count(card.usedIn, "use")
        : "",
      card.states > 0 ? count(card.states, "state") : "",
    ].filter(Boolean);
    byFolder.set(folder, [
      ...(byFolder.get(folder) ?? []),
      `${card.name}${notes.length ? ` (${notes.join(", ")})` : ""}`,
    ]);
  }
  const propWords = (prop: NonNullable<Card["props"]>[number]) =>
    `  - ${prop.name}${prop.required ? "" : "?"}${prop.type.raw ? `: ${prop.type.raw}` : ""}${prop.options?.length && !prop.type.raw.includes('"') ? ` (${prop.options.map((one) => JSON.stringify(one)).join(" | ")})` : ""}${prop.defaultValue === null ? "" : ` = ${prop.defaultValue}`}${prop.description ? `. ${prop.description}` : ""}`;
  const cards = map.components.map((card) =>
    lines(
      `- ${card.name} (${card.file}): ${count(card.states, "state")}; made of ${linkWords(card.madeOf)}; used in ${linkWords(card.usedIn)}${card.statesFiles?.length ? `; states files ${listed(card.statesFiles)}` : ""}${card.stories?.length ? `; stories ${listed(card.stories.map((story) => story.name))}` : ""}${card.moves?.length ? `; moves ${listed(card.moves.map((move) => `${move.from} to ${move.to}`))}` : ""}`,
      card.props &&
        (card.props.length > 0 ? "  Props:" : "  Props: none declared."),
      ...(card.props ?? []).map(propWords),
      card.propsNote && `  ${card.propsNote}`
    )
  );
  return lines(
    head,
    ...(detailed
      ? [...cards, ...(map.unlanded ? unlandedLines(map.unlanded) : [])]
      : [...byFolder].map(
          ([folder, names]) => `- ${folder}: ${names.join(", ")}`
        )),
    map.has_more
      ? `${map.steer ?? "More past this page."} Next page: cursor ${map.next_cursor}.`
      : map.total > 0 &&
          !detailed &&
          "Mount these; pass component (its file) for one's props, stories and call sites."
  );
};

/** `settle`: the card, the option it holds now, and who settled it. */
/** `question_close`: the question by its link, and what it means for the person. */
export const questionClosedWords = (answer: QuestionClosed): string =>
  answer.as === "taken"
    ? `${answer.link} is taken: it asks the person nothing more, and open_items lists it again only if he answers it anew.`
    : `${answer.link} is withdrawn: it asks the person nothing more.`;

/** `record_pick`: the card, the options it holds now, and the person's words they came from. */
export const citedWords = (answer: Cited): string =>
  `${answer.card} now holds ${answer.options.map((option) => option.label).join(", ")}. ${recordedFromLead(answer.from)} ${verbatim(answer.from.quote)}. The card shows his words; its waits settle now, and he can pick again.`;

export const settledWords = (answer: Settled): string =>
  `${answer.card} now holds ${answer.option.label}. ${decidedByLine(answer.settled)}. Its waits settle now; the person can pick again.`;
