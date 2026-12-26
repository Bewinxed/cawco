/**
 * What a daemon's render of a design graph says an agent (agent
 * stage-render.ts, core stage.ts `StageRendered`), and a read of sections
 * a browser was drawing as it answered: where its sweep stood
 * when its limit came, each section it did not draw and the read that draws
 * it, and the refusal when the one state asked never drew. Each names the
 * read to make next, never the same read again.
 */
import type {
  FramesAlike,
  PartStood,
  PartUse,
  SectionUndrawn,
  StageFramework,
  StripRead,
  SweepAt,
} from "../stage";

/** A read that draws one section alone: a state read of its first story. */
const readAlone = (first: string | null): string =>
  first
    ? `{ render: true, state: { story: "${first}" } } draws it alone`
    : "it has no stories to draw";

/** A box as an answer says it: its size, and its corner in the frame's picture. */
const boxSaid = ({ h, w, x, y }: PartStood["box"]): string =>
  `${Math.round(w)}×${Math.round(h)} at ${Math.round(x)},${Math.round(y)}`;

/** A curve as an answer says it: one written as its points (a spring's `linear(…)`), by how many. */
const easingSaid = (easing: string): string =>
  easing.startsWith("linear(")
    ? `linear() of ${easing.split(",").length} points`
    : easing;

/** A component as an answer says it: its name and file, and where the project calls it. */
const componentSaid = ({ at, file, name }: PartUse): string =>
  `${name} (${file})${at ? `, called at ${at}` : ""}`;

/** One use of a name several share: how it is named alone, then what tells it apart. */
const useSaid = (name: string, at: number, one: PartStood): string =>
  `${name}#${at + 1}: ${boxSaid(one.box)}${one.component?.at ? `, called at ${one.component.at}` : ""}${one.text ? `, "${one.text}"` : ""}`;

const FRAMEWORK_NAMES: Record<StageFramework, string> = {
  svelte: "Svelte",
  vue: "Vue",
  react: "React",
  solid: "Solid",
  preact: "Preact",
};
/** `Svelte or React`. */
const eitherOf = (frameworks: readonly StageFramework[]): string =>
  new Intl.ListFormat("en", { type: "disjunction" }).format(
    frameworks.map((one) => FRAMEWORK_NAMES[one])
  );

export const stageRenderWords = {
  /** A read's asks its state's page answers nothing to: a stage served by a daemon from before them. */
  pageOlder: (story: string, asked: "part" | "strip") =>
    `State ${story} was drawn, but its page answers no ${asked}: the stage's page predates it. Update the daemon on the workspace's machine, then read again.`,
  /** `state.part` names nothing drawn: what it may name. */
  noPart: (story: string, name: string, parts: readonly string[]) =>
    `${name} is no component and matches no selector drawn in ${story}. Its components: ${[...new Set(parts)].join(", ") || "none"}. state.part also takes a CSS selector, or { x, y } in the frame's picture.`,
  /** `state.part` names several: each as it is named alone. */
  partInSeveral: (story: string, name: string, uses: readonly PartStood[]) =>
    `${name} stands ${uses.length} times in ${story}. Name one in state.part:\n${uses
      .map((one, at) => `- ${useSaid(name, at, one)}`)
      .join("\n")}`,
  /** `state.part`'s point falls on nothing the frame draws. */
  nothingAt: (story: string, x: number, y: number) =>
    `Nothing of ${story} stands at ${x},${y}: a point counts CSS px from the corner of the frame's picture.`,
  /** A part found that doesn't show. */
  partUnseen: (story: string, el: string) =>
    `${el} stands in ${story} and none of it shows: it is hidden, or has no box.`,
  /** A part that stands past what its frame's picture holds. */
  partOutside:
    "The part stands outside its frame's picture (scrolled or placed past it): nothing of it shows there.",
  /** The part a read asked for: what it is, where it stands and where it is written. */
  part: ({ box, component, el, source, text }: PartStood): string =>
    `The part asked: ${el}, ${boxSaid(box)}${text ? `, "${text}"` : ""}. Written at ${source ?? "no place the stage's build marks"}${component ? `, in ${componentSaid(component)}` : ""}.`,
  /** A strip in words: how long the motion runs and where each picture stands in it, then each animation with its values there. */
  strip: ({ clips, gone, length, points }: StripRead): string[] =>
    clips.length === 0
      ? [
          `Nothing moves as this state is reached${gone ? `, but ${gone} ${gone === 1 ? "animation" : "animations"} on what had left by its end` : ""}: the picture is the state at rest.`,
        ]
      : [
          `Its motion runs ${length} ms, pictured at ${points.map((one) => `${one} ms`).join(", ")}; each animation, with its values at those points:`,
          ...clips.map(
            (one) =>
              `- ${one.el}${one.source ? ` (${one.source})` : ""}, ${one.name}, ${one.loops ? `every ${one.duration} ms` : `${one.start} to ${one.start + one.duration} ms`}, ${easingSaid(one.easing)}: ${one.values.map((value) => `${value.property} ${value.at.join(" → ")}`).join("; ")}`
          ),
          ...(gone
            ? [
                `${gone} more ran on what had left the drawing by its end, which nothing can hold.`,
              ]
            : []),
        ],
  /** A layout read whose state stood posed and whose page answered no guides: a stage served by a daemon older than the guides. */
  layoutUnread: (story: string) =>
    `State ${story} was drawn, but its page laid no alignment guides over it: the stage's page predates them. Update the daemon on the workspace's machine, then read again.`,
  /** A Compare picture whose state stood posed and whose page read no parts off it: a stage served by a daemon older than the read. */
  partsUnread: (story: string) =>
    `State ${story} was drawn, but its page read no parts off it to compare: the stage's page predates that read. Update the daemon on the workspace's machine, then compare again.`,
  /** A states file's weight, as a measurement: what its page loaded. */
  weight: (modules: number, bytes: number) =>
    `It loads ${modules} ${modules === 1 ? "module" : "modules"}, ${bytes} bytes.`,
  /** A story whose drawing threw on a page, as the stage tells its agent: the story by its export, then the browser's error. */
  storyThrew: (story: string, message: string) =>
    `Story ${story} threw as it drew: ${message}`,
  /** A story whose component file `file` could be any of a project's frameworks: an index that hands the component on, say. */
  frameworkUnsaid: (file: string, among: readonly StageFramework[]) =>
    `${file} could be ${eitherOf(among)}. Import the component from its own file.`,
  /** A story whose JSX component file `file` the project's config gives to none, or to more than one, of its JSX frameworks. */
  jsxUnsaid: (file: string, among: readonly StageFramework[], config: string) =>
    `${file} could be ${eitherOf(among)}. Set include for each in ${config}.`,
  /** A story whose component still awaited what it draws with when the reader's wait for it ended (agent canvas page.ts `untilArrived`). */
  stillAwaits: (seconds: number) =>
    `Nothing of it was drawn after ${seconds} s: its component awaits something that has not answered.`,
  /** An error met where the person's panel or a Preview draws a design's build, in the frame that draws `stories`; none where its states file didn't load. */
  buildThrew: (stories: readonly string[], message: string) =>
    stories.length > 0
      ? `Threw as ${stories.join(", ")} was drawn: ${message}`
      : `Its states file didn't load: ${message}`,
  /** Where a sweep stood in a section, as the clause after "it was still". */
  step: (at: SweepAt): string => {
    switch (at.step) {
      case "load":
        return "loading its states file";
      case "draw":
        return "reading its stories in the rig";
      case "probe":
        return "reading its stories' hover, focus and pressed states";
      case "move":
        return `playing ${at.story ?? "a story"}'s move`;
      case "post":
        return "posting its report";
      default:
        return at.step satisfies never;
    }
  },
  /** The head of a render answer's sections its sweep took and did not draw: its page went quiet, or its read was let go, first. */
  undrawnHead:
    "Sections this read stopped before drawing, its page gone quiet or the read let go (the report above has each as its last draw left it):",
  /** One section the sweep took and did not draw, and the read that draws it. */
  undrawn: (one: SectionUndrawn, plansRead: boolean) =>
    `- ${one.file}: ${one.at ? `it was still ${stageRenderWords.step(one.at)}` : "not begun"}${plansRead ? `; ${readAlone(one.first)}` : ""}.`,
  /** Said once with the undrawn sections when the page's plan could not be read: their first stories are not known, which is not that they have none. */
  plansUnread:
    "The page's plan of each section's first story could not be read, so the first story of each section below is not named: read its states file for it, then draw it alone with a state read.",
  /** The sections a state read left to their last draw: it draws its own section alone. */
  notAsked: (others: readonly SectionUndrawn[]) =>
    `This state read drew its own section alone; the others stand as their last draw left them, each drawn alone by a state read of its first story: ${others.map((one) => `${one.file}${one.first ? ` (${one.first})` : ""}`).join(", ")}.`,
  /**
   * A state read naming `story` bare where states files `files` each export
   * it: the `file:Story` form `state.story` takes, one per file, ready to
   * send (hub routes.ts `STATE_ASK` accepts each).
   */
  storyInSeveral: (story: string, files: readonly string[]) =>
    `${story} is a story of ${files.length} states files on this design graph. Name the one to read with its file in state.story: ${files.map((file) => `{ story: "${file}:${story}" }`).join(" or ")}.`,
  /**
   * A state read whose own section did not finish drawing before its page
   * went quiet or the read was let go: where it stood, and what to do.
   */
  stateUndrawn: (state: string, at: SweepAt | null) =>
    `State ${state}'s section did not finish drawing${at ? `: its page went quiet while it was still ${stageRenderWords.step(at)} in ${at.file}` : ": its page went quiet before it began it"}. Read the design graph without render to see its stage's errors, or split its states file in two (each a section of the design graph, with its own moves), then read the state again.`,
  /** A state asked of a states file whose module the page doesn't hold: why its load failed, where it did. */
  sectionUnloaded: (file: string, message: string | null) =>
    `${file} did not load${message === null ? "." : `: ${message}`}`,
  /** A state read of a story no browser has drawn. */
  storyUndrawn: (story: string) =>
    `No frame of ${story} is drawn: read with render: true to draw it now.`,
  /** A state read of an interaction its story's CSS has no rule for, where the story is drawn as asked: those it has. */
  interactionUnreached: (
    story: string,
    asked: string,
    reached: readonly string[]
  ) => `${story} has no ${asked} frame: its CSS reaches ${reached.join(", ")}.`,
  /** Where a frame is drawn, as an answer names it: its width and scheme, and its direction where the design has any. */
  drawnAt: (width: number, scheme: string, direction: string | null) =>
    `${width}px ${scheme}${direction === null ? "" : ` in ${direction}`}`,
  /** A state read that names a width, scheme or direction the last draw does not hold: each the story is drawn at ({@link stageRenderWords.drawnAt}), and the read that draws the one asked. */
  placeUndrawn: (story: string, drawn: readonly string[]) =>
    `This read answers from the last draw, which has ${story} at ${drawn.join(", ")}. Send the same state with render: true to draw it as asked.`,
  /** A state its story's play did not bring: what stopped it. */
  playFailed: (story: string, message: string) =>
    `${story} has no picture: its play stopped before its end. ${message}`,
  /** A posed state whose fonts or animations were still going as its page went quiet (agent frame-picture.ts `poseState`). */
  unsettled: (state: string) =>
    `State ${state} did not settle: its fonts or animations are still going.`,
  /** The sections a browser was drawing as a read answered, past the read's wait for them (hub component.ts `drawingUnseen`). */
  /** States files the stage's own page has not read as they stand and is not reading: the read's reader did not reach them. */
  unopened: (files: readonly string[]) =>
    `Not read as ${files.length === 1 ? "it stands" : "they stand"}: ${files.join(", ")}. The daemon's page of this canvas has not read ${files.length === 1 ? "it" : "them"} since ${files.length === 1 ? "it" : "they"} changed; read again to have it read ${files.length === 1 ? "it" : "them"}.`,
  drawing: (files: readonly string[]) =>
    `The daemon's page of this canvas is reading ${files.join(", ")} now and has not posted ${files.length === 1 ? "it" : "them"}: ${files.length === 1 ? "its" : "their"} frames read unseen until it does, within seconds. Read again.`,
  /** A move whose animations were still running when its wait for them ended (core `MoveRender.stillRunning`): what its report holds was read mid-motion. */
  moveUnsettled: (running: number) =>
    `${running} ${running === 1 ? "animation was" : "animations were"} still running when this move's wait for them ended: its read and its picture were taken mid-motion.`,
  /** Stories that differ in nothing but their width (core `RenderReport.widthOnly`): one state, drawn at each width by the design graph's View. */
  widthOnly: (stories: readonly string[]) =>
    `${stories.join(", ")} differ in nothing but their width: they are one state. Keep one story and let the design graph draw it at each width the person picks; a whole screen or a layout with one production width names it once, on the meta's parameters.viewport.`,
  /** A label holding a word of code (core `RenderReport.codeNamed`). */
  codeNamed: (story: string, word: string) =>
    `${story}'s label says ${word}, a word of code: write it as the sentence the person would say about the situation.`,
  /** Frames that draw the same picture (core `framesAlike`). */
  alike: (one: FramesAlike) =>
    `${one.stories.join(", ")} draw the same picture at ${one.width} px: keep the one that helps the person judge, or make what tells them apart show.`,
  /** A list cut where more stood past it: the notice that ends it, naming what the rest are ("deltas", "errors", "interactions it could not force"). */
  andMore: (more: number, what: string) => `and ${more} more ${what}`,
  /** A frame whose body held more elements than a reading walks (agent canvas measure.ts `ELEMENTS_READ`): its parts, its look and its states' deltas are of the first `read` only. */
  elementsRead: (read: number, of: number) => `${read} of ${of} elements read`,
  /** A read of the stage that waited while it showed life, until it went `quiet` seconds with no answer, no output and no CPU time spent (agent stage.ts `askStage`): what it was to do, and how long it waited in all. */
  stoppedMoving: (what: string, quiet: number, waited: number) =>
    `The stage did not ${what}: it went quiet for ${quiet} s, after ${Math.round(waited)} s of waiting. Its errors, if any, stand in the canvas's stage state; read the canvas again to retry.`,
  /** A sheet's host that went quiet for `quiet` seconds without answering its health (agent stage.ts `looked`): the crash it is started again for. */
  healthQuiet: (path: string, quiet: number) =>
    `it went quiet for ${quiet} s without answering ${path}`,
  /** A warm-up's canvas page whose stage ended before it answered (agent stage.ts `walkedAsEmbed`). */
  warmEnded: "its stage ended before its canvas page answered",
  /** A warm-up's canvas page that went quiet for `quiet` seconds without answering. */
  warmQuiet: (quiet: number) =>
    `its canvas page went quiet for ${quiet} s without answering`,
  /** A read of the stage whose process ended before it answered (agent stage.ts `askStage`): what it was to do. */
  endedAsked: (what: string) =>
    `The stage did not ${what}: it ended before it answered. Read the canvas again to start it.`,
  /**
   * A read of the stage whose request got no answer at all, its connection
   * refused or cut (agent stage.ts `askStage`): what it was to do, the
   * address it went to and the way there, and the connection's own error.
   */
  unanswered: (what: string, at: string, cause: string) =>
    `The stage did not ${what}: its request to ${at} got no answer (${cause}).`,
  /** {@link stageRenderWords.unanswered}'s address: the stage's port inside its boundary, reached through the daemon's bridge into that boundary's network. */
  bridged: (port: number, boundary: string) =>
    `port ${port} in ${boundary}'s boundary, through the daemon's bridge into its network`,
  /** {@link stageRenderWords.unanswered}'s address where boundaries share the host's network (macOS). */
  loopback: (port: number) => `port ${port} on this machine's loopback`,
  /** The daemon's kept page of a canvas closed under a read (its stage slept or started again, or its browser ended): the next read opens another. */
  readerGone:
    "The daemon's page reading this canvas closed while it read (its stage slept or started again, or its browser ended). Read again: the next read opens a new one.",
  /** The page itself never loaded: it went quiet first. */
  notLoaded:
    "The stage's page did not load: its stage is up but stopped serving it. Read the design graph without render to see its stage's state and errors.",
};
