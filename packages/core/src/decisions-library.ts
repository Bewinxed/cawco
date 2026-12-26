/**
 * CawCo's decision library (Projects spec §5.8): every component a decision
 * page may name, in OpenUI Lang's terms (`@openuidev/lang-core`, MIT). A
 * session writes a decision page as a program over it; the hub parses it
 * with the schema `scripts/openui-views.ts` generates from this file
 * (`decisions-spec.json`), and the page's host (agent `decision-host/`) draws
 * it with Svelte renderers on the kit's card recipe.
 *
 * Beside the view library, on the same runtime, with its own prompt: a view
 * reads the project's data through `Query()` and never shows media; a
 * decision page asks the person to pick, shows media, and runs no `Query()`.
 * Text, Badge, Row and Column are the view library's, by name and shape.
 *
 * A page cannot run code or reach the network: the library has no action
 * or link, and media name files beside the program or artifacts the hub
 * keeps, by id. Its one input is a project's setup (`Setup`): the name,
 * what it is for, its stages and its delegates, drafted by Caw as data and
 * edited by the person in place on the house's own controls, its values kept
 * through the page's bridge (`cawco.set`) under `name`, `aim`, `stages`,
 * `shape` and `delegates` (hub setup.ts).
 */
import {
  createLibrary,
  defineComponent,
  type Library,
  type PromptOptions,
} from "@openuidev/lang-core";
import { z } from "zod";
import {
  STAGE_COLORS,
  STAGE_ICONS,
  STAGE_KINDS,
  VIEW_TEXT_ROLES,
  VIEW_TONES,
} from "./views";

/** Every component a decision page may name, in the order the prompt lists them. */
export const DECISION_COMPONENTS = [
  "Decisions",
  "Section",
  "Decision",
  "Option",
  "Image",
  "Diagram",
  "Canvas",
  "Preview",
  "Dials",
  "Text",
  "Badge",
  "Row",
  "Column",
  "Setup",
  "Stage",
  "Delegate",
] as const;
export type DecisionComponentName = (typeof DECISION_COMPONENTS)[number];

/** A picture's size as a decision page's host reads it (`cawco-pictures`, hub page-pictures.ts), by its address beside the page. */
export interface PictureSize {
  /** Its own pixels down, as it draws: an EXIF turn already taken. */
  height: number;
  /** The scale it records (core picture-scale.ts `pngScale`): it draws at its pixels over this, in CSS px. */
  scale: number;
  /** Its own pixels across, as it draws. */
  width: number;
}

/** The script tag that carries a decision page's pictures' sizes, by address. */
export const PICTURES_TAG = "cawco-pictures";

/** The pieces a card draws in a well (the dashboard's Well.svelte). */
export const DECISION_WELLS = [
  "Image",
  "Diagram",
  "Canvas",
  "Preview",
  "Dials",
] as const satisfies readonly DecisionComponentName[];

/** The component a decision page's `root` is. */
export const DECISION_ROOT: DecisionComponentName = "Decisions";

/** A decision another names in `after`: its id on the same page, or `page#id` on another. */
export const AFTER_REF =
  /^(?:([a-z0-9][a-z0-9-]{0,62})#)?([a-z0-9][a-z0-9-]{0,62})$/u;

/**
 * The library over `renderers`, one per component, by name: the host page's
 * Svelte components, or nothing (`null`) where only the schema and the
 * prompt are read.
 */
export const decisionLibrary = <C>(
  renderers: Record<DecisionComponentName, C>
): Required<Library<C>> => {
  const define = <T extends z.ZodObject>(
    name: DecisionComponentName,
    description: string,
    props: T
  ) =>
    defineComponent({ name, description, props, component: renderers[name] });

  const caption = z.string().optional().describe("A line under it.");

  const Text = define(
    "Text",
    "Words, in one of the house text roles. Plain text.",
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
    "A short label in a status pair.",
    z.object({
      text: z.string(),
      tone: z.enum(VIEW_TONES).optional().describe('"neutral" when left out.'),
    })
  );
  const Image = define(
    "Image",
    "A picture: a file beside the program in your work folder, or an absolute path on your machine (a generate_image result). It draws at the size of the screen it was taken on: its pixels over the scale its PNG records in its pHYs (144 dpi for a capture at a device scale of 2; a file that records none draws 1 px to 1 CSS px). It fits the width of its slot, never past that size; pressed, it opens over the whole page at that size, even where that is wider than its card or the page, from its top-left corner, dragged to see the rest. When every option carries pictures, the options stand side by side at one scale, and the pictures in a Row stand at one height.",
    z.object({
      file: z.string().describe('Like "shots/hero.png".'),
      alt: z.string().describe("What it shows, in one sentence."),
      caption,
    })
  );
  const Diagram = define(
    "Diagram",
    "A Mermaid diagram, drawn on the house look: any type Mermaid has (flowchart, sequenceDiagram, gantt, stateDiagram-v2, erDiagram, classDiagram, mindmap, timeline…). For a choice whose options differ in a sequence of states their words leave hard to follow, each edge labelled by what the person does; never a screen, whose design is on the design graph.",
    z.object({
      mermaid: z
        .string()
        .describe(
          'Mermaid text, lines split with \\n: "flowchart LR\\nA --> B".'
        ),
      caption,
    })
  );
  const Canvas = define(
    "Canvas",
    "A drawing: a canvas artifact you made with artifact_create (kind canvas), shown at its own size.",
    z.object({
      artifact: z.string().describe("The canvas's id."),
      caption,
    })
  );
  const Preview = define(
    "Preview",
    "Another artifact of yours, live: a design graph's stories, a page, or a dev server's or a folder's preview. A design graph (artifact_create kind component) draws the project's real component in the card itself: the stories `stories` names, in that order (every story, in its file's order, when it names none), each laid out at the `width` named (else its story's viewport, else a 1280px desk's, as its graph lays it out) and drawn from its start as wide as what it draws, never scaled. A story names a viewport when what is judged is a whole screen, or a layout at a width; every other option's story names none. An option's media is one Preview of the story that mounts that option as the product composes it: the person operates it in the card, each press answered by its mock data. One wider than the room it has scrolls sideways in its well, and a card's options stand side by side only where every one fits at its width, else one under another at the card's full width. A page or a preview is a whole screen: with no `width` it takes the card's full width at a screen's 16:10 and lays itself out to it; with a `width` it stands at that width and that screen's own height, never scaled; a page taller than its place scrolls inside it.",
    z.object({
      artifact: z.string().describe("Its id."),
      caption,
      stories: z
        .array(z.string())
        .optional()
        .describe("A design graph's stories it shows, by their export names."),
      width: z.number().optional().describe("The width in px it is drawn at."),
    })
  );
  const Dials = define(
    "Dials",
    "Controls for values the person tunes rather than picks, drawn on the design graph's own dial controls in their own well. artifact_read answers them as the dials entry's value, by panel name and path, like {Card: {radius: 16}}.",
    z.object({
      name: z.string().describe('The panel\'s name, like "Card".'),
      config: z
        .record(z.string(), z.unknown())
        .describe(
          'Controls by name: a number as [default, min, max, step?] or a bare number, a colour as any CSS colour, a boolean, a string; {type: "select", options, default}, {type: "action", label}, {type: "pad", x: [default, min, max], y: [default, min, max]}; an object of controls as a heading over them; like {radius: [12, 0, 32], accent: "#e65d46"}.'
        ),
    })
  );
  // A piece of media, or words, wherever the page shows one. An option's go to the composer as data: option-pieces.ts holds a shape for each of these.
  const media: z.ZodType = z.lazy(() =>
    z.union([
      Image.ref,
      Diagram.ref,
      Canvas.ref,
      Preview.ref,
      Text.ref,
      Badge.ref,
      Row.ref,
      Column.ref,
    ])
  );
  const align = z
    .enum(["start", "center", "end", "stretch"])
    .optional()
    .describe('How the children sit across it; "stretch" when left out.');
  const Row = define(
    "Row",
    "Lays media side by side, wrapping where they do not fit.",
    z.object({
      children: z.array(media),
      justify: z
        .enum(["start", "center", "end", "spaceBetween"])
        .optional()
        .describe('"start" when left out.'),
      align,
    })
  );
  const Column = define(
    "Column",
    "Lays media one under another.",
    z.object({ children: z.array(media), align })
  );
  const Option = define(
    "Option",
    "One answer to a decision: an action, and what happens next if it is picked.",
    z.object({
      id: z.string().describe("Lowercase, never changed."),
      label: z.string().describe('The action, in a few words: "Hold them".'),
      next: z
        .string()
        .optional()
        .describe(
          'What happens next if it is picked, in one sentence, its downside in it where the options differ: "Finishes today; a customer may be charged twice."'
        ),
      recommended: z
        .boolean()
        .optional()
        .describe(
          "Your recommendation, on one option at most, its reason in `why`."
        ),
      media: z
        .array(media)
        .optional()
        .describe(
          "What shows it under its pick, when its words alone leave it unclear: a Diagram of its states and moves, a picture, or the real element live in a Preview. Each piece stands on the row the other options' pieces at the same place share, so pieces in the same order in every option compare side by side."
        ),
      // Kept in its place so a page written before 2026-12-25 still reads
      // by position: its cost is read into what happens next (decisions.ts
      // `nextOfOption`), and the hub refuses a new program that sets it.
      cost: z
        .string()
        .optional()
        .describe(
          "Left from older pages, read as part of `next`: pass null, and say the downside in `next`."
        ),
      current: z
        .boolean()
        .optional()
        .describe("What stands today: its card shows it as Current."),
      // Kept in its place for an older page's positions; never drawn, and
      // refused on a new program.
      builds: z
        .string()
        .optional()
        .describe(
          "Left from older pages and never drawn: pass null, and say the work in `next` where it should sway the pick."
        ),
      irreversible: z
        .boolean()
        .optional()
        .describe(
          "Picking it can't be undone, or reaches people beyond their machines: the card marks it."
        ),
    })
  );
  const Decision = define(
    "Decision",
    "One question the person picks on, as one card: the question, what waits on it and what changed since they left, your recommendation, its options, a note and what it shows. A press on an option picks it, a press on it again clears it, and the card stays open.",
    z.object({
      id: z
        .string()
        .describe("Lowercase, never changed: the pick is kept by it."),
      question: z
        .string()
        .describe(
          "The choice and what raised it, in one sentence: the card's headline."
        ),
      options: z.array(Option.ref).describe("2 to 5."),
      why: z
        .string()
        .optional()
        .describe(
          "Why you recommend the option you marked, in one sentence. The card marks that option Recommended and shows this right under the options."
        ),
      media: z
        .array(z.union([media, Dials.ref]))
        .optional()
        .describe(
          "What every option is judged against, shown last, under the options, the why and the note: the options always come right after the question."
        ),
      after: z
        .array(z.string())
        .optional()
        .describe(
          'The decisions this one depends on: an id on this page, or "page#id" on another.'
        ),
      multiple: z
        .boolean()
        .optional()
        .describe("Several options may be picked."),
      note: z
        .string()
        .optional()
        .describe(
          'What the note is for, a noun phrase its button finishes ("Add <note>") and its field asks for. Left out, it reads "Add a note".'
        ),
      // Optional to the parser only, so a page kept before kinds were required
      // still draws; the hub refuses a new or revised Decision without one.
      kind: z
        .string()
        .optional()
        .describe(
          "Required: what sort of choice it is, a kind's id from the Kinds your instructions list; the hub settles it by the project's decision rules. A look decision gives each option a picture (Image, Canvas, or a Preview of the element live), and may give itself one as media its options share; a design judged whole (a screen, a direction) is judged on the design graph."
        ),
      since: z
        .string()
        .optional()
        .describe(
          'One or two sentences: what they asked for, and only what changed or surprised you since. "You asked for no double charges. Since then 41 invoices turned up stuck half-sent." The page already shows the project.'
        ),
      doubt: z
        .string()
        .optional()
        .describe(
          'With `why`: what you are unsure of that would change your recommendation. "I couldn\'t confirm the provider deduplicates."'
        ),
      stopped: z
        .string()
        .optional()
        .describe(
          'What is stopped until they pick, in a sentence: "The migration is stopped."'
        ),
      goesOn: z
        .string()
        .optional()
        .describe(
          'What carries on meanwhile, in a sentence: "Tests keep running."'
        ),
    })
  );
  const Stage = define(
    "Stage",
    "One stage of a project's setup: what the board calls it, its kind, its look, and what it hooks.",
    z.object({
      name: z
        .string()
        .describe(
          'As the board reads it, plain words after the first letter: "Your call", "Waiting on reply".'
        ),
      kind: z.enum(STAGE_KINDS),
      icon: z
        .enum(STAGE_ICONS)
        .optional()
        .describe("Its mark's glyph, for what the stage is."),
      color: z
        .enum(STAGE_COLORS)
        .optional()
        .describe(
          "Its mark's colour: give stages of one kind of work one colour; none for a stage that needs none."
        ),
      hooks: z
        .record(z.string(), z.string())
        .optional()
        .describe(
          'Its stages.md hooks, kept as written: {runs: "writer"}, {after: "7d"}, {until: "post_at"}.'
        ),
      line: z
        .string()
        .optional()
        .describe('What its hooks do, in words: "Runs the writer".'),
    })
  );
  const Delegate = define(
    "Delegate",
    "One delegate type the project's stages run: kept unless the person removes it.",
    z.object({
      id: z.string().describe("Its type's name, as delegates/<id>.md."),
      name: z.string(),
      brief: z.string().describe("One line of its brief, from their words."),
      runs: z
        .string()
        .optional()
        .describe('Its harness and model: "Claude Code · Opus".'),
    })
  );
  const Setup = define(
    "Setup",
    "A project's setup (the project-setup skill), its one input: its name and what it is for as an editable title and description, its stages as a strip the person renames, re-kinds, restyles, reorders, adds to and removes from, and its delegates, each removable. The page's Send sets it up.",
    z.object({
      name: z.string(),
      aim: z
        .string()
        .describe(
          "What it is for and how its work is done, in your words: the seed of AGENTS.md."
        ),
      stages: z.array(Stage.ref),
      delegates: z.array(Delegate.ref).optional(),
      shape: z
        .string()
        .optional()
        .describe(
          'The shipped template the stages start from, or "own" when you drafted them.'
        ),
    })
  );
  const Section = define(
    "Section",
    "A heading over some decisions on the page.",
    z.object({
      title: z.string(),
      children: z.array(z.union([Decision.ref, Dials.ref, media])),
    })
  );
  const Decisions = define(
    "Decisions",
    "The page: its title, Caw, the count picked, Send picks. The root. A setup page holds one Setup, and its Send sets the project up.",
    z.object({
      title: z.string(),
      children: z.array(
        z.union([Section.ref, Decision.ref, Dials.ref, Setup.ref, media])
      ),
    })
  );

  return createLibrary({
    components: [
      Decisions,
      Section,
      Decision,
      Option,
      Image,
      Diagram,
      Canvas,
      Preview,
      Dials,
      Text,
      Badge,
      Row,
      Column,
      Setup,
      Stage,
      Delegate,
    ],
    root: DECISION_ROOT,
  });
};

// --- the prompt ----------------------------------------------------------------

/** One page, as the prompt shows it: two decisions and an edge. */
const EXAMPLE = `root = Decisions("Price the hosted plan", [shape, trial])
shape = Decision("shape", "Customers asked what a team of three pays: what should a customer pay for?", [seat, machine], "A machine is what the fleet costs to run.", [], [], false, null, "scope", "You asked to launch hosting this month. Three teams asked for a price since.", "I have no numbers on how many machines a team runs.", "The price page is stopped.", "Hosting keeps running free.")
seat = Option("seat", "Charge per seat", "Each person on the team pays; a solo builder with five machines pays once.", false, [], null, true)
machine = Option("machine", "Charge per machine", "Each machine that joins the fleet pays; a team on one machine pays once.", true)
trial = Decision("trial", "How long is the trial?", [week, month], "A month covers a whole project.", [], ["shape"], false, null, "scope")
week = Option("week", "A week", "People decide fast, too soon to finish a real project.")
month = Option("month", "A month", "Thirty days, then pay; revenue starts a month later.", true)`;

/** One revision, as the prompt shows it: a reworded decision and a new option, merged by name. */
const EDIT = `trial = Decision("trial", "How long is the free trial?", [week, month, quarter], "A month covers a whole project.", [], ["shape"], false, null, "scope")
quarter = Option("quarter", "A quarter", "Time for a team to settle in; a season of hosting unpaid.")`;

/**
 * What the prompt is generated with: no tools, no bindings, no built-in
 * functions (a page holds the agent's words and the person's picks, never
 * data), and the rules that keep picks by id and say how a revision merges
 * (lang-core's own edit-mode section speaks of filters and tabs, so it is off).
 */
export const decisionPromptOptions = (): PromptOptions => ({
  preamble:
    "You write a CawCo decision page: one OpenUI Lang program over CawCo's decision library, passed to artifact_create as `program` with `does: \"pick\"`, a `title` and an `ask` (or written as page.oui in your work folder, passed as `dir`). Revise it with artifact_update's `statements`: only the statements that change, merged by name. The program is openui-lang alone: no markdown fences, no explanations.",
  toolCalls: false,
  bindings: false,
  builtinFunctions: false,
  editMode: false,
  examples: [EXAMPLE, EDIT],
  additionalRules: [
    "Use a revision's statements for what changes only: a statement under an existing name replaces it, one under a new name is added, and the rest of the page stays as it was (the second example is a revision: a reworded decision and a new option). Use the existing names exactly. To remove a card, restate its parent without it; what only it referred to goes with it.",
    "Every Decision asks one question in plain words and has 2 to 5 Options, each an action with `next`, what happens next if it is picked, its downside in that sentence where the options differ, and `irreversible` when it can't be undone; the one you recommend is marked, and the Decision's why says why and its doubt what would change it: the card marks that option Recommended and shows the why under the options (A machine is what the fleet costs to run.), so the why never names the option again. A Decision's since says what they asked for and what changed since; its stopped and goesOn what waits on the pick. An Option's cost and builds are null: the hub refuses a new program that sets them. Order decisions so each comes after those it depends on. Decision and option ids are lowercase and never change: the person's pick is kept by them across revisions, and a new id starts unpicked.",
    'Every Decision names its kind, the 9th argument (pass [], [], false, null before it when the others are left out). A "look" Decision, about how something looks, gives every Option a picture in its media (Image, Canvas, or a Preview of the element live); a picture in the Decision\'s media too is media its Options share, drawn once below them. The hub refuses a look Decision that leaves some Options bare.',
    "Media sits in a card: an option's diagram, picture or live element in its Option's media, what the whole question shows in its Decision's media. No legends, no size or id captions. An option that is a small change to a real element (a size, a placement, one control's look) shows that element live: a Preview of the design graph story that draws the option. A design judged whole (a screen, a direction) opens on the design graph instead.",
    'after names what a decision depends on; one naming another page\'s decision ("page#id") links the two pages, and the Decisions tab says it on each ("After: …", "Unlocks: …"). A Section groups decisions under a heading. Leave them out when the decisions stand alone.',
    "Plain words everywhere: no URLs or markup; a CawCo link is a markdown link. Canvas and Preview name an artifact by its id; Image names a file.",
    'Write in the person\'s own language: letters, digits and punctuation of any script pass, and a right-to-left text starts from the right. Every sign is one the house face (Source Sans 3) draws. It draws the arrows (← → ↑ ↓ ↔ ⇧ and their kin), … · • – —, × ÷ ± ≈ ≠ ≤ ≥, « » ‹ › ′ ″, ° € £ ©, ✓ ✗ and the key symbols ⌘ ⌥ ⌃; it lacks ↩ ↵ ✕ ⎋ and every emoji. Say those in words ("Return", "Escape", "a paperclip"), and name an icon in words ("Attach"). The hub refuses a program holding a sign the house face lacks, naming its card and string.',
    'A Decision\'s note is what its note field asks for, a noun phrase its button finishes: "Add <note>". Leave it out for the plain "Add a note"; give it only when the pick needs a particular note ("a reason for the rollback").',
  ],
});
