/**
 * A story of a design graph's build mounted in an element: what a build
 * exports (host.ts `mountModule`) to the page that shows it, a Preview's own
 * document (preview-page.ts) or any page of the artifact's origin, for as
 * many stories as it asks in one document. None of the canvas page is in it:
 * no stage, no rig, no width's document.
 *
 * A page that draws other things beside the stories (`beside`: a decision
 * page) keeps its window and its own floats: a story's frame there grows
 * round what it paints in place, and a menu, a popover or a sheet it opens
 * stands over the page, as it stands over the app.
 *
 * A story mounts by the canvas page's own rules (story-ready.ts, body.ts):
 * its args over its meta's, inside its decorators, its meta's and the
 * project's preview file's, its loaders and its `beforeEach` run first, by
 * its framework's adapter; its body as wide as the width asked,
 * whatever the window, and cut to its crop. Two stories of one states file
 * share its modules in one document: a page never draws two there that seed
 * them (hub artifacts/drawn-in-page.ts).
 *
 * A story with a play stands as the play leaves it, as its agent's picture
 * of it does: mounted at the state the play starts from, played (played.ts,
 * which only such a story loads), and then handed over.
 */

import { type Scheme, type StoryCrop, storyRefOf } from "@cawco/core/stage";
import { holdAway } from "./away";
import {
  type BodyGround,
  bodyGroundIn,
  drawingBody,
  heightless,
  markBody,
  STORY_CSS,
  standInBody,
  wearScheme,
} from "./body";
import { type CropHeld, holdCrop } from "./ink";
import { CUT_FRAME, type Holding, holdLayers, layersOf } from "./layers";
import {
  type Adapter,
  type PlayFn,
  type SectionModule,
  type StoryStands,
  untilArrived,
} from "./page";
import type { PlayOn, playMounted } from "./played";
import { csfOf, StoryPreparer, storySpec, writtenArgs } from "./story-ready";

/** What a build hands its mount: its adapter (host.ts `ADAPTER`), what every story stands in, and each story's own code, by its states file then its name. */
export interface BuiltLoads {
  adapter: () => Promise<Adapter>;
  /** What a story's play is run with (played.ts). */
  play: () => Promise<{ playMounted: typeof playMounted }>;
  /** The app's global styles, in order, then the project's preview file. */
  shared: () => Promise<StoryStands>;
  stories: Record<string, Record<string, () => Promise<SectionModule>>>;
}

/** A story asked of a build. */
interface StoryAsk {
  /** The function a story that answers its design's pick is handed as its `answer` (answer.ts); none for any other. */
  answer?: ((value: unknown) => void) | undefined;
  /** The args a direction sets, over the story's own. */
  args?: Readonly<Record<string, unknown>> | undefined;
  /** The page draws other things beside it: no layer it opens grows its frame. */
  beside?: boolean;
  /** Hears what the story throws once it stands (an effect, a press); one thrown as it mounts refuses the mount. */
  failed?: (error: unknown) => void;
  /** Hears its drawing measured again, and whether it has come to rest once (layers.ts `Holding`). */
  holding?: Holding;
  /** Hears it mounted and its play about to run: it stands once that has landed, which waits on the browser drawing frames of it. */
  playing?: () => void;
  scheme: Scheme;
  /** `file:Story`, or `Story` alone where one states file of the build has it. */
  story: string;
  /** The width its body is laid out at, px: the one its design graph lays it out at (core `BuiltWidths`), or the one the view names. */
  width: number;
}

/** The args `ask` sets over its story's own: a direction's, and what it answers its design's pick with. */
const askedArgs = ({ answer, args }: StoryAsk): Record<string, unknown> => ({
  ...args,
  ...(answer ? { answer } : {}),
});

/** A story standing in the element it was asked into. */
export interface MountedStory {
  /** How wide it shows, px: its crop's cut, else what it and its layers draw, as last measured. */
  across: () => number;
  /** How much of its height came of its window alone, px (layers.ts `LayersHeld`). */
  added: () => number;
  /** What it mounts into, `width` px wide. */
  body: HTMLElement;
  /** What its frame is cut to, and when it has found it (ink.ts `CropHeld`); null for the whole of it. */
  crop: (Pick<CropHeld, "found"> & StoryCrop) | null;
  /** What stands in the element asked: its body cut to its crop, grown round what it shows past it. */
  frame: HTMLElement;
  /** Measured now: its frame grown round what it shows. */
  measure: () => void;
  /** Taken down, and what its `beforeEach` gave to clean up run. */
  unmount: () => Promise<void>;
  /** Drawn in `scheme` from now on. */
  wear: (scheme: Scheme) => void;
}

export type MountStory = (
  into: HTMLElement,
  ask: StoryAsk
) => Promise<MountedStory>;

/** Its code didn't load (`load`), it threw as it was made ready or mounted (`threw`, the error its `cause`), or its play did (`play`). */
export class StoryRefused extends Error {
  readonly kind: "load" | "play" | "threw";
  constructor(
    message: string,
    { cause, kind }: { cause?: unknown; kind: StoryRefused["kind"] }
  ) {
    super(message, { cause });
    this.kind = kind;
  }
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A frame and the body a story mounts into. */
function madeFrame(): Pick<MountedStory, "body" | "frame"> {
  const frame = document.createElement("div");
  frame.className = "cawco-column-frame";
  const body = drawingBody(document);
  frame.append(body);
  return { frame, body };
}

/** Story `name`'s play, and the story it starts at: its `from`, else itself; null for one with none. */
function playOf(
  { module: mod, SHEET }: SectionModule,
  name: string
): { play: PlayFn; start: string } | null {
  const csf = csfOf(mod, name);
  if (!csf?.play) {
    return null;
  }
  const from = csf.from ?? SHEET.stories.find((one) => one.name === name)?.from;
  const start = from ? String(from) : name;
  if (!(start in mod)) {
    throw new StoryRefused(`It starts from ${start}, which isn't here.`, {
      kind: "play",
    });
  }
  return { play: csf.play, start };
}

/** A story just mounted in `body` held in its frame: as tall as its screen where it has a width and no height of its own, as it fills a window; cut to its `crop`; and grown round what it opens. */
function frameHeld(
  { body, frame }: Pick<MountedStory, "body" | "frame">,
  crop: StoryCrop | null,
  { beside = false, holding }: StoryAsk
) {
  if (heightless(body)) {
    body.style.blockSize = "100dvh";
  }
  const cut = crop ? holdCrop(frame, body, crop, beside) : null;
  return { cut, held: holdLayers(frame, body, holding, beside) };
}

/** The mount a build exports: one per document, whatever it is asked. */
export function storyMounter(loads: BuiltLoads): MountStory {
  const preparer = new StoryPreparer((error) => console.error(error));
  // The document's own part, as the build's file loads: the bodies' rules, ahead of the project's sheets, and what every story stands on on its way.
  const style = document.createElement("style");
  style.dataset.cawcoCanvas = "";
  style.textContent = STORY_CSS;
  document.head.prepend(style);
  const ground = Promise.all([loads.adapter(), loads.shared()]);
  // Its failure is each story's that asks for it.
  ground.catch(() => undefined);
  let framesHeld = false;
  /** Each mount, after the one asked before it: a story is made ready on what its own `beforeEach` left. */
  let turn: Promise<unknown> = Promise.resolve();
  let bodies: BodyGround | undefined;

  /** The states file and name `ref` names in this build. */
  const found = (ref: string): { file: string; name: string } => {
    const { file, story: name } = storyRefOf(ref);
    const holder = Object.entries(loads.stories).find(
      ([each, own]) =>
        (file === undefined || each === file) && Object.hasOwn(own, name)
    )?.[0];
    if (holder === undefined) {
      throw new StoryRefused(`This build has no story ${ref}.`, {
        kind: "load",
      });
    }
    return { file: holder, name };
  };

  /** The story `played` names, just mounted as `drawn` in `body`, played to where its play leaves it; what stops it refuses the mount as the play's. */
  const playedOut = async (
    { play }: { play: PlayFn },
    ask: StoryAsk,
    on: Omit<PlayOn, "beside" | "layers">
  ): Promise<void> => {
    try {
      ask.playing?.();
      const { playMounted: run } = await loads.play();
      await run(play, {
        ...on,
        beside: ask.beside ?? false,
        layers: () => layersOf(on.body),
      });
    } catch (error) {
      throw new StoryRefused(messageOf(error), { cause: error, kind: "play" });
    }
  };

  const mountNow = async (
    into: HTMLElement,
    ask: StoryAsk,
    { file, name }: { file: string; name: string },
    section: SectionModule,
    [adapter, stands]: [Adapter, StoryStands]
  ): Promise<MountedStory> => {
    const { module: mod, SHEET } = section;
    const story = SHEET.stories.find((one) => one.name === name);
    if (!story) {
      throw new StoryRefused(`${file} has no story ${name}.`, { kind: "load" });
    }
    const played = playOf(section, name);
    const start = played?.start ?? name;
    const given: (() => unknown)[] = [];
    const cleanup = preparer.cleanupOf(given);
    const { frame, body } = madeFrame();
    /** What stands so far, taken down in turn, the last first. */
    const undo: (() => unknown)[] = [cleanup];
    const down = async () => {
      for (const one of undo.splice(0).toReversed()) {
        await one();
      }
    };
    try {
      await preparer.tidied();
      const args = { ...writtenArgs(mod, start), ...askedArgs(ask) };
      const spec = storySpec(file, mod, start, args, stands);
      const loaded: Record<string, unknown> = {};
      await preparer.prepare(mod, start, spec, loaded, given);
      bodies ??= bodyGroundIn([
        ...document.styleSheets,
        ...document.adoptedStyleSheets,
      ]);
      const { args: over, beside = false, width } = ask;
      const on = bodies;
      const wear = (scheme: Scheme) => {
        wearScheme(body, scheme, on);
        markBody(body, {
          file,
          story,
          scheme,
          width,
          interaction: "rest",
          args: over ? { ...over } : undefined,
        });
      };
      wear(ask.scheme);
      if (beside) {
        standInBody(frame);
        if (!framesHeld) {
          // Its page's frames are held while its pane is away, as a build's own page holds its own.
          framesHeld = true;
          holdAway(window);
        }
      }
      body.style.inlineSize = `${width}px`;
      into.append(frame);
      undo.push(() => frame.remove());
      // What it throws as it mounts refuses the mount; once it stands, its asker hears it.
      const thrown: unknown[] = [];
      let hear = (error: unknown): void => {
        thrown.push(error);
      };
      const drawn = adapter.mountStory(body, spec, (error) => hear(error));
      undo.push(() => drawn.unmount());
      // Measured below, so in the page first: what it awaits may be on its way.
      await untilArrived(drawn);
      if (thrown.length > 0) {
        throw thrown[0];
      }
      hear = (error) => ask.failed?.(error);
      const { crop } = story;
      const { cut, held } = frameHeld({ body, frame }, crop, ask);
      undo.push(() => cut?.release(), held.release);
      if (played) {
        await playedOut(played, ask, {
          args: spec.args,
          body,
          loaded,
          update: drawn.update,
        });
      }
      return {
        across: () =>
          CUT_FRAME in frame.dataset ? frame.offsetWidth : held.across(),
        added: held.added,
        body,
        crop: crop && cut ? { ...crop, found: cut.found } : null,
        frame,
        measure: held.now,
        unmount: down,
        wear,
      };
    } catch (error) {
      await down();
      throw error instanceof StoryRefused
        ? error
        : new StoryRefused(messageOf(error), { cause: error, kind: "threw" });
    }
  };

  /** Story `at`'s own code, after the app's styles and the preview file, as the app's own imports stack them. */
  const loaded = async (at: {
    file: string;
    name: string;
  }): Promise<[SectionModule, [Adapter, StoryStands]]> => {
    try {
      const shared = await ground;
      const section = await loads.stories[at.file]?.[at.name]?.();
      if (section) {
        if (csfOf(section.module, at.name)?.play) {
          // Asked for now: it is needed once the story stands. Its failure is the play's, which asks again.
          loads.play().catch(() => undefined);
        }
        return [section, shared];
      }
    } catch (error) {
      throw new StoryRefused(messageOf(error), { cause: error, kind: "load" });
    }
    throw new StoryRefused(`${at.file} has no story ${at.name}.`, {
      kind: "load",
    });
  };

  return (into, ask) => {
    // Its code is fetched at once; it mounts in its turn, so what stands in `into` stands in the order asked.
    const at = Promise.try(() => found(ask.story));
    const code = at.then(loaded);
    code.catch(() => undefined);
    const mine = turn.then(async () => {
      const [section, shared] = await code;
      return await mountNow(into, ask, await at, section, shared);
    });
    turn = mine.catch(() => undefined);
    return mine;
  };
}
