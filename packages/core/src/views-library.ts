/**
 * CawCo's component library for custom views (Projects spec §5.2), in
 * OpenUI Lang's terms (`@openuidev/lang-core`, MIT): every component a view
 * may name, its props as Zod schemas, and the view tools a view's `Query()`
 * reads, each with its input and output schema. The dashboard builds the
 * library with its Svelte components as renderers ({@link viewLibrary}); the
 * build script (`scripts/openui-views.ts`) builds it with none and writes
 * the parser's schema and the system prompt into `views-spec.json`, which
 * the hub parses drafts with and gives Caw.
 *
 * A view cannot run code or reach the network: the library has no action,
 * input, link or image, there are no mutations, and the tools are the hub's
 * routes alone. An agent's block (tsk-330) adds the media (pictures, clips,
 * sounds, a slideshow, a page or a design artifact framed live), each from a
 * file or an artifact the hub serves, never a web address, and a Pick: a
 * question the person answers by a press, which the hub asks as the
 * session's own (tsk-599).
 */
import {
  createLibrary,
  type DefinedComponent,
  defineComponent,
  type Library,
  type PromptOptions,
  type ToolSpec,
  tagSchemaId,
} from "@openuidev/lang-core";
import { z } from "zod";
import { QUESTION_KINDS } from "./ask-card";
import { INLINE_BLOCK_LANG } from "./inline-blocks";
import { ROUTINE_TARGETS } from "./routine-kinds";
import {
  STAGE_KINDS,
  type StageKind,
  VIEW_TEXT_ROLES,
  VIEW_TONES,
  type ViewEventsInput,
  type ViewEventsOutput,
  type ViewRoutinesInput,
  type ViewRoutinesOutput,
  type ViewSpendInput,
  type ViewSpendOutput,
  type ViewStagesOutput,
  type ViewTask,
  type ViewTasksInput,
  type ViewTasksOutput,
  type ViewToolName,
} from "./views";

// --- the data a view reads ---------------------------------------------------

const kind = z.enum(STAGE_KINDS);

/** One task, as the `tasks` tool answers it. */
const task: z.ZodType<ViewTask> = z.object({
  id: z.string().describe('Its id, like "tsk-12".'),
  number: z.number(),
  title: z.string(),
  stage: z.string().describe("The stage it is in, by name."),
  kind: kind.nullable().describe("Its stage's kind."),
  type: z
    .string()
    .nullable()
    .describe("The delegate type assigned to it, by name."),
  labels: z.array(z.string()),
  rank: z.string().nullable(),
  needsYou: z.boolean().describe("It waits for the person."),
  liveAttempt: z.boolean().describe("An attempt at it is running now."),
  waits: z
    .array(
      z.object({
        label: z.string(),
        settled: z.boolean(),
        state: z.string(),
      })
    )
    .describe(
      "What it waits on, unsettled first: a task, a decision card, a pin, a pull request, a run or a session, each by its name, with where it stands."
    ),
  todos: z.object({ done: z.number(), total: z.number() }),
  fields: z
    .record(z.string(), z.string())
    .describe("Front matter fields its file carries beyond a task's own."),
  dates: z
    .record(z.string(), z.number())
    .describe(
      "Its dates, ms epoch: createdAt, updatedAt; startedAt, completedAt, droppedAt once they happen; attemptStartedAt, attemptEndedAt of its newest attempt; and each date field its file carries, by the field's name."
    ),
});
tagSchemaId(task, "Task");

const stage = z.object({
  name: z.string(),
  kind,
  count: z.number().describe("Tasks in it now."),
});
tagSchemaId(stage, "Stage");

/** A figure per stage kind, in {@link STAGE_KINDS}' order. */
const byKind = z.object({
  todo: z.number(),
  active: z.number(),
  waiting: z.number(),
  you: z.number(),
  done: z.number(),
  dropped: z.number(),
} satisfies Record<StageKind, z.ZodNumber>);

const run = z.object({
  slot: z
    .string()
    .describe(
      '"test", "by-hand", "event", or its scheduled time in the routine\'s zone, like "09:00".'
    ),
  state: z
    .string()
    .describe("starting, running, queued, skipped, done or failed."),
  outcome: z
    .string()
    .nullable()
    .describe(
      "delivered, silent or failed; null while it runs or when it was skipped."
    ),
  reason: z.string().nullable(),
  startedAt: z.number(),
  endedAt: z.number().nullable(),
  usd: z.number().nullable(),
});

const routine = z.object({
  id: z.string(),
  name: z.string(),
  target: z.enum(ROUTINE_TARGETS),
  delegateType: z.string().nullable(),
  enabled: z.boolean(),
  cron: z.string(),
  timeZone: z.string(),
  nextSlot: z.number(),
  nextRuns: z
    .array(z.number())
    .describe(
      "Its runs ahead, as the hub's scheduler will start them: the next week's, epoch ms."
    ),
  nextRunsCut: z
    .boolean()
    .describe(
      "The runs ahead stop before the week's end: the scheduler starts more than they tell."
    ),
  lastSlot: z.number().nullable(),
  runs: z.array(run).describe("Its newest runs, newest first."),
});

const event = z.object({
  id: z.string(),
  source: z.string().describe('Where it came from: "github", a connection.'),
  kind: z.string().describe('Like "issues.opened".'),
  receivedAt: z.number(),
  routedTo: z
    .string()
    .nullable()
    .describe(
      'The routine a route sent it to, by name; "Caw" for the project\'s conversation.'
    ),
  handledAt: z.number().nullable(),
});

/** Each view tool: what it is for, what it takes and what it answers. */
const TOOLS = {
  tasks: {
    description:
      "The project's tasks, in rank order, each with its stage, kind, delegate type, labels and dates. Every filter is optional.",
    input: z.strictObject({
      stage: z.string().optional().describe("Only tasks in this stage."),
      kind: kind.optional().describe("Only tasks in stages of this kind."),
      label: z.string().optional().describe("Only tasks with this label."),
    }) satisfies z.ZodType<ViewTasksInput>,
    output: z.object({
      rows: z.array(task),
    }) satisfies z.ZodType<ViewTasksOutput>,
  },
  stages: {
    description:
      "The project's stages in order, each with how many tasks are in it now, and the counts by kind.",
    input: z.strictObject({}),
    output: z.object({
      project: z.object({ id: z.string(), name: z.string() }),
      stages: z.array(stage),
      byKind,
      total: z.number(),
    }) satisfies z.ZodType<ViewStagesOutput>,
  },
  routines: {
    description:
      "The project's routines, each with its schedule and its newest runs: when, how each ended, what it spent.",
    input: z.strictObject({
      runs: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("How many of each routine's newest runs; 5 when left out."),
    }) satisfies z.ZodType<ViewRoutinesInput>,
    output: z.object({
      rows: z.array(routine),
    }) satisfies z.ZodType<ViewRoutinesOutput>,
  },
  spend: {
    description:
      "What the project's delegated work spent over the last `days`, in dollars: per routine, and per delegate type.",
    input: z.strictObject({
      days: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("How many days back from now; 30 when left out."),
    }) satisfies z.ZodType<ViewSpendInput>,
    output: z.object({
      since: z.number(),
      until: z.number(),
      byRoutine: z.array(
        z.object({
          routineId: z.string(),
          name: z.string(),
          usd: z.number(),
          runs: z.number(),
        })
      ),
      byType: z.array(
        z.object({
          type: z.string().nullable(),
          usd: z.number(),
          items: z.number(),
        })
      ),
    }) satisfies z.ZodType<ViewSpendOutput>,
  },
  events: {
    description:
      "The newest inbound events from outside (GitHub, polled connections), newest first, and which routine took each.",
    input: z.strictObject({
      limit: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("How many; 20 when left out."),
    }) satisfies z.ZodType<ViewEventsInput>,
    output: z.object({
      rows: z.array(event),
    }) satisfies z.ZodType<ViewEventsOutput>,
  },
} satisfies Record<
  ViewToolName,
  { description: string; input: z.ZodType; output: z.ZodType }
>;

/**
 * A view tool's input schema, strict: the one schema every door holds a
 * call to (the draft check, the hub's route, `view_query`), so a key the
 * tool doesn't take is refused at each, never stripped at one.
 */
export const viewToolInput = <T extends ViewToolName>(
  name: T
): (typeof TOOLS)[T]["input"] => TOOLS[name].input;

/**
 * What is wrong with a `Query(name, args)` as a view writes it: `keys`, every
 * key it gives, and `values`, those whose values are literal (one given by an
 * expression is read only when the view draws). The keys the tool doesn't
 * take, and each literal value its schema refuses, with the schema's words.
 */
export const viewToolArgsFaults = (
  name: ViewToolName,
  keys: readonly string[],
  values: Readonly<Record<string, unknown>>
): { unknown: string[]; wrong: { field: string; reason: string }[] } => {
  const shape: Record<string, z.ZodType> = TOOLS[name].input.shape;
  return {
    unknown: keys.filter((key) => !Object.hasOwn(shape, key)),
    wrong: Object.entries(values).flatMap(([field, value]) => {
      const parsed = Object.hasOwn(shape, field)
        ? shape[field]?.safeParse(value)
        : undefined;
      return parsed && !parsed.success
        ? [
            {
              field,
              reason: parsed.error.issues.map((one) => one.message).join("; "),
            },
          ]
        : [];
    }),
  };
};

/** The view tools as OpenUI's prompt lists them: name, description, input and output as JSON Schema. */
export const viewToolSpecs = (): ToolSpec[] =>
  Object.entries(TOOLS).map(([name, spec]) => ({
    name,
    description: spec.description,
    inputSchema: z.toJSONSchema(spec.input),
    outputSchema: z.toJSONSchema(spec.output, { unrepresentable: "any" }),
    annotations: { readOnlyHint: true },
  }));

// --- the components ----------------------------------------------------------

const tone = z.enum(VIEW_TONES);
const fields = z
  .array(z.string())
  .describe(
    'Which of each task\'s values to show under it, as paths inside a task: "type", "labels", "kind", "dates.updatedAt", "fields.due".'
  );

/** Every component a view may name, in the order the prompt lists them. */
export const VIEW_COMPONENTS = [
  "Column",
  "Row",
  "Text",
  "Badge",
  "StatTile",
  "Table",
  "Diagram",
  "Board",
  "StageColumn",
  "TaskCard",
  "TaskTable",
  "Calendar",
] as const;
export type ViewComponentName = (typeof VIEW_COMPONENTS)[number];

/**
 * The components only a block draws: what an agent shows from its files
 * (a picture, a clip, a sound), a slideshow of any of them, and an HTML page
 * artifact of its conversation, live. A view reads the project's data
 * alone, so it names none of them ({@link viewLibrary}).
 */
const MEDIA_COMPONENTS = [
  "Image",
  "Video",
  "Audio",
  "Slides",
  "Preview",
] as const;
type MediaComponentName = (typeof MEDIA_COMPONENTS)[number];

/**
 * A block's question to the person (tsk-599): a Pick and its Options, each
 * option under what shows it. The hub asks it as the session's question
 * (hub block-picks.ts), so its answer is an ask's answer. A view takes no
 * input, so it names neither.
 */
const PICK_COMPONENTS = ["Pick", "Option"] as const;
type PickComponentName = (typeof PICK_COMPONENTS)[number];

/** Every component either library defines. */
type AnyComponentName =
  ViewComponentName | MediaComponentName | PickComponentName;

/**
 * The components an agent's block (an `openui` fence in its reply, tsk-330)
 * may name: the view library's that draw what the program holds, the
 * media, and a Pick with its Options. The ones that draw a project's tasks read them through a Query,
 * which a block has none of, so they are left out ({@link blockLibrary}).
 */
export const BLOCK_COMPONENTS = [
  "Column",
  "Row",
  "Text",
  "Badge",
  "StatTile",
  "Table",
  "Diagram",
  ...MEDIA_COMPONENTS,
  ...PICK_COMPONENTS,
] as const satisfies readonly AnyComponentName[];
export type BlockComponentName = (typeof BLOCK_COMPONENTS)[number];

/** How wide a block's Diagram, picture, clip or page draws, as its agent picks (block-size.ts, tokens `c-diagram-*`): a glance, the reply's measure, the turn's width. */
export const DIAGRAM_SIZES = ["small", "medium", "full"] as const;
export type DiagramSize = (typeof DIAGRAM_SIZES)[number];

/** The Mermaid types Pele draws as charts (pele.run), as the block prompt names them. */
const PELE_CHARTS =
  "xychart-beta (bar and line), pie, quadrantChart, radar-beta, sankey-beta, treemap-beta, venn-beta, gantt, timeline";

/** The component a view's `root` is. */
export const VIEW_ROOT: ViewComponentName = "Column";

/** A size, as each sized block component takes it. */
const sizeOf = (thing: string) =>
  z
    .enum(DIAGRAM_SIZES)
    .optional()
    .describe(
      `Its width on a desk: "small" about 400px, "medium" the reply's text column, "full" the turn's width. Left out, ${thing}.`
    );

/** A file a block's Image, Video or Audio names (core inline-blocks.ts `blockFile`), with the kinds it reads. */
const fileOf = (kinds: string) =>
  z
    .string()
    .describe(
      `An absolute path on your machine ("/home/me/shots/after.png"), or a path in the project's folder ("assets/4a0d95d4/after.png"); ${kinds}. Never a web address.`
    );

/**
 * The library of the components `names` gives, over `renderers`, one per
 * component, by name: the dashboard's Svelte components, or nothing
 * (`null`) where only the schema and the prompt are read. Each prop's
 * schema is the props its renderer takes; a Row's, Column's or Slides'
 * child is any component the library keeps, and no other.
 */
const libraryOf = <C, N extends AnyComponentName>(
  names: readonly N[],
  renderers: Record<N, C>
): Required<Library<C>> => {
  const named = new Set<string>(names);
  const kept = <T extends { name: string }>(all: T[]): T[] =>
    all.filter((one) => named.has(one.name));
  /** The kept components, each with its renderer. */
  const drawn = (
    all: DefinedComponent<z.ZodObject, null>[]
  ): DefinedComponent<z.ZodObject, C>[] =>
    all.flatMap((one) => {
      const name = names.find((each) => each === one.name);
      return name === undefined ? [] : [{ ...one, component: renderers[name] }];
    });
  const define = <T extends z.ZodObject>(
    name: AnyComponentName,
    description: string,
    props: T
  ) =>
    defineComponent({
      name,
      description,
      props,
      component: null,
    });

  const Text = define(
    "Text",
    "Words, in one of the house text roles. Plain text: no links, images or markup.",
    z.object({
      text: z.string(),
      variant: z
        .enum(VIEW_TEXT_ROLES)
        .optional()
        .describe('"body" when left out.'),
    })
  );
  const Badge = define(
    "Badge",
    "A short label in a status pair, like a stage's kind.",
    z.object({
      text: z.string(),
      tone: tone.optional().describe('"neutral" when left out.'),
    })
  );
  const StatTile = define(
    "StatTile",
    "One figure with its label, like a count of tasks in a stage.",
    z.object({
      label: z.string(),
      value: z.union([z.number(), z.string()]),
      tone: tone.optional().describe('"neutral" when left out.'),
      unit: z.string().optional().describe("Its unit, beside it."),
    })
  );
  const TaskCard = define(
    "TaskCard",
    "One task as the board draws it: its id, title and live state, and the values `fields` names under it. Opens the task.",
    z.object({
      task,
      fields: fields.optional(),
    })
  );
  const StageColumn = define(
    "StageColumn",
    "One stage's column as the board draws it: `stage` is one of the stages tool's stages; its name, kind and count, then a card for each of `tasks` in that stage, in rank order.",
    z.object({
      stage,
      tasks: z
        .array(task)
        .describe(
          "The tasks tool's rows; the column keeps those in its stage."
        ),
      fields: fields.optional(),
    })
  );
  const Board = define(
    "Board",
    "Columns side by side, as the project's board lays them.",
    z.object({
      children: z.array(StageColumn.ref),
      title: z.string().optional().describe("A heading over the board."),
    })
  );
  const Table = define(
    "Table",
    "Rows under headings, one cell per heading: a cell is words, a number or a Badge. On a phone each row stands as a card.",
    z.object({
      columns: z.array(z.string()).min(1).describe("The headings."),
      rows: z
        .array(z.array(z.union([z.string(), z.number(), Badge.ref])))
        .describe("Each row's cells, in the headings' order."),
    })
  );
  const Diagram = define(
    "Diagram",
    `A Mermaid diagram or chart, drawn on the house look: a flowchart, sequenceDiagram, stateDiagram-v2, erDiagram, classDiagram, mindmap, or a chart: ${PELE_CHARTS}.`,
    z.object({
      mermaid: z
        .string()
        .describe(
          'Mermaid text, lines split with \\n: "flowchart LR\\nA --> B".'
        ),
      caption: z.string().optional().describe("A line under it."),
      size: sizeOf("it fits the reply"),
    })
  );
  const Image = define(
    "Image",
    "A picture from a file: a screenshot, an image you generated, a picture in the project's folder. An animated GIF, WebP or PNG plays as it is. Pressed, it opens full size.",
    z.object({
      file: fileOf("png, jpg, gif, webp or avif"),
      alt: z.string().describe("What it shows, for a reader who can't see it."),
      caption: z.string().optional().describe("A line under it."),
      size: sizeOf("it stands at its own size up to the text column"),
    })
  );
  const Video = define(
    "Video",
    "A clip from a file, in the platform's player: a screen recording, a video you generated.",
    z.object({
      file: fileOf("mp4, mov or webm"),
      caption: z.string().optional().describe("A line under it."),
      size: sizeOf("the text column"),
    })
  );
  const Audio = define(
    "Audio",
    "A sound from a file, in the platform's player: narration a text-to-speech tool made, a recording.",
    z.object({
      file: fileOf("mp3, m4a, wav, ogg, flac or aac"),
      caption: z.string().optional().describe("A line under it."),
    })
  );
  const Preview = define(
    "Preview",
    "One artifact of this conversation, live in the block: a design of product UI, or HTML of your own (a small mockup, a custom chart, an explainer), at one story or with its directions side by side, each with the design's own pick. One press opens a design on its graph, where the person pins it. Make the artifact first with artifact_create and `inline: true`, so the person's panel stays as it is; its HTML never goes in the block.",
    z.object({
      artifact: z.string().describe("The artifact's `name`, as you made it."),
      caption: z.string().optional().describe("A line under it."),
      size: sizeOf("the text column"),
      frame: z
        .string()
        .optional()
        .describe(
          "A design's one direction, by its name, or one story, by its export. Left out, a design with directions shows every one side by side, and one without shows its first story."
        ),
    })
  );
  const TaskTable = define(
    "TaskTable",
    "Tasks as rows, one column per entry of `columns`; a row opens its task.",
    z.object({
      rows: z.array(task).describe("The tasks tool's rows, or a part of them."),
      columns: z
        .array(
          z.object({
            label: z.string(),
            field: z
              .string()
              .describe(
                'The path inside a task it shows: "title", "stage", "type", "dates.updatedAt".'
              ),
          })
        )
        .min(1),
    })
  );
  const Calendar = define(
    "Calendar",
    "Tasks placed on a calendar by one of their dates; a task without that date is left off.",
    z.object({
      rows: z.array(task).describe("The tasks tool's rows, or a part of them."),
      date: z
        .string()
        .describe(
          'Which date places a task: "dates.createdAt", "dates.updatedAt", "dates.completedAt", "dates.attemptEndedAt", or "dates.<field>" for a date its file carries.'
        ),
      range: z
        .enum(["week", "month"])
        .optional()
        .describe('"week" when left out.'),
    })
  );
  // A layout holds any component its library keeps, layouts included.
  const child: z.ZodType = z.lazy(() => {
    const [first, ...rest] = kept([
      Column,
      Row,
      Text,
      Badge,
      StatTile,
      Board,
      StageColumn,
      TaskCard,
      Table,
      TaskTable,
      Diagram,
      Calendar,
      Image,
      Video,
      Audio,
      Slides,
      Preview,
      Pick,
    ]).map((one) => one.ref);
    return first ? z.union([first, ...rest]) : z.never();
  });
  // What an Option shows: any component its library keeps but a question's own.
  const shown: z.ZodType = z.lazy(() => {
    const [first, ...rest] = kept([
      Column,
      Row,
      Text,
      Badge,
      StatTile,
      Table,
      Diagram,
      Image,
      Video,
      Audio,
      Slides,
      Preview,
    ]).map((one) => one.ref);
    return first ? z.union([first, ...rest]) : z.never();
  });
  const align = z
    .enum(["start", "center", "end", "stretch"])
    .optional()
    .describe('How the children sit across it; "stretch" when left out.');
  const Row = define(
    "Row",
    "Lays its children out side by side, wrapping onto the next line where they do not fit.",
    z.object({
      children: z.array(child),
      justify: z
        .enum(["start", "center", "end", "spaceBetween"])
        .optional()
        .describe('How the children share its length; "start" when left out.'),
      align,
    })
  );
  const Column = define(
    "Column",
    "Lays its children out one under another. The program's root.",
    z.object({ children: z.array(child), align })
  );
  const Slides = define(
    "Slides",
    "Its children one at a time, stepped through with arrows and a count, swiped on a phone: each child is one slide, a picture or a Column of any components.",
    z.object({
      children: z.array(child),
      caption: z.string().optional().describe("A line under it."),
    })
  );

  const Option = define(
    "Option",
    "One answer of a Pick, drawn as a tile: what shows it inside, over its label and what happens next. Pressed, it is the person's answer, and reaches you as its label.",
    z.object({
      label: z
        .string()
        .describe(
          'The action, in a few words, its own in its Pick: "Hold them". The answer you read.'
        ),
      shows: shown
        .nullable()
        .optional()
        .describe(
          "That option drawn small inside its tile, every tile's at one height: any one component but a Pick. A look Pick gives every Option an Image (a still), a Video (a clip, for timing or motion) or a Preview of its design (`frame` naming the story that draws it); a flow's Option a Diagram. Text, a Table, a StatTile or a Row of them draw here only. Left out (null) when the choice is about none of those."
        ),
      next: z
        .string()
        .optional()
        .describe(
          'What happens next if they pick it, in one sentence, its downside in it where the Options differ: "Finishes today; a customer may be charged twice."'
        ),
      recommended: z
        .boolean()
        .optional()
        .describe("Your one recommendation of the Pick, its reason in `why`."),
      irreversible: z
        .boolean()
        .optional()
        .describe(
          "Picking it can't be undone, or reaches people beyond their machines: the card marks it."
        ),
    })
  );
  const Pick = define(
    "Pick",
    "A question the person answers in the block, by pressing one of its options where they are drawn. It is asked as your question: one card on every screen and push, under where it comes from and how long it has waited, which CawCo adds; answered once, wherever it is answered first.",
    z.object({
      id: z
        .string()
        .describe(
          "Lowercase letters, digits and dashes, never changed: the answer is kept by it, so a redraw of the block never asks it again. A new id asks anew."
        ),
      question: z
        .string()
        .describe(
          'The choice and what raised it, in one sentence: the card\'s headline. "Where should the six-second cut end?"'
        ),
      options: z.array(Option.ref).min(2).describe("Two or more Options."),
      stopped: z
        .string()
        .optional()
        .describe(
          'What is stopped until they answer, in a sentence: "The hero export is stopped." Give this, goesOn, or both.'
        ),
      goesOn: z
        .string()
        .optional()
        .describe(
          'What you carry on with meanwhile, in a sentence: "The captions keep rendering."'
        ),
      multiple: z
        .boolean()
        .optional()
        .describe("Several options may be picked; false when left out."),
      kind: z
        .enum(QUESTION_KINDS)
        .optional()
        .describe(
          'Required: what sort of choice it is. "look" when it is how something looks, moves or sounds, and every Option then shows itself; "fact" for what only they know; "go-ahead" for a yes to go on; else behaviour, scope, approach, rules or tools.'
        ),
      since: z
        .string()
        .optional()
        .describe(
          'One or two sentences: what they asked for, and only what changed or surprised you since. "You asked for a six-second hero. The logo animation runs to 6.4 s." The card already shows the project, the task and how long it waited.'
        ),
      why: z
        .string()
        .optional()
        .describe(
          "With a recommended Option: the one reason for it, never naming the Option."
        ),
      doubt: z
        .string()
        .optional()
        .describe(
          'With `why`: what you are unsure of that would change it. "I haven\'t seen it on a phone."'
        ),
    })
  );

  return createLibrary({
    components: drawn([
      Column,
      Row,
      Text,
      Badge,
      StatTile,
      Table,
      Diagram,
      Board,
      StageColumn,
      TaskCard,
      TaskTable,
      Calendar,
      Image,
      Video,
      Audio,
      Slides,
      Preview,
      Pick,
      Option,
    ]),
    root: VIEW_ROOT,
  });
};

/**
 * The view library over `renderers`: every component less the media, which
 * show an agent's files and pages where a view reads the project's data.
 */
export const viewLibrary = <C>(
  renderers: Record<ViewComponentName, C>
): Required<Library<C>> => libraryOf(VIEW_COMPONENTS, renderers);

/**
 * The block library over `renderers`: every component less those that
 * draw a project's tasks, so a block's program names only what it holds.
 */
export const blockLibrary = <C>(
  renderers: Record<BlockComponentName, C>
): Required<Library<C>> => libraryOf(BLOCK_COMPONENTS, renderers);

// --- the prompt ----------------------------------------------------------------

/** One view, as the prompt shows it: a figure row and the board, from two Queries. */
const EXAMPLE = `root = Column([title, figures, board])
tasks = Query("tasks", {}, {rows: []})
stages = Query("stages", {}, {stages: [], byKind: {you: 0, done: 0}, total: 0})
title = Text("This week", "title")
figures = Row([StatTile("Waiting on you", stages.byKind.you, "attn"), StatTile("Done", stages.byKind.done, "done")])
board = Board(@Each(stages.stages, "s", StageColumn(s, tasks.rows, ["type"])), "By stage")`;

/**
 * What the prompt is generated with: our tools, Query only, no bindings (no
 * component of the library sets a value, so a $variable could never
 * change), and the rules that keep a view to reading the project's data.
 */
export const viewPromptOptions = (): PromptOptions => ({
  preamble:
    "You write a CawCo view: one OpenUI Lang program over CawCo's components, passed whole as view_draft's `source`. The source is openui-lang alone: no markdown fences, no explanations.",
  tools: viewToolSpecs(),
  toolCalls: true,
  bindings: false,
  toolExamples: [EXAMPLE],
  additionalRules: [
    "Every figure, row and date comes from a Query of the tools listed; never write the project's data by hand, and never mock it: when no tool reads what the person asked for, draft what the tools do read and say in the thread what is missing.",
    "A view only reads: never write Mutation(), Action(), @Run, @Set, @Reset, @OpenUrl or @ToAssistant. There are no buttons, inputs or links.",
    "No URLs, images or markup anywhere: a view cannot reach the network, and its text is plain.",
    "Use only the components listed. A name outside them is dropped and reported, never drawn.",
    "To see a tool's real data before you write, call view_query with its name and arguments: it answers what Query() will.",
  ],
});

// --- the block prompt ----------------------------------------------------------

/** A block's fence as the prompt's preamble shows it. */
const BLOCK_FENCE = `${INLINE_BLOCK_LANG} name="…"`;

/** A program in its fence, as a reply holds it. */
const fenced = (name: string, program: string): string =>
  `\`\`\`${INLINE_BLOCK_LANG} name="${name}"\n${program}\n\`\`\``;

/** Four blocks, as the block prompt shows them: figures over a table, a chart, a design with a question under it, and two screenshots side by side. */
const BLOCK_EXAMPLES = [
  fenced(
    "Release health",
    `root = Column([figures, table])
figures = Row([StatTile("Merged", 14, "done"), StatTile("Waiting on review", 3, "attn"), StatTile("Failed checks", 1, "fail")])
table = Table(["Pull request", "Owner", "Checks"], [["Inline blocks", "Ana", Badge("Passed", "done")], ["Tray chips", "Sam", Badge("Running", "live")], ["Sign-in move", "Lea", Badge("Failed", "fail")]])`
  ),
  fenced(
    "Weekly spend",
    `root = Column([chart])
chart = Diagram("xychart-beta\\ntitle \\"Spend per week\\"\\nx-axis [W1, W2, W3, W4]\\ny-axis \\"USD\\"\\nbar [42, 58, 37, 61]", "Hub records, last four weeks", "small")`
  ),
  fenced(
    "Status marks",
    `root = Column([size])
size = Pick("size", "The marks read small in a dense list: which size for the status marks in Sessions' rows?", [small, large], "Committing the status marks is stopped.", "The rows' spacing work goes on.", false, "look", "You asked for marks you can read at a glance. At 12px they blur together in a list of forty.", "It reads at a glance and still fits the row's height.", "I haven't seen it at 200% zoom.")
small = Option("Keep 12px", Preview("status-marks", null, null, "InRows12"), "Nothing changes; the marks stay as tall as the row's capitals.")
large = Option("Grow to 24px", Preview("status-marks", null, null, "InRows24"), "Each row grows by 4px; a screen shows two fewer sessions.", true)`
  ),
  fenced(
    "Tray chips, before and after",
    `root = Column([pair])
pair = Row([before, after])
before = Image("/home/me/shots/tray-before.png", "The tray at 390px, its fourth chip cut off at the edge", "Before")
after = Image("assets/4a0d95d4/tray-after.png", "The tray at 390px, its chips wrapping onto a second line", "After")`
  ),
];

/**
 * What the block prompt is generated with: the block library, no tools, no
 * bindings and no built-ins (a block holds the data as the agent drew it),
 * and the rules of the fence a block is written in. Its prompt is the
 * inline-block skill an agent loads before its first block.
 */
export const blockPromptOptions = (): PromptOptions => ({
  preamble: `A block is a small UI drawn inline in a chat transcript, between your reply's paragraphs. A reply stands in a column, and so does each block in it, save one sized "full" and a Table wider than the column, which take the turn's whole width. The presence line at the head of your turn names the room the person reads in: the device, a reply's column, the full width and the composer ("They read on a desk computer: a reply's column is 720px wide, a full-width block 3010px, the composer 720px."). Place what you show by that room:

- What reads whole in the column goes in a block in your reply: a few short options side by side, a short table, a chart of a few bars, a small real component.
- What the column cannot hold and the full width can goes in a block that takes the full width: a dense Diagram or a wide Image, Video or Preview sized "full", or a Table wider than the column, which takes it by itself.
- Anything else goes on a page in the panel, opened for them (artifact_create with \`inline\` left out): a whole screen to judge, a layout or a flow, more options than read side by side at the full width.

On a phone the three widths are about the same, so what the column cannot hold goes to the panel. With no room named, take a reply's column as about 580px and the full width as about 1100px on a desk, the screen's width (about 360px) for both on a phone, and place for the phone.

A reply is read again later, on other devices too, and the renderer fits a block to each room: choose forms that reflow, never fixed sizes. Its components reflow by themselves: a Row wraps, a Table turns each row into a card on a phone, a Diagram fits its size, takes the screen's width on a phone, and turns a left-to-right flow too wide for its room top to bottom, a picture, clip or page does the same, and Slides swipes.

Write it in your reply as a fenced code block opened with \`${BLOCK_FENCE}\`, a few plain words the person would call it, holding one OpenUI Lang program and nothing else: the transcript draws it in place of the code, and a fence with no name stays code.`,
  toolCalls: false,
  bindings: false,
  builtinFunctions: false,
  examples: BLOCK_EXAMPLES,
  additionalRules: [
    "Revise a block by writing a later fence under the same name: it becomes the block's newer version, and the earlier one folds and points to it. A new name is a new block.",
    'Keep a block past this message as a page: artifact_create with kind "page", does "judge", the program as `program` and its name in lowercase words joined by dashes as `name`; revise it there with artifact_update\'s statements.',
    "Write every figure, row and word as a literal: the data you have now.",
    "A block shows information, and may ask the person with a Pick: its options stand where they are drawn, each a tile holding what shows it, and their press is your question's answer, reaching you as the option's label like an `ask` answer. Give a Pick its `kind`, what waits on it (`stopped`, what your work holds until the answer; `goesOn`, what you carry on with; one or both), `since` (what they asked for and what changed since), and two or more Options, each an action with `next`, what happens next if picked, and `irreversible` when it can't be undone. Recommend at most one, with its `why` and your `doubt`. Where it comes from and how long it waited, CawCo shows. Its id keeps the answer: redraw the block with the same id and it is not asked again; change the question or its options while it is open and it is asked anew. A choice a task must wait on by its handle goes on a decision page.",
    'A choice about how something looks (a size, a weight, a colour, a layout) or moves (a timing, an easing, a transition) is kind "look", and gives each Option a `shows` with that option drawn: a Preview of a design at the story that draws it, an Image, or a Video clip of it playing. The hub refuses a look Pick with an Option bare, and keeps each picture so every screen and the push show it. It stands small inside the option\'s tile, so no separate picture of all the options is needed above the Pick. Text alone is for a choice that is not about a look or a motion.',
    "A design's directions are picked by the design's own pick: Preview draws them side by side with it, so no Pick goes around them. A Pick between designs is between different artifacts, each in its Option's Preview.",
    "Every word in a block is plain text; diagram syntax lives in a Diagram's Mermaid.",
    "The block draws no title of its own: a heading is a Text in the program.",
    'A size sets a Diagram\'s, Image\'s, Video\'s or Preview\'s width on a desk: "small" about 400px, beside the words (a pie of a few short slice names, up to six bars, an upright phone screenshot or clip); "medium" a reply\'s column, about 580px when no room is named; "full" the turn\'s whole width, the full-width block the presence line names (about 1100px when it names none), for a dense diagram or a wide screen. A Diagram, Video or Preview left unsized is "medium"; an Image left unsized stands at its own size up to the text column, and pictures in a Row share the row. On a phone every size is the screen\'s width.',
    "An Image, Video or Audio names its file by its absolute path on your machine, or by its path in the project's folder, where a delegate's outputs land (assets/<item>/…). A screenshot you took, an image you generated, a narration a text-to-speech tool saved: name the file where it is, at any size: it shows at its own quality. A block reaches no network, so a web address shows nothing: save the file first.",
    'Preview shows an artifact of this conversation live. Make it first: artifact_create with kind "component", does "judge" and `inline: true`, which leaves the person\'s panel as it is, and `file` for product UI (the design-graph skill) or `html` for HTML of your own (a small mockup, a custom chart, an explainer). To ask between mockups, make one artifact with `directions`, each { name, line, html }: Preview("<its name>") draws them side by side with their own pick, so the question stands where they are drawn. Without directions it draws the first story; `frame` names one direction or one story. A story with a `play` stands as its play leaves it. One press on the block opens the design in the panel. The fence holds the program alone, never HTML.',
    "Slides steps through its children one at a time: use it for steps read in order, or for more pictures than fit side by side (four or more). Two or three things to compare go side by side in a Row, where the eye moves between them at once.",
    "A chart's name is its Mermaid `title` (a flowchart's in a `---\\ntitle: …\\n---` header), drawn as its heading; the Diagram's caption is a meta line under it for the source or the period, or left out.",
    "Pele, the renderer, lays a chart out at its width: in under about 400px a pie's legend moves under it and an axis shows every other label (it never turns them). A left-to-right diagram too wide for its room is redrawn top to bottom, and one still too wide shrinks while its words stay readable, then scrolls sideways.",
    "Use only the components listed: a name outside them is dropped and reported.",
  ],
});
