/**
 * What a story of a Nuxt project stands in, on its live stage and in its
 * build alike (host.ts): a Nuxt app of its own, so its component's
 * composables, `useState` and the project's plugins work as in the app, as
 * Storybook's Nuxt framework gives each story one (`@storybook-vue/nuxt`
 * 11.0: its preset's `loadNuxt` overrides and page hooks, its runtime's
 * `createNuxtApp` and `applyPlugins`, both `nuxt/app`'s own exports).
 *
 * Two halves: how the project's Nuxt is loaded ({@link loadedNuxt}), and the
 * module that mounts a Vue app on it in the page ({@link nuxtApp}).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";

/** A page of the project's, as Nuxt's page hooks hand it. */
interface NuxtPage {
  children?: NuxtPage[];
  file?: string;
  name?: string;
  path: string;
}

/** What the stage uses of a Nuxt instance: its options, its hooks, its dev server (nitro's), its end. */
export interface Nuxt {
  close: () => Promise<void>;
  hook: {
    (name: "pages:extend" | "pages:resolved", heard: PagesHeard): void;
    (
      name: "pages:routerOptions",
      heard: (context: { files: { path: string }[] }) => void
    ): void;
    (
      name: "vite:configResolved",
      heard: (
        config: Record<string, unknown>,
        env: { isClient: boolean }
      ) => void
    ): void;
  };
  options: {
    /** The project, then each layer it extends, by its folder. */
    _layers: { cwd: string }[];
    css: string[];
    runtimeConfig: { app: object; public: object };
    srcDir: string;
  };
  server?: {
    listen: (
      port: number,
      options: object
    ) => Promise<{ address: { port: number } | null; server: Server }>;
  };
}
type PagesHeard = (pages: NuxtPage[]) => void;

/** The project's own Nuxt Kit (`nuxt/kit`), as the stage uses it (nuxt.com/docs/api/kit/programmatic). */
export interface NuxtKit {
  addTemplate: (template: {
    filename: string;
    getContents: () => string;
    write: true;
  }) => { dst: string };
  addVitePlugin: (plugins: object[], options: { server: boolean }) => void;
  buildNuxt: (nuxt: Nuxt) => Promise<void>;
  defineNuxtModule: (module: object) => unknown;
  loadNuxt: (options: object) => Promise<Nuxt>;
}

/**
 * The project's routes, for a story to link to and read, with none of its
 * pages: each keeps its name, path and meta, and draws nothing, so no
 * design's build holds the app's pages, nor is made again as one is edited.
 * Any other address is a route too. They stand in memory: the address of
 * the page the story is drawn in is the canvas's.
 */
function storyRoutes(kit: NuxtKit, nuxt: Nuxt, cacheDir: string): void {
  // A file of the stage's own: Nuxt reads each page as it resolves them, before it writes the first template.
  const blank = join(cacheDir, "nuxt-page.mjs");
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(blank, "export default { render: () => null };\n");
  const inMemory = kit.addTemplate({
    filename: "cawco/router.options.mjs",
    getContents: () =>
      'import { createMemoryHistory } from "vue-router";\nexport default { history: (base) => createMemoryHistory(base) };\n',
    write: true,
  }).dst;
  nuxt.hook("pages:extend", (pages) => {
    pages.push({ name: "cawco-story", path: "/:pathMatch(.*)*", file: blank });
  });
  const emptied: PagesHeard = (pages) => {
    for (const page of pages) {
      if (page.file) {
        page.file = blank;
      }
      emptied(page.children ?? []);
    }
  };
  // Resolved: what each page's `definePageMeta` says has been read off its file.
  nuxt.hook("pages:resolved", emptied);
  nuxt.hook("pages:routerOptions", ({ files }) => {
    files.push({ path: inMemory });
  });
}

/**
 * The project's Nuxt, from its own config, by Nuxt Kit's `loadNuxt` with
 * CawCo's module in `overrides` ("Configuration applied above every layer,
 * including the root project's own nuxt.config", nuxt.com/docs/api/kit/
 * programmatic). `vitePlugins`, a live stage's, go to the client's Vite alone
 * (`addVitePlugin`, `server: false`: a plugin Kit scopes to several
 * environments has its `configureServer` ignored by Vite).
 */
export const loadedNuxt = (
  kit: NuxtKit,
  root: string,
  {
    buildDir,
    cacheDir,
    vitePlugins,
  }: {
    /** Where Nuxt writes the app it generates: a build's own, so it writes over no live stage's; the project's when none is named. */
    buildDir?: string;
    cacheDir: string;
    /** The live stage's plugins; none for a build, whose Nuxt is loaded to build. */
    vitePlugins?: () => object[];
  }
): Promise<Nuxt> =>
  kit.loadNuxt({
    cwd: root,
    dev: vitePlugins !== undefined,
    overrides: {
      modules: [
        kit.defineNuxtModule({
          meta: { name: "cawco:stage" },
          setup(_options: object, nuxt: Nuxt) {
            storyRoutes(kit, nuxt, cacheDir);
            if (vitePlugins) {
              kit.addVitePlugin(vitePlugins(), { server: false });
            }
          },
        }),
      ],
      // A build's files are at addresses of their own, the public ones too: no base of the app's goes ahead of them.
      ...(buildDir ? { app: { baseURL: "/", cdnURL: "" }, buildDir } : {}),
      // One build's files are named as the next's of the same code are.
      buildId: "cawco",
      pages: true,
      // No page of the app's is rendered: a story is drawn in the browser.
      ssr: false,
      // A build's Vue is the live stage's, in development mode, as every other framework's is.
      vite: { cacheDir, mode: "development" },
      devtools: { enabled: false },
      experimental: {
        // Read over the network by a route's rules, from an address the app alone has.
        appManifest: false,
        // Chrome DevTools Workspaces ("Default: `true`", nuxt.com/docs/api/
        // nuxt-config): its `chrome-workspace.json` goes into
        // node_modules/.cache/nuxt, and its route hands the project's root path
        // to whoever views the preview. A sheet is no workspace to map.
        chromeDevtoolsProjectSettings: false,
        // Chunks that import the app's entry by a name its page's import map holds: a build's pages have none.
        entryImportMap: false,
      },
      // A stage reports nothing anywhere: no telemetry from a boundary.
      telemetry: false,
    },
  });

/** The app's config as its page is served it (Nuxt's `window.__NUXT__.config`), set ahead of the modules that read it as they load; no key of it is listed, so an app made here takes its own ({@link nuxtApp}). */
export const nuxtConfigModule = ({
  runtimeConfig,
}: Nuxt["options"]): string => `export const config = ${JSON.stringify({
  app: runtimeConfig.app,
  public: runtimeConfig.public,
})};
Object.defineProperty(window.__NUXT__ ??= {}, "config", { configurable: true, value: config });
`;

/**
 * `mountApp` of the Vue adapter (host.ts `ADAPTERS`) in a Nuxt project: the
 * story's root in a Nuxt app of its own, its plugins run, then mounted, as
 * Nuxt's own entry does. Apps are made one after another: a composable
 * called outside a component reads the app last put in Nuxt's default
 * context, which each takes back as it runs anything of its own. `Suspense`
 * holds a component whose `setup` awaits, as Nuxt's root does, so `arrived`
 * is the drawing's. `configModule` is where {@link nuxtConfigModule} is
 * imported from.
 */
export const nuxtApp = (
  configModule: string
): string => `import { config } from "${configModule}";
import "#build/fetch.mjs";
import plugins from "#build/plugins";
import { applyPlugins, createNuxtApp, useNuxtApp, useRoute } from "#app";
import { PageRouteSymbol } from "#app/components/injections";
import { getNuxtAppCtx } from "#app/nuxt";
import { createApp, h, provide, reactive, shallowReactive, Suspense } from "vue";
let made = 0;
let making = Promise.resolve();
const letGo = (context, nuxt) => {
  if (context.tryUse() === nuxt) context.unset();
};
export function mountApp(root, target, failed) {
  const arrival = Promise.withResolvers();
  const app = createApp({
    setup() {
      const nuxt = useNuxtApp();
      provide(PageRouteSymbol, useRoute());
      nuxt.hooks.callHookWith((hooks) => hooks.map((hook) => hook()), "vue:setup", []);
      const drawn = nuxt.deferHydration();
      const onResolve = () => {
        drawn();
        arrival.resolve();
      };
      return () => h(Suspense, { onResolve }, { default: () => h(root) });
    },
  });
  const threw = (error) => {
    arrival.resolve();
    failed(error);
  };
  app.config.errorHandler = threw;
  const id = "cawco-story-" + (made += 1);
  let nuxt;
  let stands = false;
  let gone = false;
  const make = async () => {
    if (gone) return;
    nuxt = createNuxtApp({
      id,
      vueApp: app,
      payload: shallowReactive({
        config: structuredClone(config),
        data: shallowReactive({}),
        state: reactive({}),
        once: new Set(),
        _errors: shallowReactive({}),
        path: "/?",
        serverRendered: false,
      }),
    });
    const inContext = nuxt.runWithContext;
    nuxt.runWithContext = (run) => {
      getNuxtAppCtx().set(nuxt, true);
      return inContext(run);
    };
    await nuxt.runWithContext(() => applyPlugins(nuxt, plugins));
    await nuxt.hooks.callHook("app:created", app);
    await nuxt.hooks.callHook("app:beforeMount", app);
    if (gone) return;
    app.mount(target);
    stands = true;
    await nuxt.hooks.callHook("app:mounted", app);
  };
  making = making.then(make).catch(threw);
  return {
    arrived: arrival.promise,
    unmount() {
      gone = true;
      arrival.resolve();
      if (stands) app.unmount();
      if (nuxt) {
        letGo(getNuxtAppCtx(id), nuxt);
        letGo(getNuxtAppCtx(), nuxt);
      }
    },
  };
}
`;
