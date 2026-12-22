/**
 * A story of a design graph's build mounted in an element: what a build
 * exports (host.ts `mountModule`) to the page that shows it, a Preview's own
 * document (preview-page.ts) or any page of the artifact's origin, for as
 * many stories as it asks in one document. None of the canvas page is in it:
 * no stage, no rig, no width's document.
 *
 * A story mounts by the canvas page's own rules (story-ready.ts, body.ts):
 * its args over its meta's, inside its decorators, its meta's and the
 * project's preview file's, its loaders and its `beforeEach` run first, by
 * the project's framework's adapter; its body as wide as the width asked,
 * whatever the window, and cut to its crop.
 */

import { type Scheme, type StoryCrop, storyRefOf } from "@cawco/core/stage";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import {
  type BodyGround,
  bodyGroundIn,
  heightless,
  markBody,
  STORY_CSS,
  wearScheme,
} from "./body";
import { holdCrop } from "./ink";
import { CUT_FRAME, type Holding, holdLayers } from "./layers";
import type { Adapter, SectionModule, StoryStands } from "./page";
import { csfOf, StoryPreparer, storySpec, writtenArgs } from "./story-ready";

/** What a build hands its mount: its framework's adapter, what every story stands in, and each story's own code, by its states file then its name. */
export interface BuiltLoads {
  adapter: () => Promise<Adapter>;
  /** The app's global styles, in order, then the project's preview file. */
  shared: () => Promise<StoryStands>;
  stories: Record<string, Record<string, () => Promise<SectionModule>>>;
}

/** A story asked of a build. */
interface StoryAsk {
  /** The args a direction sets, over the story's own. */
  args?: Readonly<Record<string, unknown>> | undefined;
  /** Hears what the story throws once it stands (an effect, a press); one thrown as it mounts refuses the mount. */
  failed?: (error: unknown) => void;
  /** Hears its drawing measured again, and whether it has come to rest once (layers.ts `Holding`). */
  holding?: Holding;
  scheme: Scheme;
  /** `file:Story`, or `Story` alone where one states file of the build has it. */
  story: string;
  /** The width its body is laid out at, px: the one its design graph lays it out at (core `BuiltWidths`), or the one the view names. */
  width: number;
}

/** A story standing in the element it was asked into. */
export interface MountedStory {
  /** How wide it shows, px: its crop's cut, else what it and its layers draw, as last measured. */
  across: () => number;
  /** How much of its height came of its window alone, px (layers.ts `LayersHeld`). */
  added: () => number;
  /** What it mounts into, `width` px wide. */
  body: HTMLElement;
  /** What its frame is cut to; null for the whole of it. */
  crop: StoryCrop | null;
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

/** Its code didn't load (`load`), it would share seeded state with another that stands (`shared`), or it threw as it was made ready or mounted (`threw`, the error its `cause`). */
export class StoryRefused extends Error {
  readonly kind: "load" | "shared" | "threw";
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
  const body = document.createElement("div");
  body.className = "cawco-frame-body cawco-stage-drawing";
  body.toggleAttribute("data-stage-drawing", true);
  frame.append(body);
  return { frame, body };
}

/** The mount a build exports: one per document, whatever it is asked. */
export function storyMounter(loads: BuiltLoads): MountStory {
  const preparer = new StoryPreparer((error) => console.error(error));
  /** Each mount, after the one asked before it: a story is made ready on what its own `beforeEach` left. */
  let turn: Promise<unknown> = Promise.resolve();
  let started: Promise<[Adapter, StoryStands]> | undefined;
  let ground: BodyGround | undefined;
  /** The one story of each states file that seeds module state now, and how many of it stand. */
  const seeding = new Map<string, { mounts: number; story: string }>();

  /** The document's own part, once: the bodies' rules, ahead of the project's sheets, and the build's loads begun. */
  const start = (): Promise<[Adapter, StoryStands]> => {
    if (!started) {
      const style = document.createElement("style");
      style.dataset.cawcoCanvas = "";
      style.textContent = STORY_CSS;
      document.head.prepend(style);
      started = Promise.all([loads.adapter(), loads.shared()]);
    }
    return started;
  };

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

  /**
   * Story `story` of `file` taken as the one that seeds its modules: two
   * stories of one states file share its modules in one document, so a
   * second that seeds them would write over what the first drew, and is
   * refused while the first stands. Answers the hold's end.
   */
  const seeds = (file: string, story: string): (() => void) => {
    const held = seeding.get(file) ?? { mounts: 0, story };
    if (held.story !== story) {
      throw new StoryRefused(stageRenderWords.seedShared, { kind: "shared" });
    }
    held.mounts += 1;
    seeding.set(file, held);
    return () => {
      held.mounts -= 1;
      if (held.mounts === 0) {
        seeding.delete(file);
      }
    };
  };

  const mountNow = async (
    into: HTMLElement,
    ask: StoryAsk,
    { file, name }: { file: string; name: string },
    { module: mod, SHEET }: SectionModule,
    [adapter, stands]: [Adapter, StoryStands]
  ): Promise<MountedStory> => {
    const story = SHEET.stories.find((one) => one.name === name);
    if (!story) {
      throw new StoryRefused(`${file} has no story ${name}.`, { kind: "load" });
    }
    const unseed = csfOf(mod, name)?.beforeEach?.length
      ? seeds(file, name)
      : undefined;
    const given: (() => unknown)[] = [];
    const cleanup = preparer.cleanupOf(given);
    const { frame, body } = madeFrame();
    /** What stands so far, taken down in turn, the last first. */
    const undo: (() => unknown)[] = [() => unseed?.(), cleanup];
    const down = async () => {
      for (const one of undo.splice(0).toReversed()) {
        await one();
      }
    };
    try {
      await preparer.tidied();
      const args = { ...writtenArgs(mod, name), ...ask.args };
      const spec = storySpec(file, mod, name, args, stands);
      await preparer.prepare(mod, name, spec, {}, given);
      ground ??= bodyGroundIn([
        ...document.styleSheets,
        ...document.adoptedStyleSheets,
      ]);
      const { args: over, width } = ask;
      const on = ground;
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
      if (thrown.length > 0) {
        throw thrown[0];
      }
      hear = (error) => ask.failed?.(error);
      // A story with a width and no height of its own is drawn as tall as its screen, as it fills a window.
      if (heightless(body)) {
        body.style.blockSize = "100dvh";
      }
      const { crop } = story;
      if (crop) {
        undo.push(holdCrop(frame, body, crop));
      }
      const held = holdLayers(frame, body, ask.holding);
      undo.push(held.release);
      return {
        across: () =>
          CUT_FRAME in frame.dataset ? frame.offsetWidth : held.across(),
        added: held.added,
        body,
        crop,
        frame,
        measure: held.now,
        unmount: down,
        wear,
      };
    } catch (error) {
      await down();
      throw new StoryRefused(messageOf(error), { cause: error, kind: "threw" });
    }
  };

  /** Story `at`'s own code, after the app's styles and the preview file, as the app's own imports stack them. */
  const loaded = async (at: {
    file: string;
    name: string;
  }): Promise<[SectionModule, [Adapter, StoryStands]]> => {
    try {
      const shared = await start();
      const section = await loads.stories[at.file]?.[at.name]?.();
      if (section) {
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
