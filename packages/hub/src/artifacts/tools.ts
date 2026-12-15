/**
 * The artifact tools' names, words and inputs (Projects spec §5.10), and
 * the three for the person's pins and their threads (§5.7),
 * written for the agent that reads them: one trigger per branch, every field
 * bounded, answers that say only what the hub stored. Their handlers call
 * the artifact routes (delegation-actions.ts).
 */
import {
  ARTIFACT_DOES,
  ARTIFACT_NAME,
  ARTIFACT_PICKS_ASKED,
  MADE_ARTIFACT_KINDS,
} from "@cawco/core/artifact-kinds";
import { PICTURE_LIMITS } from "@cawco/core/artifact-picture";
import { SKELETON_TYPES } from "@cawco/core/canvas";
import { COMMENT_LIMITS } from "@cawco/core/comments/model";
import { ASKED_ELEMENT, OPTION_SET } from "@cawco/core/element-asks";
import { previewStartPathFault } from "@cawco/core/preview/protocol";
import {
  DESIGN_MARKS,
  GRAPH_WIDTHS_SAID,
  INTERACTIONS,
  STATES_ENTRY,
  STORY_FILE,
  STORY_NAME,
  storyRefOf,
} from "@cawco/core/stage";
import {
  MEASURE_PRESSES,
  MEASURE_REPEATS,
  MEASURE_SPEEDS,
} from "@cawco/core/stage-measure";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { reachWords } from "@cawco/core/words/reach";
import { z } from "zod";
import {
  QUESTION_FIELDS,
  QUESTION_RECOMMEND,
  QUESTION_SHAPE,
} from "../ask-fields";
import { PAGE_LIMIT } from "../decision-page";
import { PROGRAM_MAX } from "../decision-program";

export const ARTIFACT_TOOLS = [
  "artifact_list",
  "artifact_create",
  "artifact_update",
  "artifact_read",
  "artifact_show",
  "artifact_browse",
  "artifact_promote",
  "artifact_delete",
  "artifact_ask",
  "comment_read",
  "comment_reply",
  "comment_resolve",
  "design_map",
  "settle",
  "record_pick",
  "question_close",
] as const;

/** Whether `name` is a story a state read takes: `Story`, or `file:Story` naming the states file that exports it. */
export const isStateStory = (name: string): boolean => {
  const { file, story } = storyRefOf(name);
  return (
    STORY_NAME.test(story) && (file === undefined || STORY_FILE.test(file))
  );
};

/** A story's name in a tool's input: its pattern is the route's and the stage's to check, which say why. */
const story = z.string();
const argValues = z.record(z.string(), z.unknown());

const id = z.string().min(1).describe("Its name, handle, id or cawco: link.");

/** An Excalidraw element skeleton: its type, an id you choose, and Excalidraw's own fields. */
const skeleton = z.looseObject({
  type: z.enum(SKELETON_TYPES),
  id: z.string().min(1).optional(),
});

/** A canvas's skeleton elements, as create and update take them. */
const elements = z
  .array(skeleton)
  .min(1)
  .optional()
  .describe(
    'Excalidraw skeletons, like {"type":"rectangle","id":"api","x":0,"y":0,"width":160,"height":60,"label":{"text":"API"}}; an arrow binds with "start":{"id":"api"}; text wraps at its "width"; a childless frame takes what it covers.'
  );

/** A story on a canvas: its export, or `file:Story` across states files. */
const storyRef = z.string().min(1);

const does = z.enum(ARTIFACT_DOES);
const ask = z
  .string()
  .min(1)
  .describe(
    'The line that heads the panel until they act: the act and its object in their words, like "Pick the head for the phone project page".'
  );

/** Where the person makes the pick an artifact opens, or none (core `ARTIFACT_PICKS_ASKED`), judged by its agent as `pickJudged` and `pickCompared` say. */
const pick = z.enum(ARTIFACT_PICKS_ASKED).optional();

/** What names it to the person on every surface; a create without one is told how to write it. */
const title = z
  .string({
    error: (issue) =>
      issue.input === undefined ? artifactToolWords.titleMissing : undefined,
  })
  .min(1)
  .describe('What names it to the person everywhere, like "Title bars close".');

/** A design graph's edges, groups and dials, as create and update take them. */
const canvasFields = {
  edges: z
    .array(
      z.object({
        from: storyRef,
        to: storyRef,
        label: z.string().optional(),
      })
    )
    .optional()
    .describe('Like [{"from":"Waiting","to":"Scanning"}].'),
  group: z
    .record(storyRef, storyRef)
    .optional()
    .describe("Story → its parent story."),
  dials: z
    .array(
      z.object({
        name: z
          .string()
          .regex(/^[A-Za-z][\w-]*$/u, { error: artifactToolWords.dialName }),
        label: z.string().optional(),
        kind: z.enum(["number", "color", "select", "toggle", "text", "action"]),
        group: z.string().optional(),
        min: z.number().optional(),
        max: z.number().optional(),
        step: z.number().positive().optional(),
        unit: z.string().optional(),
        options: z.array(z.string()).optional(),
        target: z.object({ arg: z.string().min(1) }),
      })
    )
    .optional()
    .describe(
      'Tuning controls, each setting a prop the mounted component takes (target.arg): a bounded value (number with min, max and step; color; select over named stops; toggle), or an action that replays the story, its arg counting presses. Like [{"name":"density","kind":"number","min":0,"max":2,"step":1,"target":{"arg":"density"}},{"name":"again","label":"Play again","kind":"action","target":{"arg":"again"}}]. A product state is a story in file; a choice is a direction.'
    ),
};

/** A design's directions: the args each sets over the design's one states file, the answer its one live story gives, a states file of its own, or a design folder's page (`html`) or folder (`dir`). */
const designDirections = z
  .array(
    z.object({
      answer: z
        .string()
        .min(1)
        .optional()
        .describe(
          'For a choice made inside one live UI: the value its story calls its `answer` arg with as they press this option, like "compact". On every direction or none; `name` is what the record says they picked.'
        ),
      args: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'What it sets over every story of the one states file in `file`, like { fontSet: "Geist" }: the graph flips between directions in place.'
        ),
      file: z
        .string()
        .optional()
        .describe(
          "A states file of its own, only for a direction that differs in code from the others."
        ),
      html: z.string().optional(),
      dir: z.string().optional(),
      name: z.string(),
      line: z.string(),
      recommended: z
        .boolean()
        .optional()
        .describe(
          "true on the one direction you recommend, drawn as its badge; its name and line never say so."
        ),
    })
  )
  .optional();

/** What a design folder holds, as its agent marks it (core `DESIGN_MARKS`). */
const designMark = z
  .enum(DESIGN_MARKS)
  .optional()
  .describe(
    "A design folder's: a document, chart or deck shows at its own size; default screen."
  );

const mermaid = z
  .string()
  .min(1)
  .optional()
  .describe('Mermaid, like "flowchart LR; A --> B".');

export const artifactCreate = {
  name: "artifact_create" as const,
  description:
    "Opens an artifact in the person's panel for them to act on: a decision page, a design graph, a preview or a canvas. " +
    "Use it when they must pick, judge, try or draw, once the `show` skill has named `does`, `ask` and `kind`; proof, plans and finished work go in your own words, a task attempt's result through task_result.",
  input: {
    kind: z
      .enum(MADE_ARTIFACT_KINDS)
      .describe(
        "page: `program`, `html`, or `dir` holding page.oui or page.html. component: the design graph: `file` a states file whose live story mounts the real component or screen, or a design folder: `html` one page, or `dir` a folder whose index.html loads its files or code (design-graph skill). preview: the running app (`port`, or a copy of `dir`) at `path`, for a flow he tries; it holds no CawCo sign-in. canvas: a drawing, never a screen: `elements`, `mermaid`, or empty."
      ),
    does: does.describe(
      "pick: a decision page. judge: a design graph or a kept block. try: a preview. draw: a canvas."
    ),
    ask,
    title,
    name: z
      .string()
      .regex(ARTIFACT_NAME)
      .describe(
        "Like onboarding. The same kind and name again replaces it, picks kept, whoever in your line made it."
      ),
    program: z
      .string()
      .min(1)
      .max(PROGRAM_MAX)
      .optional()
      .describe(
        "Its decision cards (decision-page skill), or a block from your reply to keep (inline-block skill)."
      ),
    html: z
      .string()
      .min(1)
      .max(PAGE_LIMIT)
      .optional()
      .describe("A page's whole document."),
    file: z
      .union([
        z.string().min(1).regex(STATES_ENTRY),
        z.array(z.string().min(1).regex(STATES_ENTRY)).min(1),
      ])
      .optional()
      .describe(
        "Each story they judge, `path:Story`; whole with reading. A new story file goes beside its component; in a repository with `.cawco/ui-mocks.json` at its top, in its app folder's `.cawco/ui-mocks` instead, at the path it would have there: `.cawco/ui-mocks/src/lib/Card.stories.ts`."
      ),
    ...canvasFields,
    directions: designDirections.describe(
      "Two or more directions of one design: each the `args` it sets over the one states file in `file`, so the graph flips between them in place; an `answer` each where the difference lives inside one UI, which they pick by using it; a states file each only where they differ in code; a page each for a design folder. Their pick is artifact_read's `picked`."
    ),
    pick: pick.describe(
      `For directions or a decision page's cards; default enlarged. ${artifactToolWords.pickJudged} ${artifactToolWords.pickCompared}`
    ),
    // @limit external: Linux PATH_MAX, 4,096 bytes (limits.h)
    dir: z
      .string()
      .min(1)
      .max(4096)
      .optional()
      .describe("Absolute, or from `at`'s root."),
    content: designMark,
    port: z
      .number()
      .int()
      .min(1)
      // @limit external: a TCP port is 16 bits, 1 to 65,535 (RFC 9293 §3.1)
      .max(65_535)
      .optional()
      .describe("A dev server's port."),
    path: z
      .string()
      // A check, not a pattern: a schema's pattern reaches every harness, and
      // Antigravity refuses the whole toolbox for one its RE2 cannot compile.
      .superRefine((path, ctx) => {
        const fault = previewStartPathFault(path);
        if (fault) {
          ctx.addIssue({
            code: "custom",
            message: artifactToolWords.previewPath(path, fault),
          });
        }
      })
      .optional()
      .describe("Its start page, like /settings."),
    at: z
      .string()
      .min(1)
      .optional()
      .describe(
        `${reachWords.place}: where file, dir and serve.cwd are read from; default yours. ${reachWords.sees} serve runs there only with the copy right. ${reachWords.copies}`
      ),
    serve: z
      .object({
        command: z.string().min(1),
        cwd: z
          .string()
          .optional()
          .describe("The app's folder: absolute, or from `at`'s root."),
      })
      .optional()
      .describe(
        "With a port, its server's command, like the project's own `npm run dev`: CawCo starts the Vite, Astro, Nuxt or Rsbuild it runs itself, with Tune's stamp, or runs it as written with PORT where it does more; keeps it up, restarts it on open."
      ),
    elements,
    mermaid,
    reading: z
      .boolean()
      .optional()
      .describe(
        "true: yours alone, like a states check or a probe: never the person's or your parent's, deleted when your work item ends."
      ),
    inline: z
      .boolean()
      .optional()
      .describe(
        'true: made for a block of your reply, where Preview("<name>") shows it (inline-block skill), the panel left as it is: a design, or a mockup of your own (component with `html`, or `directions` to pick between). Use it for what reads whole in the reply\'s column the presence line names, or across its full width in a block sized "full"; anything wider opens in the panel.'
      ),
  },
};

/** What changed since the person last had an artifact's question, as its session puts it to them again. */
const since = z
  .string()
  .trim()
  .min(1)
  .optional()
  .describe(
    "It is ready for him to judge again: what changed since he last looked, in one sentence, or why it stands as it is. His question on it, off his list while you worked on his comments, is back with it."
  );

export const artifactUpdate = {
  name: "artifact_update" as const,
  description:
    "Revises an artifact in place: yours, your line's (the sessions above you and those under you), or one a cold session of your project left. Use it for a new round on one the person has open, or to fix what a read found.",
  input: {
    id,
    elements: elements.describe(
      "As artifact_create's; one whose id is there replaces it."
    ),
    mermaid,
    args: z
      .object({
        story,
        values: argValues,
        unset: z.array(z.string()).optional(),
      })
      .optional()
      .describe("Sets a component story's values."),
    story: z
      .object({
        add: story,
        args: argValues,
        duplicate: story,
        as: story,
        remove: story,
        move: story,
        before: story.nullable(),
      })
      .partial()
      .optional()
      .describe("Adds, duplicates, removes or moves a component's story."),
    delete: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe("A canvas's element ids to remove."),
    statements: z
      .string()
      .min(1)
      .max(PROGRAM_MAX)
      .optional()
      .describe(
        "A decision page's statements that change, merged by name; any of your project's pages."
      ),
    html: z
      .string()
      .min(1)
      .max(PAGE_LIMIT)
      .optional()
      .describe("Replaces a page's or a design folder's document, picks kept."),
    ask: ask.optional().describe("A new ask, as artifact_create's."),
    since,
    title: title.optional().describe("A new title."),
    pick: pick.describe("Where its pick is made, as artifact_create's."),
    ...canvasFields,
    edges: canvasFields.edges.describe("As artifact_create's."),
    dials: canvasFields.dials.describe("As artifact_create's."),
    dir: z
      .string()
      .startsWith("/")
      // @limit external: Linux PATH_MAX, 4,096 bytes (limits.h)
      .max(4096)
      .optional()
      .describe("A folder preview's or design folder's dir again."),
    directions: designDirections.describe(
      "A design folder's directions again, replaced in place."
    ),
    content: designMark.describe("Sent with html, dir or directions."),
    patch: z
      .array(
        z.union([
          z.object({
            op: z.enum(["add", "replace", "test"]),
            path: z.string(),
            value: z.unknown().nonoptional(),
          }),
          z.object({ op: z.literal("remove"), path: z.string() }),
          z.object({
            op: z.enum(["move", "copy"]),
            from: z.string(),
            path: z.string(),
          }),
        ])
      )
      .min(1)
      .optional()
      .describe(
        'JSON Patch over its state by choice id, all or none, like [{"op":"replace","path":"/hero/options","value":["b"]}].'
      ),
  },
};

/** `artifact_read`'s `state.part` (core stage.ts `PartAsk`): one piece of a design graph's frame. */
export const partAsk = z.union([
  z.string().min(1),
  z.object({ x: z.number(), y: z.number() }),
]);

/** `artifact_read`'s `state.strip` (core stage.ts `StripRead`): the percents of a motion's run it is pictured at. */
export const stripAsk = z.array(z.number().min(0).max(100)).min(1);

/** `artifact_read`'s `measure` (core stage-measure.ts `MeasureAsk`): one move measured on a design graph's stage. */
export const measureAsk = z.object({
  play: z
    .literal(true)
    .optional()
    .describe("state.story's own play, run from its from story."),
  press: z
    .enum(MEASURE_PRESSES)
    .optional()
    .describe("One press on `on`, made from state.story."),
  on: z
    .union([
      z.object({
        role: z.string().min(1),
        name: z.string().optional(),
      }),
      z.object({ text: z.string().min(1) }),
      z.object({ testId: z.string().min(1) }),
      z.object({ selector: z.string().min(1) }),
    ])
    .optional()
    .describe(
      "The press's element, as a play finds it: { role, name? }, { text }, { testId }, or { selector } for one with none of those. Exactly one element matches."
    ),
  text: z.string().optional().describe("A type press's words."),
  key: z
    .string()
    .min(1)
    .optional()
    .describe("A key press's key, as KeyboardEvent.key names it: Enter."),
  repeats: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
      `Memory repeats; ${MEASURE_REPEATS} when left out, as fuite repeats; 13 when a counter grows with fit under 0.9.`
    ),
  speed: z
    .enum(MEASURE_SPEEDS)
    .optional()
    .describe(
      "slowed, when left out: the main thread at a quarter speed and the compositor at full, as on a phone. machine: the machine's own speed, for a screen only a desk shows."
    ),
});

export const artifactRead = {
  name: "artifact_read" as const,
  description:
    "Reads an artifact: the person's picks, notes and values, and a design graph's frames as drawn. Use it when the person has acted on one, and to check what you made before you show it.",
  input: {
    id: id
      .optional()
      .describe("Its name, handle, id or cawco: link; none, your newest."),
    since: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("The seq your last read gave: only what is newer."),
    png: z.boolean().optional().describe("Adds its picture, with pins."),
    width: z
      .number()
      .int()
      .min(PICTURE_LIMITS.minWidth)
      .max(PICTURE_LIMITS.maxWidth)
      .optional()
      .describe("The picture's width in px."),
    detail: z
      .enum(["summary", "story"])
      .optional()
      .describe("story: a component story's args."),
    story: z
      .string()
      .optional()
      .describe("With detail story: the story whose args it answers."),
    save: z
      .string()
      .optional()
      .describe(
        "Keeps the picture as a .png at this path in your clone or $TMPDIR."
      ),
    state: z
      .union([
        z.string(),
        z.object({
          story: z
            .string()
            .describe(
              "Its export; `file:Story` where two states files export it, the file by as much of its path's end as names one: `Card.stories.ts:Waiting`."
            ),
          interaction: z.enum(INTERACTIONS).optional(),
          part: partAsk
            .optional()
            .describe(
              "One piece of the frame: answers what it is and its file:line, and cuts the picture to it. A component's name as the frame's `parts` gives it, else a CSS selector, with `#2` for the second of several; or a point in CSS px from the picture's corner: LiveDot, `.row#2`, { x: 40, y: 12 }."
            ),
          strip: stripAsk
            .optional()
            .describe(
              "Its motion in one picture, posed at these percents of its run side by side, with the values that change at each: its play's, its interaction's, else its loops'. [0, 25, 50, 75, 100]; with part, a strip of that part."
            ),
          reducedMotion: z
            .boolean()
            .optional()
            .describe("true: as drawn for prefers-reduced-motion."),
          direction: z
            .string()
            .optional()
            .describe("A direction's name, of a design with directions."),
          scheme: z.enum(["light", "dark"]).optional(),
          width: z
            .number()
            .int()
            .positive()
            .optional()
            .describe(`The graph's: ${GRAPH_WIDTHS_SAID}.`),
        }),
      ])
      .optional()
      .describe(
        "A preview or page drawn in this state (its link's ?query or #hash); a component frame, adding its style delta, read as mounted; its picture and layout stand after its play."
      ),
    render: z.boolean().optional().describe("Draws it now."),
    layout: z
      .boolean()
      .optional()
      .describe(
        "With a component state: its picture with what is wrong drawn and numbered (cut edges, stacked paddings, inert boxes, deep text, near-misses, off-grid spacing), the same list in words, the token that gives each colour and spacing, and every edge in the read; with since, only findings that came or went."
      ),
    measure: measureAsk
      .optional()
      .describe(
        "With state.story: plays one move in a headless browser and answers measured: frames and who ran them, style and layout work and what forced it, animations Chrome kept off the compositor and why, memory over repeats, faults with what to fix. Takes about 30 s."
      ),
    verify: z.boolean().optional().describe("Asks the design verifier."),
  },
};

/** How many artifacts a page of `artifact_list` holds. */
export const LIST_PAGE = 25;

export const artifactList = {
  name: "artifact_list" as const,
  description:
    "Lists the artifacts you act on (yours, your line's, your project's pages, what its cold sessions left), newest first, browser tabs last, with whose move each is. " +
    "Use it to find an artifact's name before acting on it, and with `waiting` to see what a move is owed on; questions you put to the person are in open_items.",
  input: {
    cursor: z
      .string()
      .optional()
      .describe(
        `A page's next_cursor, for the older ones; ${LIST_PAGE} a page.`
      ),
    waiting: z
      .boolean()
      .optional()
      .describe("true: only those waiting on you or the person."),
  },
};

export const artifactShow = {
  name: "artifact_show" as const,
  description:
    "Brings an artifact you see to the front of your panel at its newest version. Use it when a delegate handed you one the person must see, or to put one back in front of them.",
  input: { id, since },
};

export const artifactBrowse = {
  name: "artifact_browse" as const,
  description:
    "Gives an address that opens an artifact in your own browser tool, to click through it as the person would. " +
    "Use it when the brief asks for that or a fault needs seeing.",
  input: { id },
};

export const artifactPromote = {
  name: "artifact_promote" as const,
  description:
    "Keeps an artifact with your project, committed to artifacts/<name>/ in the project's folder, which outlives this session. Use it for an artifact the project's later sessions need.",
  input: { id },
};

/** One question `artifact_ask` puts on an artifact's screen. */
const elementQuestion = z.object({
  question: z
    .string()
    .min(1)
    .describe(
      'One line, read beside the element: "Which colour should the Studio badge be?"'
    ),
  header: z
    .string()
    .min(1)
    .describe(
      'The element as the person names it, said if the page no longer has it: "the Studio badge".'
    ),
  element: ASKED_ELEMENT.optional().describe(
    "The element, as a pin is anchored: its CSS selector in the page, and the text it reads, which finds it again after a rebuild. None: the whole layout."
  ),
  options: z
    .array(
      z.object({
        label: z.string().min(1).describe("Its name, a few words."),
        next: z
          .string()
          .min(1)
          .optional()
          .describe(
            "What happens next if they pick it, when its name and look don't say."
          ),
        set: OPTION_SET.optional().describe(
          `What the element takes when it is picked: its whole \`text\`, and \`attrs\` (null removes one), like {"attrs":{"class":"badge badge-coral"}}. Give every option a set or none: with sets he compares them on the element itself, as pictures where each fits at the element's size, else switched in place; with none, as words.`
        ),
      })
    )
    .min(2),
  recommend: QUESTION_RECOMMEND,
});

export const artifactAsk = {
  name: "artifact_ask" as const,
  description:
    "Asks the person about the look of an element on an artifact's screen, or its whole layout, on its live preview: the element lit, the question beside it, laid out by itself from its options. " +
    "Use it for a choice he judges by seeing it on the screen; his pick arrives as a message.",
  input: {
    artifact: id,
    questions: z
      .array(elementQuestion)
      .min(1)
      .describe(
        "Each on its own element; several, with your other open ones on this artifact, are walked in order."
      ),
    waits: QUESTION_FIELDS.waits,
    task: QUESTION_FIELDS.task,
  },
};

/** What `artifact_ask` is called with. */
export type ElementAskInput = z.infer<z.ZodObject<typeof artifactAsk.input>>;

export const artifactDelete = {
  name: "artifact_delete" as const,
  description:
    "Removes an artifact with its pins; a promoted copy stays. " +
    "Use it for one of yours a newer one superseded, one a delegate below you left once its work item ended, or one a cold session of your project left, once its pins are resolved.",
  input: { id },
};

export const designMap = {
  name: "design_map" as const,
  description:
    "The project's component library, read from source: every component by folder with its uses and states, or one component's props, stories and call sites. " +
    "Use it before writing any UI markup, to mount what it lists; a part it lacks is asked of the person or added to the kit first.",
  input: {
    dir: z
      .string()
      .min(1)
      .optional()
      .describe(
        "A folder from `at`'s root: its toolchain root's components under it; default every root's."
      ),
    at: z
      .string()
      .min(1)
      .optional()
      .describe(
        `Whose library: ${reachWords.work}; default yours. ${reachWords.sees}`
      ),
    query: z
      .string()
      .min(1)
      .optional()
      .describe("Only the components whose name holds it."),
    component: z
      .string()
      .min(1)
      .optional()
      .describe(
        "A component's file from `at`'s root: its card, with props, stories, moves, call sites, and each session that holds unlanded work on it."
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("Components a page holds; default all."),
    cursor: z.string().optional().describe("A page's next_cursor."),
  },
};

const pin = z.string().min(1).describe("Its handle, id or cawco: link.");

export const commentRead = {
  name: "comment_read" as const,
  description:
    "The person's pins on your artifacts: what each stands on (selector, file:line, text), and its thread. Use it to read a pin before you answer it, or to see what stays open on a page.",
  input: {
    artifact: id
      .optional()
      .describe("Its name, handle, id or cawco: link; none, all of yours."),
    filter: z
      .enum(["open", "resolved", "all"])
      .default("open")
      .describe("Which pins: open (default), resolved or all."),
    since: z
      .string()
      .datetime()
      .optional()
      .describe("The time your last read gave: only what is newer."),
  },
};

export const commentReply = {
  name: "comment_reply" as const,
  description:
    "Answers in a pin's thread. Use it when you reply to a pin; once your change answers it, comment_resolve closes it.",
  input: {
    pin,
    text: z
      .string()
      .min(1)
      .describe("Your reply, as they read it in the thread."),
    files: z
      .array(z.string().min(1).max(COMMENT_LIMITS.file))
      .optional()
      .describe("After a change, the files it changed."),
    question: QUESTION_SHAPE.optional().describe(
      "When the reply needs their choice: the question, as ask takes it. Its card holds all they need to answer, so `text` needs none of it."
    ),
  },
};

export const commentResolve = {
  name: "comment_resolve" as const,
  description: "Resolves a pin. Use it once your change answers the pin.",
  input: {
    pin,
    text: z
      .string()
      .min(1)
      .optional()
      .describe("A last line in its thread, when it helps."),
  },
};

export const questionClose = {
  name: "question_close" as const,
  description:
    "Closes a question put to the person, or withdraws a sign-in or browser take-over you asked for; nothing is deleted. Use it when you acted on his answer, when a question's work has moved on, or with until while work under way changes what he would judge.",
  input: {
    question: z
      .string()
      .min(1)
      .describe(
        "A card's link from open_items or <page>#<card>, or an ask's request id (ask_…)."
      ),
    as: z
      .enum(["taken", "withdrawn"])
      .describe(
        "taken: you acted on his answer to a card. withdrawn: its work moved on."
      ),
    why: z
      .string()
      .min(1)
      .describe(
        "taken: his words you acted on, quoted. withdrawn: what overtook it."
      ),
    until: z
      .string()
      .min(1)
      .optional()
      .describe(
        'withdrawn: off his list only until this ends, then back by itself, saying how it went: what a plan step\'s waitsOn takes (tsk-12, a session, a pull request), or "work", your own work on what it asks about.'
      ),
    evidence: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Another session's question: its task closed (tsk-12), its to-do ticked (link), step (its step ticked), or a newer ask_…."
      ),
  },
};

export const recordPick = {
  name: "record_pick" as const,
  description:
    "Records the person's answer to a decision card or a question (ask_…) from his own words, quoted for him to change. Use it when his message or comment plainly answers one.",
  input: {
    card: z
      .string()
      .describe(
        "<page>#<card> or the card's link, or a question's request id (ask_…)."
      ),
    options: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe("A card: the option ids his words pick."),
    answers: z
      .record(z.string(), z.string().min(1))
      .optional()
      .describe(
        "A question: each question's exact text → the label he picks, or his words."
      ),
    pin: pin.optional().describe("A card: his comment on that page."),
    message: z
      .string()
      .min(1)
      .optional()
      .describe("His message: a find hit's ref, or its id."),
    quote: z
      .string()
      .min(1)
      .describe("His words that answer it, copied as written."),
  },
};

export const settle = {
  name: "settle" as const,
  description:
    "Picks an option on a decision card that the project's decision rules give you as a member. Use it on a card of yours whose kind goes to the agent that asked, or on a card the hub sent you to settle.",
  input: {
    card: z.string().describe("<page>#<card>, or the card's link."),
    option: z.string().min(1).describe("Its id."),
    why: z.string().min(1).describe("One sentence: the fact that decides it."),
    sources: z
      .array(z.string().min(1))
      .describe(
        "Links or repository paths it rests on; common practice names an https link."
      ),
  },
};
