/**
 * A Vite plugin that carries a hot update through a module that passes a
 * changed module's exports on by `export … from`, so what imports them
 * through it runs again with the new ones.
 *
 * With partial accept on (vite-plugin-svelte turns it on, and compiles a
 * component to accept its default export alone), a change to a component's
 * module script reaches the modules that import its other exports: Vite
 * propagates the update to each importer whose recorded bindings name a
 * changed export. Vite records an importer's bindings from its `import …
 * from` statements alone (`extractImportedBindings`): a module that passes
 * exports on by `export { buttonVariants } from "./button.svelte"` or
 * `export * from` is recorded as importing nothing, so the update stops
 * there, and every module that imports a recipe through such an index keeps
 * the old one until the page loads again. Tune's write to a variants recipe
 * in a module script (the dashboard's `buttonVariants`) showed only on the
 * elements the component itself draws.
 *
 * Each such importer joins the update: one that accepts the change already,
 * or whose recorded bindings name something, is left to Vite. Vite then
 * propagates from it as from any changed module, to each module that
 * imports through it.
 */

/** What the plugin reads of a module of Vite's module graph. */
interface GraphModule {
  /** The modules it accepts the updates of. */
  acceptedHmrDeps: Set<GraphModule>;
  /** The exports a partially accepting module accepts itself (`acceptExports`); null for none. */
  acceptedHmrExports: Set<string> | null;
  id: string | null;
  /** The bindings it imports from each module it imports, by that module's id, as Vite records them. */
  importedBindings: Map<string, Set<string>> | null;
  importers: Set<GraphModule>;
}

/** What Vite's `hotUpdate` hook is given: the modules a changed file stands for. */
interface HotUpdate {
  modules: GraphModule[];
}

/**
 * The plugin: Vite's `hotUpdate` hook, the modules of a changed file and
 * each importer of a partially accepting one that Vite recorded as
 * importing nothing from it.
 */
export function reexportHotUpdate(): {
  hotUpdate: (update: HotUpdate) => GraphModule[] | undefined;
  name: string;
} {
  return {
    name: "cawco:reexport-hot-update",
    hotUpdate({ modules }) {
      const passing = new Set<GraphModule>();
      for (const changed of modules) {
        if (!(changed.acceptedHmrExports && changed.id)) {
          continue;
        }
        for (const importer of changed.importers) {
          const bindings = importer.importedBindings?.get(changed.id);
          if (!importer.acceptedHmrDeps.has(changed) && bindings?.size === 0) {
            passing.add(importer);
          }
        }
      }
      return passing.size > 0 ? [...modules, ...passing] : undefined;
    },
  };
}
