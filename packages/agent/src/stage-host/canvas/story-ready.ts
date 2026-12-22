/**
 * A story of a states file read and made ready to mount, by the one rule
 * every page that mounts one follows: the canvas page (runtime.ts) and a
 * build's own entry (mount.ts). What the adapter is handed
 * ({@link storySpec}), and what runs before each mount and after it
 * ({@link StoryPreparer}), as Storybook does both.
 */

import {
  type Csf,
  type MountSpec,
  objectOf,
  readCsf,
  type StoryStands,
} from "./page";

/** A story's CSF object (a function story is its `render`). */
export const csfOf = (mod: Record<string, unknown>, name: string): Csf | null =>
  readCsf(mod[name]);

/** The args story `name` of states file module `mod` is written with: the meta's, then its own. */
export const writtenArgs = (
  mod: Record<string, unknown>,
  name: string
): Record<string, unknown> => ({
  ...readCsf(mod.default)?.args,
  ...csfOf(mod, name)?.args,
});

/** What the adapter mounts for story `name` of states file `file`'s module `mod`, with `args`, standing in what the project's preview file gives every story (`stands`). */
export function storySpec(
  file: string,
  mod: Record<string, unknown>,
  name: string,
  args: Record<string, unknown>,
  stands: StoryStands
): MountSpec {
  const meta = readCsf(mod.default) ?? {};
  const csf = csfOf(mod, name) ?? {};
  return {
    args,
    context: {
      args,
      id: name,
      name: csf.name ?? name,
      title: meta.title ?? file,
      parameters: {
        ...objectOf(stands.parameters),
        ...meta.parameters,
        ...csf.parameters,
      },
      argTypes: {},
      globals: {},
      viewMode: "story",
    },
    component: csf.component ?? meta.component,
    render: csf.render ?? meta.render,
    // The story's innermost, then the meta's, then the preview file's, as Storybook nests them.
    decorators: [
      ...(csf.decorators ?? []),
      ...(meta.decorators ?? []),
      ...(Array.isArray(stands.decorators) ? stands.decorators : []),
    ],
  };
}

/** Runs what each story of a page asks for before its mount, and what that gave to clean up after it: one clean-up at a time, and all before any story is made ready. */
export class StoryPreparer {
  readonly #heard: (error: unknown) => void;
  /** Every clean-up asked for so far, done. */
  #tidying: Promise<void> = Promise.resolve();

  /** `heard`: what a clean-up throws, which stops no other. */
  constructor(heard: (error: unknown) => void) {
    this.#heard = heard;
  }

  /** Every clean-up asked for so far, done. */
  tidied(): Promise<void> {
    return this.#tidying;
  }

  /** A clean-up of what `given` holds by then, run once, the last given first; one that throws is heard, and the rest still run. */
  cleanupOf(given: (() => unknown)[]): () => Promise<void> {
    let done: Promise<void> | undefined;
    return () => {
      if (!done) {
        done = this.#tidying.then(async () => {
          for (const one of given.toReversed()) {
            try {
              await one();
            } catch (error) {
              this.#heard(error);
            }
          }
        });
        this.#tidying = done;
      }
      return done;
    };
  }

  /**
   * Story `name` of `mod`'s loaders run, what each brings in `loaded` (its
   * context's from then on), then its `beforeEach`, the meta's first, each
   * with `spec`'s context; what those give to clean up is put in `given`.
   */
  async prepare(
    mod: Record<string, unknown>,
    name: string,
    { context }: MountSpec,
    loaded: Record<string, unknown>,
    given: (() => unknown)[]
  ): Promise<void> {
    const told = [readCsf(mod.default), csfOf(mod, name)];
    for (const csf of told) {
      Object.assign(
        loaded,
        ...(await Promise.all(
          (csf?.loaders ?? []).map((load) => load(context))
        ))
      );
    }
    context.loaded = loaded;
    for (const hook of told.flatMap((csf) => csf?.beforeEach ?? [])) {
      const after = await hook(context);
      if (typeof after === "function") {
        given.push(() => Reflect.apply(after, undefined, []));
      }
    }
  }
}
