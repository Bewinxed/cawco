/**
 * A width's document's module graph linked into a few packs.
 *
 * A graph of the dashboard is some 1,700 modules, and a browser pays for
 * each it loads: an address of its own, a parse, a link and a few tasks. So
 * the stage links the graph's modules, each as the project's Vite already
 * compiled it, with Rolldown, the stage's own (build.ts `linkerBinding`),
 * whatever Vite the project runs. The browser loads some twenty scripts and
 * keeps what it compiled of them: a warm open of the dashboard's SessionPane
 * has its section 0.4 s sooner.
 *
 * What a module is stays as Vite made it. It runs once, when the first
 * module that imports it does, in the order a browser runs them
 * (`strictExecutionOrder`: each stands in a function its importers call),
 * its bindings live, its `import.meta` its own. It is reached from outside
 * the packs at its own address, which answers a module that exports the
 * packs' own bindings ({@link Link.modules}): an HMR update's import of it,
 * a module the page asks for later. The story runners, which take hundreds,
 * take theirs from the packs' list of them ({@link REGISTRY_ADDRESS}), read
 * once the section that has them has run them all.
 *
 * A pack is named for its content, and none holds the stage's generation, so
 * a browser keeps it across edits and the stage's restarts: an edit moves
 * the pack its file is in, and those of the modules that import it where
 * Vite stamps its new address on them. Packs name one another by names that
 * never change, which the document's import map sends to their content's.
 */
import { createHash } from "node:crypto";
import { type CodePlace, placeAskedIn } from "@cawco/core/code-place";
import { makeJoin } from "@cawco/core/effect/join";
import { MODULES_PATH, PACKS_PATH } from "@cawco/core/stage";
import remapping from "@jridgewell/remapping";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { parse as lex } from "es-module-lexer";
import type { OutputChunk, RolldownOutput } from "rolldown";
import { importLiterals } from "./import-literals";

/** How many packs a graph's own modules are shared out over, beside its prebundled dependencies'. Our call: a page's edit sends a sixteenth of its code again. */
const PACKS = 16;

/** What stands before a module's address in the linked code: bare, so the document's import map can send every address past it to the page's own key. */
const NAMED = "cawco";
/** The list of every linked module, by its address: a module of the link's own, at an address of its own. */
const REGISTRY = "cawco-registry";
export const REGISTRY_ADDRESS = "/@cawco/linked";
/** Where Rolldown writes the packs, and each module's own exports of them, beside one another. */
const PACK_DIR = "pack";
const MODULE_DIR = "module";

/** A module of a graph: its address, the transform Vite's graph holds of it (null: it compiled to none), and whether it is a prebundled dependency. */
export interface GraphModule {
  address: string;
  prebundled: boolean;
  result: { code: string; map?: unknown } | null;
}

/** A module's code as Rolldown takes it, by the transform that wrote it. */
interface Written {
  code: string;
  /** What it imports statically, by address. */
  imports: string[];
  /** How far its first line stands moved by what is written before it. */
  moved: number;
}
const writings = new WeakMap<object, Written>();

/** An address another module is imported from that only holds within its own folder: a prebundle's chunks import one another so. */
const RELATIVE = /^\.\.?\//u;
/** A pack as a module's own exports name it. */
const PACK_NAMED = `"../${PACK_DIR}/`;
/** A module as an `import()` in a pack names it: its place among the link's. */
const MODULE_NAMED = new RegExp(
  `\\bimport\\("\\.\\./${MODULE_DIR}/(\\d+)\\.js"\\)`,
  "gu"
);

/**
 * Module `address`'s code with each stage address it imports named past
 * {@link NAMED}, and its `import.meta`, which the modules of a pack would
 * share, a variable of its own of the same length, so its places stand;
 * null where it doesn't lex.
 */
function writtenOf(address: string, result: { code: string }): Written | null {
  const kept = writings.get(result);
  if (kept) {
    return kept;
  }
  const { code } = result;
  const edits: { end: number; start: number; text: string }[] = [];
  const imports: string[] = [];
  let ownMeta = false;
  try {
    for (const { start, end, value, dynamic } of importLiterals(code)) {
      const relative = RELATIVE.test(value);
      if (!relative && (!value.startsWith("/") || value.startsWith("//"))) {
        continue;
      }
      const url = new URL(value, `http://stage${address}`);
      const named = relative ? `${url.pathname}${url.search}` : value;
      if (!dynamic) {
        imports.push(named);
      }
      edits.push({ start, end, text: JSON.stringify(`${NAMED}${named}`) });
    }
    for (const one of lex(code)[0]) {
      if (one.type === "import-meta") {
        ownMeta = true;
        edits.push({ start: one.start, end: one.end, text: "import_meta" });
      }
    }
  } catch {
    return null;
  }
  const before = ownMeta
    ? `const import_meta = __cawcoMeta(${JSON.stringify(address)});`
    : "";
  const parts = [before];
  let at = 0;
  for (const { start, end, text } of edits.toSorted(
    (a, b) => a.start - b.start
  )) {
    parts.push(code.slice(at, start), text);
    at = end;
  }
  parts.push(code.slice(at));
  const written = { code: parts.join(""), imports, moved: before.length };
  writings.set(result, written);
  return written;
}

/** Which pack a module goes in: the prebundled dependencies', which move only with the lockfile, or its folder's, so files edited together move together. */
const packOf = ({ address, prebundled }: GraphModule): string => {
  if (prebundled) {
    return "deps";
  }
  const [path = ""] = address.split("?");
  const folder = createHash("sha256")
    .update(path.slice(0, path.lastIndexOf("/")))
    .digest();
  return String(folder.readUInt32BE() % PACKS);
};

/** A pack as served: its script, and the way back from its places. */
interface Pack {
  body: string;
  /** Its source map to its modules' code as Vite serves it, as JSON. */
  map: string;
  modules: ReadonlyMap<string, GraphModule>;
  traced?: TraceMap;
}

/** A graph linked. */
interface Link {
  /** Its content's name: a page's key holds it, so an address at one key is one module for good. */
  id: string;
  /** Each module's own exports out of the packs, as a module's text, by its address. */
  modules: ReadonlyMap<string, string>;
  /** Each pack's content's name, by the name the others say it by. */
  packs: ReadonlyMap<string, string>;
}

/** Each graph's last two links, by its name: the one its next document is handed, and the one before, whose document may still be loading. */
const linksOf = new Map<string, { link: Link; of: readonly GraphModule[] }[]>();
/** The links open pages stand on, by the page's connection (host.ts `holdSection`). */
const heldBy = new Map<object, Set<string>>();
/** Every link and pack kept, by its content's name. */
const links = new Map<string, Link>();
const packs = new Map<string, Pack>();

/** What no graph is handed any more and no open page stands on is let go. */
function sweep(): void {
  const wanted = new Set([
    ...[...linksOf.values()].flat().map(({ link }) => link.id),
    ...[...heldBy.values()].flatMap((ids) => [...ids]),
  ]);
  for (const id of links.keys()) {
    if (!wanted.has(id)) {
      links.delete(id);
    }
  }
  const standing = new Set(
    [...links.values()].flatMap((link) => [...link.packs.values()])
  );
  for (const name of packs.keys()) {
    if (!standing.has(name)) {
      packs.delete(name);
    }
  }
}

/** Open page `page` stands on the link its module key `key` names, until {@link releaseLinks}. */
export function holdLink(page: object, key: string): void {
  const id = linkIn(key);
  if (id) {
    const own = heldBy.get(page) ?? new Set();
    heldBy.set(page, own.add(id));
  }
}

/** Page `page` closed. */
export function releaseLinks(page: object): void {
  if (heldBy.delete(page)) {
    sweep();
  }
}

/** Between a page's key and its link's in the module key of a document that stands on one. */
const LINKED = "~";
const linkIn = (key: string): string | undefined => key.split(LINKED)[1];
/** A document's module key as the stage's generation: its link's name off it. */
export const generationIn = (key: string): string =>
  key.split(LINKED)[0] ?? key;

/** Every module whose static imports reach one of `broken`, those with it. */
function reaching(
  broken: Iterable<string>,
  written: ReadonlyMap<string, Written>
): Set<string> {
  const importers = new Map<string, string[]>();
  for (const [address, { imports }] of written) {
    for (const one of imports) {
      importers.set(one, [...(importers.get(one) ?? []), address]);
    }
  }
  const reached = new Set(broken);
  // A set's iterator reaches what is added while it runs.
  for (const one of reached) {
    for (const up of importers.get(one) ?? []) {
      reached.add(up);
    }
  }
  return reached;
}

/** The modules Rolldown names in `error` as why it linked nothing: code it can't parse, an import of a name its module doesn't export. */
const brokenIn = (error: unknown): string[] => {
  const all =
    error instanceof Error && "errors" in error && Array.isArray(error.errors)
      ? error.errors
      : [];
  return all.flatMap(({ id }: { id?: unknown }) =>
    typeof id === "string" && id.startsWith(`${NAMED}/`)
      ? [id.slice(NAMED.length)]
      : []
  );
};

/** The list of modules `addresses` ({@link REGISTRY}), as a module's code. */
const listOf = (addresses: readonly string[]): string =>
  [
    ...addresses.map(
      (one, at) =>
        `import * as m${at} from ${JSON.stringify(`${NAMED}${one}`)};`
    ),
    `export default {${addresses.map((one, at) => `${JSON.stringify(one)}:m${at}`).join(",")}};`,
  ].join("\n");

/** `written`, each module's code by its address, linked: `into` names each one's pack. */
async function bundled(
  written: ReadonlyMap<string, Written>,
  into: (address: string) => string
): Promise<RolldownOutput> {
  const { rolldown } = await import("rolldown");
  const addresses = [...written.keys()];
  const bundle = await rolldown({
    input: Object.fromEntries([
      [REGISTRY, REGISTRY],
      ...addresses.map((one, at) => [String(at), `${NAMED}${one}`]),
    ]),
    logLevel: "silent",
    // Each module's own exports by their names, in a file of its own.
    preserveEntrySignatures: "allow-extension",
    treeshake: false,
    plugins: [
      {
        name: "cawco:link",
        resolveId: (id) =>
          id === REGISTRY || written.has(id.slice(NAMED.length))
            ? id
            : { id, external: true },
        load: (id) => ({
          code:
            id === REGISTRY
              ? listOf(addresses)
              : (written.get(id.slice(NAMED.length))?.code ?? ""),
          moduleType: "js",
        }),
      },
    ],
  });
  try {
    return await bundle.generate({
      format: "es",
      entryFileNames: `${MODULE_DIR}/[name].js`,
      chunkFileNames: `${PACK_DIR}/[name].js`,
      strictExecutionOrder: true,
      // A name an edit leaves alone stays, so the packs that import it do.
      minifyInternalExports: false,
      sourcemap: "hidden",
      sourcemapExcludeSources: true,
      codeSplitting: {
        // Each module in its own pack, never in that of the first to import it.
        includeDependenciesRecursively: false,
        groups: [
          {
            debugName: "packs",
            name: (id) =>
              id === REGISTRY ? REGISTRY : into(id.slice(NAMED.length)),
          },
        ],
      },
    });
  } finally {
    await bundle.close();
  }
}

const hashed = (text: string): string =>
  createHash("sha256").update(text).digest("base64url");

const isChunk = (one: RolldownOutput["output"][number]): one is OutputChunk =>
  one.type === "chunk";

/**
 * Graph `modules` linked. A module that compiled to nothing, or that doesn't
 * link, stays out, asked for at its own address as any module the packs
 * don't hold: the browser says what is wrong with it. So does every module
 * that reaches it, so its failure is theirs alone.
 */
async function linkOf(modules: readonly GraphModule[]): Promise<Link> {
  const by = new Map(modules.map((one) => [one.address, one]));
  let written = new Map(
    modules.flatMap(({ address, result }) => {
      const code = result && writtenOf(address, result);
      return code ? [[address, code] as const] : [];
    })
  );
  const without = (broken: Iterable<string>) => {
    const out = reaching(broken, written);
    written = new Map([...written].filter(([one]) => !out.has(one)));
  };
  without(
    modules.map(({ address }) => address).filter((one) => !written.has(one))
  );
  let output: RolldownOutput["output"] | undefined;
  while (!output) {
    try {
      ({ output } = await bundled(written, (address) => {
        const one = by.get(address);
        return one ? packOf(one) : REGISTRY;
      }));
    } catch (error) {
      const broken = brokenIn(error).filter((one) => written.has(one));
      if (broken.length === 0) {
        throw error;
      }
      without(broken);
    }
  }
  const addresses = [...written.keys()];
  const named = new Map<string, string>();
  const texts = new Map<string, string>();
  for (const { code: text, facadeModuleId, fileName, map } of output.filter(
    isChunk
  )) {
    if (!fileName.startsWith(`${PACK_DIR}/`)) {
      if (facadeModuleId) {
        texts.set(
          facadeModuleId === REGISTRY
            ? REGISTRY_ADDRESS
            : facadeModuleId.slice(NAMED.length),
          text.replaceAll(PACK_NAMED, `"${PACKS_PATH}`)
        );
      }
      continue;
    }
    const code = text.replace(
      MODULE_NAMED,
      (_whole, at) => `import(${JSON.stringify(`${NAMED}${addresses[at]}`)})`
    );
    const name = hashed(code);
    named.set(fileName.slice(PACK_DIR.length + 1), name);
    if (!packs.has(name)) {
      packs.set(name, {
        body: `${code}\n//# sourceMappingURL=${name}.map`,
        map: map?.toString() ?? "",
        modules: by,
      });
    }
  }
  const id = hashed(JSON.stringify([[...named], [...texts]]));
  return { id, modules: texts, packs: named };
}

const linking = makeJoin<string, Link, Error>();

/** Whether `modules` are the very transforms `were`. */
const sameGraph = (
  modules: readonly GraphModule[],
  were: readonly GraphModule[]
): boolean =>
  modules.length === were.length &&
  modules.every(
    ({ address, result }, at) =>
      were[at]?.address === address && were[at]?.result === result
  );

/** Graph `name`'s link, its modules `of`: the last one made while no module of it changed, else made now. */
export async function linked(
  name: string,
  of: readonly GraphModule[]
): Promise<Link> {
  // In the order of their addresses: the graph is walked as its transforms end, another order each time.
  const modules = of.toSorted((a, b) => (a.address < b.address ? -1 : 1));
  for (;;) {
    const [last] = linksOf.get(name) ?? [];
    if (last && sameGraph(modules, last.of)) {
      return last.link;
    }
    await linking.runPromise(name, async () => {
      const link = await linkOf(modules);
      links.set(link.id, link);
      const before = linksOf.get(name)?.[0];
      linksOf.set(name, [{ link, of: modules }, ...(before ? [before] : [])]);
      sweep();
      return link;
    });
  }
}

/**
 * What a document at module key `key` stands on `link` by, for its head,
 * before any module of it: its import map, each module's `import.meta`, and
 * the packs, asked for at once.
 */
export function linkHead(link: Link, key: string): string {
  const imports = {
    [`${NAMED}/`]: `${MODULES_PATH}${key}/`,
    ...Object.fromEntries(
      [...link.packs].map(([name, at]) => [
        `${PACKS_PATH}${name}`,
        `${PACKS_PATH}${at}`,
      ])
    ),
  };
  return [
    `<script type="importmap">${JSON.stringify({ imports })}</script>`,
    `<script>__cawcoMeta=(address)=>({url:location.origin+${JSON.stringify(`${MODULES_PATH}${key}`)}+address})</script>`,
    ...[...link.packs.values()].map(
      (at) => `<link rel="modulepreload" href="${PACKS_PATH}${at}">`
    ),
  ].join("");
}

/** The module key of a document that stands on `link`, its page's key `key`. */
export const linkedKey = (key: string, link: Link): string =>
  `${key}${LINKED}${link.id}`;

/** Module `address` out of the packs a document at `key` stands on; undefined for one they don't hold. */
export const linkedModule = (
  key: string,
  address: string
): string | undefined => links.get(linkIn(key) ?? "")?.modules.get(address);

const MAP_END = ".map";

/** A place in pack `pack`, both from 1, as one in the code Vite serves of the module there; null for none. */
function placeIn(
  pack: Pack,
  { column, line }: { column: number; line: number }
): CodePlace | null {
  pack.traced ??= new TraceMap(pack.map);
  const at = originalPositionFor(pack.traced, { line, column: column - 1 });
  if (at.source === null) {
    return null;
  }
  const address = addressOf(at.source);
  const result = pack.modules.get(address)?.result;
  const moved =
    at.line === 1 && result ? (writings.get(result)?.moved ?? 0) : 0;
  return {
    path: address,
    line: at.line,
    column: Math.max(0, at.column - moved) + 1,
  };
}

/** A pack's source as Rolldown names it in its map (a path up from the pack), as the module's address. */
const addressOf = (source: string): string =>
  source.slice(source.indexOf(`${NAMED}/`) + NAMED.length);

/** What the stage answers at {@link PACKS_PATH}: a pack, its source map to the project's own files, or a place in it; undefined for a pack it holds no more. */
export function packServed(
  url: URL
): { body: string; type: "application/json" | "text/javascript" } | undefined {
  const asked = url.pathname.slice(PACKS_PATH.length);
  const forMap = asked.endsWith(MAP_END);
  const pack = packs.get(forMap ? asked.slice(0, -MAP_END.length) : asked);
  if (!pack) {
    return;
  }
  const place = placeAskedIn(url.searchParams);
  if (place) {
    return {
      body: JSON.stringify(placeIn(pack, place)),
      type: "application/json",
    };
  }
  if (forMap) {
    const whole = remapping(pack.map, (source) => {
      const map = pack.modules.get(addressOf(source))?.result?.map;
      return typeof map === "object" && map !== null && "mappings" in map
        ? JSON.stringify(map)
        : null;
    });
    return { body: whole.toString(), type: "application/json" };
  }
  return { body: pack.body, type: "text/javascript" };
}
