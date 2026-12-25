/**
 * What the artifact routes do beyond one service call, as a function: the
 * routes answer through them, and a session's artifact tools call them
 * directly (the tools' own checks of what they pass are {@link artifactTools}).
 */

import { INTERACTIONS, type StoryOp } from "@cawco/core/stage";
import type { MeasureAsk } from "@cawco/core/stage-measure";
import type { TuneKeep } from "@cawco/core/stage-tune";
import { ElysiaStatus, problem, t } from "elysia";
import type { Operation } from "rfc6902";
import type { Static, TSchema } from "typebox";
import Value from "typebox/value";
import { z } from "zod";
import {
  askBody,
  citeBody,
  closeQuestionBody,
  commentsFields,
  componentBody,
  createBody,
  pickBody,
  readFields,
  replyBody,
  resolveBody,
  SHAPES,
  settleBody,
  statementsBody,
  titleBody,
  updateBody,
} from "./bodies";
import type { StateAsk } from "./component";
import { COMPONENT_EXAMPLE } from "./component";
import type { Artifacts } from "./service";
import type {
  CanvasChange,
  PageChange,
  SheetChange,
  SkeletonElement,
} from "./shapes";
import {
  type ElementAskInput,
  isStateStory,
  measureAsk,
  partAsk,
  stripAsk,
} from "./tools";

/** A read's frame, from its JSON; refused with the shape when it is none. */
const STATE_ASK = z.object({
  direction: z.string().min(1).optional(),
  interaction: z.enum(INTERACTIONS).optional(),
  part: partAsk.optional(),
  reducedMotion: z.boolean().optional(),
  scheme: z.enum(["light", "dark"]).optional(),
  story: z.string().refine(isStateStory),
  strip: stripAsk.optional(),
  width: z.number().positive().optional(),
});
/** A preview's or a page's state: the query or hash its own link for that state adds. */
const STATE_LINK = /^[?#]\S+$/u;
/** A read's `state`, from its JSON: a component's frame, or a preview's or a page's state link; refused with the shape when it is neither. */
const stateOf = (text: string) => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  if (typeof value === "string" && STATE_LINK.test(value)) {
    const link: { link: string } = { link: value };
    return link;
  }
  const read = STATE_ASK.safeParse(value);
  if (!read.success) {
    return problem(400, {
      code: "artifact-read-state-shape",
      detail: SHAPES.read,
    });
  }
  const state: { state: StateAsk } = { state: read.data };
  return state;
};

/** The one change a sheet's write names. */
export const sheetChangeOf = (body: {
  args?: Extract<SheetChange, { args: unknown }>["args"];
  story?: StoryOp;
  tune?: TuneKeep;
}) => {
  const named = [body.args, body.story, body.tune].filter(
    (one) => one !== undefined
  ).length;
  if (named === 1 && body.args !== undefined) {
    const args: SheetChange = { args: body.args };
    return args;
  }
  if (named === 1 && body.story !== undefined) {
    const story: SheetChange = { story: body.story };
    return story;
  }
  if (named === 1 && body.tune !== undefined) {
    const tune: SheetChange = { tune: body.tune };
    return tune;
  }
  return problem(400, {
    code: "artifact-sheet-change-one",
    detail: "A sheet takes exactly one of args, story or tune.",
  });
};

/** The one change an update names (a decision page's statements and a design graph each have their own route): a page's html or patch, a canvas's elements, delete or mermaid. */
const changeOf = (body: {
  delete?: string[];
  dir?: string;
  elements?: SkeletonElement[];
  html?: string;
  mermaid?: string;
  patch?: Operation[];
}) => {
  const named = (
    ["html", "patch", "elements", "delete", "mermaid", "dir"] as const
  ).filter((key) => body[key] !== undefined);
  if (named.length !== 1) {
    return problem(400, {
      code: "artifact-update-change-one",
      detail:
        "Pass exactly one of html or patch (a page), elements, delete or mermaid (a canvas), or dir (a folder preview); a decision page's statements, an ask, and a component's args, story, edges, group, dials or directions go through their own routes.",
    });
  }
  return body.dir === undefined ? oneChange(body) : { dir: body.dir };
};

/** The change a body naming exactly one ({@link changeOf}) names. */
const oneChange = (body: {
  delete?: string[];
  elements?: SkeletonElement[];
  html?: string;
  mermaid?: string;
  patch?: Operation[];
}): Exclude<PageChange, { statements: string }> | CanvasChange => {
  if (body.html !== undefined) {
    return { html: body.html };
  }
  if (body.patch !== undefined) {
    return { patch: body.patch };
  }
  if (body.elements !== undefined) {
    return { elements: body.elements };
  }
  return body.delete === undefined
    ? { mermaid: body.mermaid ?? "" }
    : { delete: body.delete };
};

/** An artifact's read as its route asks it (`artifact_read`): its state's JSON read first, refused with the read's shape when it is none. */
/** A read's `measure`, from its JSON; refused with the shape when it is none. */
const measureOf = (text: string) => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  const read = measureAsk.safeParse(value);
  if (!read.success) {
    return problem(400, {
      code: "artifact-read-state-shape",
      detail: SHAPES.read,
    });
  }
  const measure: MeasureAsk = read.data;
  return measure;
};

export const readAsked = async (
  artifacts: Artifacts,
  instanceId: string,
  id: string,
  query: {
    detail?: "summary" | "story";
    layout?: boolean;
    measure?: string;
    png?: boolean;
    render?: boolean;
    save?: string;
    since?: number;
    state?: string;
    story?: string;
    verify?: boolean;
    width?: number;
  },
  /** Its asker's: what the read draws on a machine is let go once it aborts. */
  signal: AbortSignal
) => {
  const state = query.state ? stateOf(query.state) : undefined;
  if (state instanceof ElysiaStatus) {
    return state;
  }
  const measure = query.measure ? measureOf(query.measure) : undefined;
  if (measure instanceof ElysiaStatus) {
    return measure;
  }
  return await artifacts.read(
    instanceId,
    id,
    query.since,
    query.png === true,
    {
      ...(measure ? { measure } : {}),
      ...(query.detail ? { detail: query.detail } : {}),
      ...(query.story ? { story: query.story } : {}),
      ...(state ?? {}),
      ...(query.save ? { save: query.save } : {}),
      ...(query.render ? { render: true } : {}),
      ...(query.layout ? { layout: true } : {}),
      ...(query.verify ? { verify: true } : {}),
      ...(query.width === undefined ? {} : { width: query.width }),
    },
    signal
  );
};

/** A create, as `POST /api/instances/:id/artifacts` answers it. */
export const createArtifact = async (
  artifacts: Artifacts,
  instanceId: string,
  body: Static<typeof createBody>
) => {
  const { kind } = body;
  if (kind === "sheet") {
    return problem(400, {
      code: "artifact-kind-sheet",
      detail: `A sheet is a design graph now: kind "component", with does and ask, its file the live story the person operates and the states the judgement needs, its dials tuning values and replay. Example: ${COMPONENT_EXAMPLE}.`,
    });
  }
  if (body.draft && kind !== "canvas") {
    return problem(400, {
      code: "artifact-draft-not-canvas",
      detail: "Only a canvas is a draft.",
    });
  }
  return await artifacts.create(instanceId, { ...body, kind });
};

/** A page's, a canvas's or a folder preview's update, as `PATCH /api/instances/:id/artifacts/:artifact` answers it. */
export const updateArtifact = async (
  artifacts: Artifacts,
  instanceId: string,
  artifact: string,
  body: Static<typeof updateBody>
) => {
  const change = changeOf(body);
  if (change instanceof ElysiaStatus) {
    return change;
  }
  return "dir" in change
    ? await artifacts.folderUpdate(instanceId, artifact, change.dir)
    : await artifacts.update(instanceId, artifact, change);
};

/** A design graph's change by its session, as `PATCH …/:artifact/component` answers it. */
export const updateComponent = async (
  artifacts: Artifacts,
  instanceId: string,
  artifact: string,
  body: Static<typeof componentBody>
) => {
  const {
    edges,
    group,
    dials,
    directions,
    args,
    story,
    html,
    dir,
    content,
    pick,
  } = body;
  // A design folder's pages, changed in place, the canvas's own spec beside them.
  if (
    html !== undefined ||
    dir !== undefined ||
    directions?.some((one) => one.html !== undefined || one.dir !== undefined)
  ) {
    if (args !== undefined || story !== undefined) {
      return problem(400, {
        code: "artifact-component-change-mixed",
        detail:
          "html, dir and directions change a design folder's pages: a states file's args and story are a live story's.",
      });
    }
    return await artifacts.designUpdate(instanceId, artifact, {
      content,
      edges,
      group,
      dials,
      directions,
      html,
      dir,
      pick,
    });
  }
  if (content !== undefined) {
    return problem(400, {
      code: "artifact-component-change-mixed",
      detail:
        "content marks a design folder as it is written: send it with the design's html, dir or directions.",
    });
  }
  const canvas = [edges, group, dials, directions].some(
    (one) => one !== undefined
  );
  if (canvas && (args !== undefined || story !== undefined)) {
    return problem(400, {
      code: "artifact-component-change-mixed",
      detail:
        "edges, group, dials and directions change the canvas itself: send them apart from a states file's args or story.",
    });
  }
  if (canvas) {
    return await artifacts.canvasUpdate(instanceId, artifact, {
      edges,
      group,
      dials,
      directions: directions?.map((one) => ({
        file: one.file,
        name: one.name,
        line: one.line,
        answer: one.answer,
        args: one.args,
        ...(one.recommended ? { recommended: true } : {}),
      })),
      pick,
    });
  }
  const change = sheetChangeOf({ args, story });
  if (change instanceof ElysiaStatus) {
    return change;
  }
  // A Tune keep is the person's alone: this call names none.
  return "tune" in change
    ? problem(400, {
        code: "artifact-sheet-change-one",
        detail: "A sheet takes exactly one of args or story.",
      })
    : await artifacts.sheetUpdate(instanceId, artifact, change);
};

/**
 * What a session's artifact tools call, for the session `instanceId`: each
 * the same function its route calls, after the check of what the tool hands
 * it against the shape that route's body or query takes (bodies.ts), so a
 * call is held to the route's bounds whichever door it comes by. A call that
 * does not fit is refused as the route refused it, with the tool's shape.
 */
export const artifactTools = (
  artifacts: Artifacts,
  instanceId: string,
  /** Its call's: aborts once its asker lets it go, and what it reads of a machine is let go with it. */
  signal: AbortSignal
) => {
  /** `asked` as `schema` takes it, or the refusal with `shape`. */
  const shaped = <S extends TSchema>(
    schema: S,
    shape: string,
    asked: unknown
  ) =>
    Value.Check(schema, asked)
      ? asked
      : problem(422, { code: "artifact-shape", detail: shape });
  return {
    status: (page: { cursor?: string; waitingOnly: boolean }) =>
      Promise.resolve(artifacts.status(instanceId, page)),
    /** Its newest artifact's id, or the problem. */
    newest: () => {
      const listed = artifacts.list(instanceId);
      return listed instanceof ElysiaStatus ? listed : listed[0]?.id;
    },
    create: async (input: unknown) => {
      const body = shaped(createBody, SHAPES.create, input);
      return body instanceof ElysiaStatus
        ? body
        : await createArtifact(artifacts, instanceId, body);
    },
    read: async (id: string, query: Parameters<typeof readAsked>[3]) => {
      const fits = shaped(readFields, SHAPES.read, {
        story: query.story,
        state: query.state,
        save: query.save,
      });
      return fits instanceof ElysiaStatus
        ? fits
        : await readAsked(artifacts, instanceId, id, query, signal);
    },
    update: async (id: string, change: unknown) => {
      const body = shaped(updateBody, SHAPES.update, change);
      return body instanceof ElysiaStatus
        ? body
        : await updateArtifact(artifacts, instanceId, id, body);
    },
    /** Whether `id` is a design folder, whose html goes by the component route. */
    isDesign: (id: string) => artifacts.isDesign(instanceId, id),
    updateComponent: async (id: string, change: unknown) => {
      const body = shaped(componentBody, SHAPES.update, change);
      return body instanceof ElysiaStatus
        ? body
        : await updateComponent(artifacts, instanceId, id, body);
    },
    askUpdate: (id: string, ask: string) => {
      const body = shaped(askBody, SHAPES.update, { ask });
      return Promise.resolve(
        body instanceof ElysiaStatus
          ? body
          : artifacts.askUpdate(instanceId, id, body.ask)
      );
    },
    titleUpdate: (id: string, title: string) => {
      const body = shaped(titleBody, SHAPES.update, { title });
      return Promise.resolve(
        body instanceof ElysiaStatus
          ? body
          : artifacts.titleUpdate(instanceId, id, body.title)
      );
    },
    pickUpdate: (id: string, pick: unknown) => {
      const body = shaped(pickBody, SHAPES.update, { pick });
      return Promise.resolve(
        body instanceof ElysiaStatus
          ? body
          : artifacts.pickUpdate(instanceId, id, body.pick)
      );
    },
    revise: async (id: string, statements: string) => {
      const body = shaped(statementsBody, SHAPES.update, { statements });
      return body instanceof ElysiaStatus
        ? body
        : await artifacts.revise(instanceId, id, body.statements);
    },
    settle: async (page: string, picked: unknown) => {
      const body = shaped(settleBody, SHAPES.update, picked);
      return body instanceof ElysiaStatus
        ? body
        : await artifacts.settle(instanceId, page, body);
    },
    cite: (page: string, picked: unknown) => {
      const body = shaped(citeBody, SHAPES.update, picked);
      return Promise.resolve(
        body instanceof ElysiaStatus
          ? body
          : artifacts.cite(instanceId, page, body)
      );
    },
    closeQuestion: (closing: unknown) => {
      const body = shaped(closeQuestionBody, SHAPES.update, closing);
      return Promise.resolve(
        body instanceof ElysiaStatus
          ? body
          : artifacts.closeQuestion(instanceId, body)
      );
    },
    designMap: (
      ask: Parameters<Artifacts["designMap"]>[1],
      at: string | undefined
    ) => artifacts.designMap(instanceId, ask, at),
    show: (id: string) =>
      artifacts.show(instanceId, id, "agent", { top: true }),
    browse: (id: string) => artifacts.browse(instanceId, id),
    promote: (id: string) => artifacts.promote(instanceId, id),
    remove: (id: string) => artifacts.remove(instanceId, id, "agent"),
    commentRead: (asked: {
      artifact?: string;
      filter: "open" | "resolved" | "all";
      since?: string;
    }) => {
      const fits = shaped(t.Object(commentsFields), SHAPES.read, asked);
      return Promise.resolve(
        fits instanceof ElysiaStatus
          ? fits
          : artifacts.commentRead(instanceId, {
              ...asked,
              // The session reads them itself: what it reads counts as heard.
              bySession: true,
            })
      );
    },
    elementAsk: (asked: ElementAskInput) =>
      Promise.resolve(artifacts.elementAsk(instanceId, asked)),
    commentReply: (pin: string, reply: unknown) => {
      const body = shaped(replyBody, SHAPES.update, reply);
      return Promise.resolve(
        body instanceof ElysiaStatus
          ? body
          : artifacts.commentReply(instanceId, pin, body)
      );
    },
    commentResolve: (pin: string, resolve: unknown) => {
      const body = shaped(resolveBody, SHAPES.update, resolve);
      return Promise.resolve(
        body instanceof ElysiaStatus
          ? body
          : artifacts.commentResolve(instanceId, pin, body.text)
      );
    },
  };
};
