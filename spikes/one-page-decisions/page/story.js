/**
 * A story of a states file (CSF 3) as the page mounts it, by the stage's own
 * rule (agent stage-host host.ts `ADAPTERS.svelte`): its component with the
 * meta's args under its own, wrapped in its decorators, the story's
 * innermost, then the meta's, then the project's preview file's (Storybook's
 * `.storybook/preview`, as the stage reads it: its `previewFile`), each
 * `(Story, context)` answering `{ Component, props }`; its `beforeEach`, the meta's then its own, run
 * before it mounts. Its mocks are the states file's own.
 */
import preview from "../../../apps/dashboard/.storybook/preview";

/** A states file's export that is a story: a capitalised name (CSF 3). */
const STORY_NAME = /^[A-Z]/u;
/** Story `name` of `file`, or null when it has none of that name or no component. */
export function storyOf(file, name) {
  const meta = file.default;
  const own = file[name];
  const Component = own?.component ?? meta.component;
  if (!(own && Component)) {
    return null;
  }
  const args = { ...meta.args, ...own.args };
  const story = { Component, props: args };
  const context = { args, name };
  const layers = [story];
  for (const decorator of [
    ...(own.decorators ?? []),
    ...(meta.decorators ?? []),
    ...(preview.decorators ?? []),
  ]) {
    const [inner] = layers;
    const outer = decorator(() => inner, context);
    if (outer && outer !== inner && outer.Component) {
      layers.unshift({ Component: outer.Component, props: outer.props ?? {} });
    }
  }
  return {
    name,
    layers,
    parameters: { ...meta.parameters, ...own.parameters },
    beforeEach: async () => {
      await meta.beforeEach?.(context);
      await own.beforeEach?.(context);
    },
  };
}
/** Every story a states file exports, in its order. */
export const storiesOf = (file) =>
  Object.keys(file)
    .filter((key) => key !== "default" && STORY_NAME.test(key))
    .flatMap((key) => storyOf(file, key) ?? []);
