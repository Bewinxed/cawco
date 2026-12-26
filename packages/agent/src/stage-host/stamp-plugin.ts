/**
 * The stamp as a Vite plugin: every element a React, Preact, Solid, Vue or
 * Astro file writes stamped with its own place (./stamp.ts), with the map
 * back to the file as written. The stage's (host.ts) and a CawCo-started
 * preview's (preview-host/host.ts), the same plugin. A Svelte element
 * carries its place already (`__svelte_meta`, in a dev compile), so a
 * Svelte project's own Vite is given none. Before the framework's own
 * plugin, which compiles the markup away. A Vue file's components are told
 * by the project's own SFC compiler, with the custom elements its Vue
 * plugin is told of.
 */
import { createRequire } from "node:module";
import { sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSX_FILE } from "./frameworks";
import type { ProjectPackage } from "./project-package";
import { type StampKind, stampedModule } from "./stamp";
import { VUE_COMPILER_DOM_KEY, type VueParse, vueRead } from "./vue-sfc";

/** A Vue custom element test: the project's Vue plugin's `isCustomElement`. */
type CustomElement = (tag: string) => boolean;

/** plugin-vue's own options (its `api.options`): the `isCustomElement` its templates compile with. */
function customElementsOf(
  list: readonly { name: string }[]
): CustomElement | undefined {
  const vue = list.find((one) => one.name === "vite:vue") as
    | {
        api?: {
          options?: {
            template?: {
              compilerOptions?: { isCustomElement?: unknown };
            };
          };
        };
      }
    | undefined;
  const given = vue?.api?.options?.template?.compilerOptions?.isCustomElement;
  return typeof given === "function" ? (given as CustomElement) : undefined;
}

/** A file whose elements are stamped, as Vite asks it before it calls the plugin (Vite 6.3 on; an older one calls it for every module): a Vue or Astro component's, or JSX's, never a part of one by a query. */
const STAMPED = /\.(?:vue|astro|[jt]sx)$/u;

/** The stamp's Vite plugin of one project, and what it learnt of the project's Vue. */
interface ViteStamp {
  /** The project's Vue plugin's `isCustomElement`, as its Vite config resolved it; undefined where it sets none, or before a config resolved. */
  customElement: () => CustomElement | undefined;
  /** A plugin for one Vite: every file under the root stamped, its places from the root. */
  plugin: () => {
    configResolved: (config: { plugins: readonly { name: string }[] }) => void;
    enforce: "pre";
    name: string;
    transform: {
      handler: (
        this: { warn: (message: string) => void },
        code: string,
        id: string
      ) => Promise<{ code: string; map: object } | null>;
      filter: { id: RegExp };
      order: "pre";
    };
  };
}

/**
 * The stamp of the project at `root` (places are from it, and a file
 * outside it is not stamped), its Vue compiler found by `projectPackage`.
 * A stamp that fails is said by Vite's own warning (the plugin's
 * `this.warn`), and the file is served as written.
 */
export function viteStamp(
  root: string,
  projectPackage: (name: string, subpath?: string) => ProjectPackage
): ViteStamp {
  let customElements: CustomElement | undefined;
  let vueParseKept: Promise<VueParse> | undefined;

  /**
   * The project's own `vue/compiler-sfc` `parse`, loaded once; and its own
   * `@vue/compiler-dom` named for code-inspector's Vue transform, as Vue's
   * package resolves it (vue-sfc.ts `VUE_COMPILER_DOM_KEY`).
   */
  const vueParse = (): Promise<VueParse> => {
    vueParseKept ??= (async () => {
      Reflect.set(
        globalThis,
        Symbol.for(VUE_COMPILER_DOM_KEY),
        pathToFileURL(
          createRequire(fileURLToPath(projectPackage("vue").href)).resolve(
            "@vue/compiler-dom"
          )
        ).href
      );
      const module: { parse?: VueParse } = await import(
        projectPackage("vue", "./compiler-sfc").href
      );
      if (!module.parse) {
        throw new Error("the project's vue/compiler-sfc exports no parse.");
      }
      return module.parse;
    })();
    return vueParseKept;
  };

  /** How the stamp reads a Vue file: with the project's compiler and its custom elements. */
  const vueStampRead = async (): Promise<StampKind> => ({
    fileType: "vue",
    read: vueRead(await vueParse(), customElements),
  });

  /** One module stamped (./stamp.ts); null when it is none the stamp reaches, and when its stamp failed, after Vite's warning says why. */
  async function stampTransform(
    this: { warn: (message: string) => void },
    code: string,
    id: string
  ) {
    if (id.includes("?") || id.includes(`${sep}node_modules${sep}`)) {
      return null;
    }
    if (!id.startsWith(`${root}${sep}`)) {
      return null;
    }
    const warn = this.warn.bind(this);
    if (id.endsWith(".vue")) {
      let kind: StampKind;
      try {
        kind = await vueStampRead();
      } catch (error) {
        warn(
          `CawCo serves ${id} unstamped, so Tune places its elements without a stamp: ${error instanceof Error ? error.message : String(error)}`
        );
        return null;
      }
      return stampedModule(code, id, root, kind, warn);
    }
    if (id.endsWith(".astro")) {
      return stampedModule(code, id, root, { fileType: "astro" }, warn);
    }
    return JSX_FILE.test(id)
      ? stampedModule(code, id, root, { fileType: "jsx" }, warn)
      : null;
  }

  return {
    customElement: () => customElements,
    plugin: () => ({
      name: "cawco:stamp",
      enforce: "pre",
      configResolved(config) {
        customElements = customElementsOf(config.plugins);
      },
      // Ahead of every plugin's transform, a framework's own `pre` one too:
      // vite-plugin-solid compiles JSX away in its, and a project's plugins
      // stand before CawCo's in the merged config.
      transform: {
        order: "pre",
        filter: { id: STAMPED },
        handler: stampTransform,
      },
    }),
  };
}
