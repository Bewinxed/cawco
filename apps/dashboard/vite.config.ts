import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import type http from "node:http";
import { dirname, join, relative } from "node:path";
import {
  BROWSER_HEADERS,
  crossSiteRefusal,
  PAGE_ORIGIN_HEADER,
} from "@cawco/core/browser-gate";
import { documentLayers, layerFaults } from "@cawco/core/css-layers";
import { CSS_TARGET } from "@cawco/core/css-target";
import { ladderStepsKeyed } from "@cawco/core/ladder-steps";
import { linkedRebundle } from "@cawco/core/linked-rebundle";
import { devServerWords } from "@cawco/core/words/dev-server";
import { placedIcons } from "@cawco/icons/compiler";
import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import IconsBundled from "unplugin-icons/rolldown";
import Icons from "unplugin-icons/vite";
import {
  defineConfig,
  type Plugin,
  type PreviewServer,
  searchForWorkspaceRoot,
  type ViteDevServer,
} from "vite";
import { z } from "zod";
import { firstPaintChunks } from "./first-paint-chunks.ts";
import { groupNegationsKeyed } from "./group-selectors.ts";
import { precompressAll } from "./precompress-adapter.ts";
import { publicOrigin } from "./public-origin.ts";
import { FACES_DIR, writeHouseFaces } from "./scripts/house-faces.ts";
import {
  VENDOR_COMPONENT_SHEETS,
  VENDOR_IMPORTED_SHEETS,
} from "./vendor-sheets.ts";
import { leaveOutShiki } from "./vite/leave-out-shiki.ts";
import { textImports } from "./vite/text-imports.ts";
import { namedInSources, tokensInlined } from "./vite/tokens-inlined.ts";

/**
 * The hub a vite server (`vite dev`, `vite preview`) talks to: the one named in
 * `CAWCO_DEV_HUB_URL`, with no default. The fleet exports the live hub as
 * `CAWCO_HUB_URL` into every session's shell, and a leaf's dev server that
 * fell back on it, or on `localhost:3456`, put its test pages on the live hub:
 * a test script's Escape there denied the owner's parked question. So a vite
 * server never reads `CAWCO_HUB_URL` and has no default hub.
 *
 * Without its own it still starts: a route that talks to no hub (the `/dev`
 * benches, a stage's components) serves as ever, and each request that needs
 * the hub is refused as it comes, in `devServerWords.devHubUnset`, which
 * names the variable. The `/api` route reads `CAWCO_HUB_URL`, in dev (SSR in
 * this process) and in preview (the built server, imported into this process)
 * alike, so this process's copy is set to the dev hub, or removed without
 * one, before either loads; the route answers a request that finds none with
 * that refusal. The `/ws` socket is refused by `hubProxy`'s upgrade listener.
 * The production server is serve.ts under Bun, which never loads this file.
 */
/**
 * adapter-node's output tree. scripts/publish-build.ts renames it to `build/`,
 * and the build that one replaces to `.build-old/`.
 */
const BUILD_OUT = ".build-next";

const DEV_HUB = process.env.CAWCO_DEV_HUB_URL;
/** tldts by its package name alone (`resolve.alias` below). */
const TLDTS = /^tldts$/u;
/** The hub's socket, as the browser opens it on this server. */
const HUB_SOCKET = /^\/ws(?:[/?]|$)/u;

/**
 * The house faces (scripts/house-faces.ts), written into `src/house-faces/`
 * before Tailwind reads app.css, which imports its `wordmark.css`; each font
 * set's `<set>.css` the page links while that set is in use
 * (lib/platform/face-sheets.ts).
 *
 * The `first` pieces are the faces the first paint sets its text in: each
 * face's latin characters the dashboard's own text draws (the script says
 * how they are read), the rest of latin a piece by URL. The build inlines
 * them into the stylesheet, which the page waits for anyway,
 * so the first frame is laid out in them. Fetched by URL, a face that lands
 * after the first paint re-sets every line in it: with the font 600ms late,
 * the phone board re-wrapped and moved 20px (0.027 CLS), and no fallback
 * face matches the UI face's widths. app.html starts their decode before
 * the body is parsed. No other font is inlined, whatever its size: the
 * other pieces, KaTeX's load by URL when a page draws them. Every other asset keeps Vite's limit.
 */
const firstPaint = new Set<string>();
const FONT_FILE = /\.(?:woff2?|ttf|otf)$/u;

const houseFaces = (): Plugin => ({
  name: "cawco:house-faces",
  async config() {
    for (const piece of await writeHouseFaces()) {
      if (piece.cut === "first") {
        firstPaint.add(join(FACES_DIR, piece.name));
      }
    }
  },
});

/**
 * The folders `vite dev` serves files from: the workspace root Vite finds by
 * itself, and the package store the dependencies really live in when that is
 * outside it. Vite serves `/@fs/` only from `server.fs.allow` ("accessing
 * files outside this directory list that aren't imported from an allowed file
 * will result in a 403", vite.dev/config/server-options#server-fs-allow), and
 * a stylesheet's `url()` is not an import. In a CawCo workspace bun links every
 * package from one shared store (`…/links/<pkg>@<version>-<hash>/node_modules/
 * <pkg>`), outside the clone, so the faces app.css names answered 403 and the
 * page drew in the fallback face. The store is read off where a dashboard
 * dependency (@xyflow/svelte) resolves; in a normal checkout that is `node_modules/.bun`
 * under the workspace root, already allowed, and nothing is added. A Linux
 * workspace's root `node_modules` is itself a link into that cache (agent
 * workspace-modules.ts), holding the packages the store cannot: where it
 * really is is served too.
 */
const SERVED_DIRS = (() => {
  const workspaceRoot = searchForWorkspaceRoot(process.cwd());
  const face = realpathSync(
    join(import.meta.dirname, "node_modules/@xyflow/svelte")
  );
  const linkDir = face.slice(0, face.lastIndexOf("/node_modules/"));
  const store = dirname(linkDir);
  const modules = realpathSync(join(workspaceRoot, "node_modules"));
  const outside = [store, modules].filter((dir) =>
    relative(workspaceRoot, dir).startsWith("..")
  );
  return [workspaceRoot, ...new Set(outside)];
})();

/**
 * The workspace packages the dashboard imports (`workspace:*` in its
 * package.json: @cawco/core, @cawco/icons), each watched as a folder. Their
 * sources live outside Vite's root, so Vite watches each such file alone as
 * it loads it (vite 8.3.5 `ensureWatchedFile`: "if (file &&
 * !normalizePath(file).startsWith(withTrailingSlash(root)) && …)
 * watcher.add(path.resolve(file))"), and a watched file that is unlinked and
 * written again, as a checkout or a rebase writes it, is watched no more: a
 * running preview served words/graph.ts as it stood before the rebase, and a
 * page reading a word added since answered 500 ("words.runsSpan is not a
 * function"). Watched as folders, a file written again is seen.
 */
const WORKSPACE_PACKAGES = (() => {
  const manifest = z
    .object({ dependencies: z.record(z.string(), z.string()) })
    .parse(
      JSON.parse(
        readFileSync(join(import.meta.dirname, "package.json"), "utf8")
      )
    );
  return Object.entries(manifest.dependencies)
    .filter(([, version]) => version.startsWith("workspace:"))
    .map(([name]) =>
      realpathSync(join(import.meta.dirname, "node_modules", name))
    );
})();
const workspacePackagesWatched = (): Plugin => ({
  name: "cawco-workspace-packages-watched",
  configureServer(server) {
    server.watcher.add(WORKSPACE_PACKAGES);
  },
});

/**
 * The vite servers' (`vite dev`, and `vite preview`, the built dashboard the
 * probes drive) hold on the hub: the hub's `/ws` socket goes through
 * `server.proxy` below, and on a server started without `CAWCO_DEV_HUB_URL`
 * each such socket is answered with the refusal and closed.
 * Previews are never served here: each is an origin of its own.
 *
 * Also the whole fix for a stray upgrade killing the server: `http.Server`
 * drops a socket's error handling the moment it emits `upgrade`, so an upgrade
 * no listener claims is left with no `error` handler and the eventual reset is a
 * process-level throw. Attaching an error listener to every upgrade socket keeps
 * that reset from taking the server (and every dashboard socket) down with it.
 */
const hubProxy = (): Plugin => ({
  name: "cawco:hub-proxy",
  configurePreviewServer(server) {
    holdUpgrades(server);
  },
  configureServer(server) {
    holdUpgrades(server);
  },
});

function holdUpgrades(server: ViteDevServer | PreviewServer) {
  server.httpServer?.on("upgrade", (req, socket) => {
    socket.on("error", (error: NodeJS.ErrnoException) => {
      server.config.logger.warn(
        `[cawco] websocket socket error on ${req.url}: ${error.code ?? error.message}`,
        { timestamp: true }
      );
    });
    if (!DEV_HUB && HUB_SOCKET.test(req.url ?? "")) {
      const words = devServerWords.devHubUnset;
      socket.end(
        `HTTP/1.1 503 Service Unavailable\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(words)}\r\nConnection: close\r\n\r\n${words}`
      );
    }
  });
}

/**
 * `server.proxy`'s `/ws` relay passes only this dashboard's own pages
 * through (core `browser-gate.ts`, as serve.ts does), and leaves out the
 * page's origin headers it read: the hub behind it is not the page's origin.
 */
const gateHubSocket = (proxy: {
  on: (
    event: "proxyReqWs",
    listener: (
      proxyReq: http.ClientRequest,
      req: http.IncomingMessage,
      socket: { destroy: () => void }
    ) => void
  ) => void;
}) => {
  proxy.on("proxyReqWs", (proxyReq, req, socket) => {
    const own = publicOrigin(req.headers).origin;
    const refused = crossSiteRefusal(
      req.method ?? "GET",
      (name) => {
        const value = req.headers[name];
        return Array.isArray(value) ? value[0] : value;
      },
      own
    );
    if (refused) {
      console.warn(`[cawco] refused ${refused} to open ${req.url}`);
      socket.destroy();
      return;
    }
    for (const name of BROWSER_HEADERS) {
      proxyReq.removeHeader(name);
    }
    // A page's socket (one with an Origin, which the gate found its own):
    // where the hub's dashboard is reached, and its previews may be framed
    // from. One with none came from no page (serve.ts says why).
    proxyReq.removeHeader(PAGE_ORIGIN_HEADER);
    if (req.headers.origin) {
      proxyReq.setHeader(PAGE_ORIGIN_HEADER, own);
    }
  });
};

/* The commit this build was made from. The build bakes it into the page and
   writes it to `_app/version.json`, which the running server answers as
   `_app/running-version.json` (serve.ts); a tab compares the two to learn it
   is older than the dashboard now serving it (served-build.svelte.ts). It must
   be deterministic, or two builds of one commit would each tell open tabs to
   reload. */
const BUILD_VERSION = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
  encoding: "utf8",
}).trim();

/** Answers `_app/running-version.json` with `body`, as serve.ts does. */
function answerRunningVersion(
  server: ViteDevServer | PreviewServer,
  body: string
) {
  server.middlewares.use("/_app/running-version.json", (_req, res) => {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(body);
  });
}

/**
 * `vite dev` and `vite preview` answer `_app/running-version.json` as serve.ts
 * does, so their pages run the same served-build check as production instead
 * of logging a 404 on every load. Dev answers the body SvelteKit writes to
 * `_app/version.json`; preview answers the built one (SvelteKit previews
 * `.svelte-kit/output/client`), read once at start as serve.ts reads its own.
 */
const runningVersion = (): Plugin => ({
  name: "cawco:running-version",
  configureServer(server) {
    answerRunningVersion(server, JSON.stringify({ version: BUILD_VERSION }));
  },
  configurePreviewServer(server) {
    answerRunningVersion(
      server,
      readFileSync(
        join(server.config.root, ".svelte-kit/output/client/_app/version.json"),
        "utf8"
      )
    );
  },
});

// `/ws` is left to `server.proxy`, and HMR's upgrade to Vite.
/**
 * A vendor component's own sheet, put in the libraries' `vendor` layer. These
 * packages load theirs from their components, so it enters the build
 * unlayered, where it would outrank every rule of the house, and no
 * `@import … layer()` reaches it. Two ways in:
 * - a Svelte component's `<style>`, which the compiler emits unlayered:
 *   svelte-sonner 1.2.3 (Toaster.svelte), vaul-svelte 1.0.0-next.7
 *   (components/drawer/drawer.svelte), bits-ui 2.19.5
 *   (select/components/select-viewport.svelte) and @xyflow/svelte 1.7.0 (its
 *   A11yDescriptions, selection and edge-label components);
 * - a stylesheet a component imports from its script: Event Calendar 5.16.0
 *   (src/Calendar.svelte: `import './styles/index.css'`) and PhotoSwipe 5.4.4
 *   (lightbox/Lightbox.svelte: `import("photoswipe/style.css")`, which is
 *   dist/photoswipe.css). This transform runs after Vite's own CSS plugin has
 *   inlined a sheet's `@import`s (Event Calendar's theme.css, toolbar.css, …),
 *   so the whole sheet takes the layer.
 * Each sheet is wrapped in `@layer vendor { … }` where it enters the build,
 * every declaration as the library wrote it, so app.css restyles their DOM
 * from `components` by layer. A library's `!important` keeps its strength: an
 * important declaration in an earlier layer wins
 * (https://developer.mozilla.org/en-US/docs/Web/CSS/@layer).
 *
 * The bundle is held to it where it leaves the build: every style rule in
 * every CSS asset stands in a cascade layer (wave-1 integration 43ee3780c
 * moved one library to `@import … layer()` and missed that its component
 * imported the same sheet again, unlayered, which silently outranked the
 * house). One unlayered rule fails the build, naming its asset and selector
 * (core css-layers.ts `layerFaults`, over `unlayeredRules`, the guard the
 * decision host's sheet is held to as well). `bun run check` holds the
 * house's own sheets to the same guard before any build
 * (scripts/css-layers-check.ts).
 *
 * The layers' order is app.html's, stated in a `<style>` of its own ahead
 * of every sheet a page links (core css-layers.ts `documentLayers`), so no
 * sheet's order or first words place a layer. A sheet naming a layer that
 * statement leaves out fails the build, naming its asset and layer: the
 * document would place it after `overrides`, over every rule of the house.
 * The libraries and folders are vendor-sheets.ts's, which
 * scripts/preflight.ts reads as well.
 */
/**
 * The libraries with component sheets that dev compiles like the app's own
 * components (`optimizeDeps.exclude`; bits-ui stays pre-bundled, below).
 */
const COMPILED_LIBRARIES = VENDOR_COMPONENT_SHEETS.filter(
  (library) => library !== "bits-ui"
);
/**
 * Each compiled library's own dependencies, kept in the pre-bundle, named
 * through it as Vite's docs name a nested one ("include: ['esm-dep >
 * cjs-dep']", vite.dev/config/dep-optimization-options). Vite pre-bundles
 * no dependency imported from a file it serves raw out of `node_modules`
 * (Vite 8.3.4 `tryNodeResolve`: `skipOptimization` where `importer &&
 * isInNodeModules(importer)`), so runed, svelte-toolbelt and the rest went
 * out a module a file, compiled again on every server
 * start: a component canvas of the Needs you card loaded 698 modules with
 * them raw, 525 pre-bundled. The pre-bundle is kept on disk between starts.
 */
const LibraryManifest = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
});
const COMPILED_LIBRARY_DEPS = COMPILED_LIBRARIES.flatMap((library) => {
  const manifest = LibraryManifest.parse(
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, "node_modules", library, "package.json"),
        "utf8"
      )
    )
  );
  return Object.keys(manifest.dependencies ?? {}).map(
    (dependency) => `${library} > ${dependency}`
  );
});
const pathPattern = (path: string): string => path.split("/").join("[\\\\/]");
const VENDOR_COMPONENT_STYLE = new RegExp(
  [
    `[\\\\/]node_modules[\\\\/](?:${VENDOR_COMPONENT_SHEETS.map(pathPattern).join("|")})[\\\\/].*\\.svelte\\?.*type=style`,
    `[\\\\/]node_modules[\\\\/](?:${VENDOR_IMPORTED_SHEETS.map(pathPattern).join("|")})[\\\\/][^\\\\/?]+\\.css(?:\\?|$)`,
  ].join("|"),
  "u"
);
/** The cascade layers app.html states, in order, ahead of every sheet. */
const DOCUMENT_LAYERS = documentLayers(
  readFileSync(join(import.meta.dirname, "src/app.html"), "utf8")
);
export const vendorComponentSheets = (): Plugin => ({
  name: "cawco-vendor-component-sheets",
  transform(code, id) {
    return VENDOR_COMPONENT_STYLE.test(id)
      ? `@layer vendor {\n${code}\n}\n`
      : null;
  },
  async generateBundle(_options, bundle) {
    const sheets = Object.values(bundle).flatMap((chunk) =>
      chunk.type === "asset" && chunk.fileName.endsWith(".css")
        ? [{ name: chunk.fileName, css: String(chunk.source) }]
        : []
    );
    if (sheets.length === 0) {
      return;
    }
    const fault = await layerFaults(sheets, DOCUMENT_LAYERS);
    if (fault) {
      this.error(fault);
    }
    console.log(
      `css layers: ${sheets.length} assets, 0 unlayered rules, every layer in app.html's order`
    );
  },
});

/**
 * @tailwindcss/typography leaves `.not-prose` out of every rule it writes
 * with `:not(:where([class~="not-prose"], [class~="not-prose"] *))`: an
 * attribute selector on `class`, so that Tailwind's scan of the class names
 * in use does not see `not-prose` and generate every rule that names it
 * (adamwathan, tailwindcss-typography#300: "using attribute selectors is
 * sort of a trick we use to include a class in the selector without
 * Tailwind really noticing"). Chrome keys that rule to the `class`
 * attribute itself, whatever its value, with every descendant under it: a
 * class put on or taken off any element restyled all it holds ("Invalidation
 * set invalidates subtree" on `[class]`). A tab switch took a pane's
 * `.pane-settling` off and restyled its whole transcript, 2,366 elements and
 * 42ms; the composer's tray, the tab's sheet and its card's button did the
 * same.
 *
 * The rule enters the build generated by then, so naming the class here
 * changes nothing the scan generates. `[class~="not-prose"]` and
 * `.not-prose` match the same elements, inside `:where()` at no weight;
 * keyed to the class, Chrome restyles a subtree only when `not-prose`
 * itself comes or goes. A release that writes it another way fails the build
 * here.
 */
const APP_CSS = /[\\/]src[\\/]app\.css(\?.*)?$/u;
const NOT_PROSE_ATTRIBUTE = /\[class~=(['"]?)not-prose\1\]/gu;
export const proseNotByClass = (): Plugin => ({
  name: "cawco-prose-not-by-class",
  transform(code, id) {
    if (!APP_CSS.test(id)) {
      return null;
    }
    if ((code.match(NOT_PROSE_ATTRIBUTE)?.length ?? 0) === 0) {
      throw new Error(
        `@tailwindcss/typography's [class~="not-prose"] was not found in ${id}: re-read the plugin's not-prose selector and update proseNotByClass`
      );
    }
    return code.replace(NOT_PROSE_ATTRIBUTE, ".not-prose");
  },
});

/**
 * Tailwind's negated `group-*` and `peer-*` rules, each `:not(:is(A *))`
 * keyed to its compound's class (group-selectors.ts says why), where app.css
 * enters the build with Tailwind's rules in it. A sheet with none, or a
 * group's `:is()` on a universal outside a `:not()`, fails the build here.
 */
export const groupNegationsByClass = (): Plugin => ({
  name: "cawco-group-negations-by-class",
  transform(code, id) {
    if (!APP_CSS.test(id)) {
      return null;
    }
    const { css, rewritten } = groupNegationsKeyed(code, id);
    if (rewritten === 0) {
      throw new Error(
        `no negated group-* or peer-* :is() was found in ${id}: re-read how Tailwind writes them and update group-selectors.ts`
      );
    }
    return { code: css, map: null };
  },
});

/**
 * The `/dev` pages are tools for `vite dev` alone (the skeletons' capture and
 * measure, the takeover bench, the graph's dials): a build answers 404 under
 * `/dev` (routes/dev/+layout.ts), and ships none of their code. Kit makes a
 * route of each folder whatever its files hold, so in a build each of their
 * pages and page loads is an empty module, and what they import (their
 * fixtures, a stories file) never enters the client's script.
 */
const DEV_PAGE =
  /[\\/]src[\\/]routes[\\/]dev[\\/].+[\\/]\+page(?:\.server)?\.(?:svelte|ts)$/u;
const devPagesLeftOut = (): Plugin => ({
  name: "cawco-dev-pages-left-out",
  apply: "build",
  enforce: "pre",
  load(id) {
    if (!DEV_PAGE.test(id)) {
      return null;
    }
    return id.endsWith(".svelte") ? "" : "export {};";
  },
});

/**
 * The surface ladder's rules keyed to the rules that step, and every read of
 * a rung's value read where its element stands, where app.css enters the
 * build with Tailwind's rules in it (core ladder-steps.ts says why). A sheet
 * with no rule that steps fails the build.
 */
export const ladderStepsByRule = (): Plugin => ({
  name: "cawco-ladder-steps-by-rule",
  async transform(code, id) {
    if (!APP_CSS.test(id)) {
      return null;
    }
    const { css } = await ladderStepsKeyed(code, id);
    return { code: css, map: null };
  },
});

/**
 * Each token nothing changes after the theme sets it, written in place of its
 * `var()` where app.css enters the build with Tailwind's rules in it
 * (vite/tokens-inlined.ts says why and which). A sheet in which no token
 * qualifies fails the build: the theme is no longer written where it looks.
 */
const SOURCES = join(import.meta.dirname, "src");
const tokensInPlace = (): Plugin => ({
  name: "cawco-tokens-in-place",
  transform(code, id) {
    if (!APP_CSS.test(id)) {
      return null;
    }
    const named = namedInSources(SOURCES, join(SOURCES, "app.css"));
    const { css, tokens } = tokensInlined(code, named);
    if (tokens === 0) {
      throw new Error(
        `no token on the theme's :root was found in ${id}: re-read how Tailwind writes @theme and update vite/tokens-inlined.ts`
      );
    }
    return { code: css, map: null };
  },
});

export default defineConfig(({ command }) => {
  // A build talks to no hub; only a vite server does, and only to the dev
  // hub: the session shell's CAWCO_HUB_URL (the live hub) never survives
  // into it.
  if (command === "serve") {
    if (DEV_HUB) {
      process.env.CAWCO_HUB_URL = DEV_HUB;
    } else {
      delete process.env.CAWCO_HUB_URL;
    }
  }
  return {
    plugins: [
      leaveOutShiki(),
      devPagesLeftOut(),
      textImports(),
      workspacePackagesWatched(),
      linkedRebundle(),
      houseFaces(),
      vendorComponentSheets(),
      hubProxy(),
      runningVersion(),
      tailwindcss(),
      proseNotByClass(),
      groupNegationsByClass(),
      ladderStepsByRule(),
      tokensInPlace(),
      sveltekit({
        preprocess: vitePreprocess(),
        compilerOptions: { experimental: { async: true } },
        adapter: precompressAll(adapter({ out: BUILD_OUT })),
        experimental: { remoteFunctions: true },
        version: { name: BUILD_VERSION },
        // The dashboard's one CSRF rule is its own gate (hooks.server.ts,
        // core `browser-gate.ts`), against the request's `publicOrigin`.
        // Kit's form check judged by `request.url` instead, which `vite
        // preview` builds from the Host alone: a page reached through a
        // proxy had its POSTs refused there by the second rule. Every
        // cross-site form the Kit check refused the gate refuses too (a POST
        // navigation carries `Sec-Fetch-Site: cross-site` and an Origin that
        // is not the dashboard's).
        csrf: { trustedOrigins: ["*"] },
      }),
      Icons({ compiler: placedIcons }),
      // Kit's own app build's chunks: a stage's build of a design graph
      // (`CAWCO_STAGE`, agent stage-host host.ts `buildCanvas`) has no Kit
      // entry to split around.
      ...(process.env.CAWCO_STAGE === "1"
        ? []
        : [firstPaintChunks(join(import.meta.dirname, "src/routes"))]),
    ],
    server: {
      // The dashboard's port everywhere (core `CAWCO_LOCAL_DASHBOARD_PORT`).
      port: 3455,
      host: true,
      // The dashboard is reached from the other machines on the tailnet, by name,
      // and from the LAN by the hub's `.local` name (hub mdns.ts:
      // `http://cawco.local:3455`). Vite refuses an unknown Host header with a
      // 403, so both suffixes are named here (`vite preview` inherits it);
      // `.ts.net` covers this tailnet's MagicDNS names without pinning the
      // machine's own hostname into the repo, and a `.local` name is answered
      // by multicast on the link alone, never by a DNS server's record.
      allowedHosts: [".ts.net", ".local", "localhost"],
      fs: { allow: SERVED_DIRS },
      // The hub's live socket. REST /api is handled by SvelteKit's own route
      // (routes/api/[...path]).
      proxy: DEV_HUB
        ? {
            "/ws": {
              target: new URL(DEV_HUB).origin,
              ws: true,
              configure: gateHubSocket,
            },
          }
        : undefined,
    },
    /**
     * The CSS floor, for the minifier: the product's one (core
     * css-target.ts says why), which the hub's runtime pages are compiled at
     * too. Vite's own default target predates light-dark(). The JS target
     * stays Vite's default.
     */
    /**
     * Every JSON module as `JSON.parse("…")`, never an object literal: the
     * skeletons' 90 captures (ui/skeleton/bones, 1.45 MB) were written into
     * the script as literals, which the engine parses as code where it
     * reads a JSON string far faster
     * (https://vite.dev/config/shared-options#json-stringify). With named
     * exports on (Vite's default), Rolldown's JSON plugin writes each
     * top-level key as a literal export whatever `stringify` says, so a
     * JSON module is imported whole, by its default export.
     */
    json: { namedExports: false, stringify: true },
    build: {
      cssTarget: CSS_TARGET,
      assetsInlineLimit: (file) =>
        firstPaint.has(file) || (FONT_FILE.test(file) ? false : undefined),
    },
    /**
     * vaul-svelte imports bits-ui and never declares it
     * (huntabyte/vaul-svelte#130). Installed into bun's global store (a
     * CawCo workspace's bun install, agent boundary/package-managers.ts `writeBunConfig`), it
     * resolves from its real path in the cache, which has no node_modules of
     * ours above it: "Rolldown failed to resolve import "bits-ui" from
     * "…/links/vaul-svelte@1.0.0-next.7+…/dist/components/drawer/index.js"".
     * A deduped package resolves from the project root whatever imports it
     * (vite's `tryNodeResolve`: `if (dedupe.includes(pkgId)) basedir =
     * root`), where the dashboard declares bits-ui.
     */
    resolve: {
      dedupe: ["bits-ui"],
      /**
       * tldts as its one-file ES build, which the package publishes beside
       * its module tree. From the tree (`dist/es6`), Rolldown wrote its
       * 67 KB public-suffix labels (`data/trie.js`, an exported string) into
       * each of the two reads in `suffix-trie.js`, the constant inlining its
       * `smart` default does for an exported primitive, so the table stood
       * three times in the script (Rolldown 1.4.0 and 1.5.0 alike, a bundle
       * of tldts alone). In the one file the labels are a local, which
       * Rolldown leaves where it is: one copy, 134 KB less. Turning the
       * inlining off instead would leave the `esm-env` flags unfolded that
       * keep Svelte's server code out of the client (vite-plugin-svelte
       * warns of it).
       */
      alias: [{ find: TLDTS, replacement: "tldts/dist/index.esm.min.js" }],
    },
    optimizeDeps: {
      /**
       * The icon barrel's Solar icons (@cawco/icons), pre-bundled into one
       * module: every icon was a request of its own, each `~icons/solar/*`
       * compiled on demand, and a component canvas's cold open sent about
       * 150 of them at once through the preview proxy. Vite pre-bundles a
       * dependency ("By default, linked packages not inside `node_modules`
       * are not pre-bundled. Use this option to force a linked package to be
       * pre-bundled", vite.dev/config/dep-optimization-options). Without
       * unplugin-icons' own Rolldown build in the optimizer, the bundle keeps
       * an import of each `~icons/solar/*.svelte`, as many requests as
       * before (measured on Vite 8.3.4); with it, each icon's `.svelte` is
       * made there and vite-plugin-svelte's optimizer plugin compiles it in.
       * Vite never rebuilds it when the package's source changes, so
       * `linkedRebundle` (core linked-rebundle.ts) restarts the server with
       * the optimizer forced when it does. Every other workspace package is
       * served as source: include one here only for a measured reason.
       */
      // The brand marks (`@cawco/icons/marks`) are a module of their own, loaded by what draws one.
      include: ["@cawco/icons", "@cawco/icons/marks", ...COMPILED_LIBRARY_DEPS],
      rolldownOptions: { plugins: [IconsBundled({ compiler: placedIcons })] },
      // The libraries with component sheets are compiled like the app's own
      // components, so their stylesheets pass through vendorComponentSheets
      // in dev as in the build: prebundled, their
      // styles are injected from the bundle's JS instead. bits-ui stays
      // prebundled, for its couple of hundred components: its two viewport
      // sheets (select, scroll-area) go unlayered in dev only.
      exclude: COMPILED_LIBRARIES,
    },
    ssr: {
      // Both ship raw .svelte sources; dev SSR must compile them, not require them.
      // These publish raw .svelte sources, which dev SSR must compile rather
      // than hand to Node — externalizing any of them ends in
      // ERR_UNKNOWN_FILE_EXTENSION on the first server-rendered request.
      //
      // The two @atlaskit packages are here for the production server, which
      // runs under node: their subpaths (`…/combine`, `…/util/…`) are
      // directories holding their own package.json, and node's ESM resolver
      // refuses a directory import (ERR_UNSUPPORTED_DIR_IMPORT) where vite's
      // resolver follows it. Bundled, the server never resolves them at all.
      noExternal: [
        "@xyflow/svelte",
        "virtua",
        "@hugeicons/svelte",
        "torph",
        "@atlaskit/pragmatic-drag-and-drop",
        "@atlaskit/pragmatic-drag-and-drop-hitbox",
        // The icon barrel imports `~icons/*`, modules unplugin-icons makes
        // inside vite that no other resolver finds, so vite compiles it and
        // never hands it to the runtime: handed over (as a CawCo
        // workspace's checkout had it), the first server render ends in
        // "Cannot find package '~icons'".
        "@cawco/icons",
      ],
    },
  };
});
