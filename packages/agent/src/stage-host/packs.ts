/**
 * A width's document's module graph in packs (core `PackPlan`).
 *
 * A graph of the dashboard is some 1,650 modules. Asked for one by one,
 * each crosses the hub's preview server, the machine's listener and the
 * workspace's bridge on its own: 4 s of a warm stage's open on a desk, and
 * 19 s at a phone's round trip and speed, where the code itself is 6 MB
 * gzipped, under 2 s of that phone's link. So the stage hands a document its
 * whole graph in a few files.
 *
 * Nothing is bundled: a pack is each module's code as Vite serves it, one
 * after another, and the page makes each a module of its own again (canvas
 * packs.ts). So what a module is stays as Vite made it: its `import.meta`,
 * its live bindings, the order it runs in, its HMR boundary, its address in
 * a stack. A module asked for later (an HMR update, an `import()` as a
 * page's code runs) comes from its own address as it always did, and what
 * it imports is the page's one copy.
 *
 * A pack is named for its content, and no module's text in one holds the
 * stage's generation, so a browser keeps it across edits and the stage's
 * restarts: an edit moves the pack its file is in, and those of the modules
 * that import it where Vite stamps its new address on them.
 */
import { createHash } from "node:crypto";
import { PACKED_NAME, PACKS_PATH, type PackPlan } from "@cawco/core/stage";
import { importLiterals } from "./import-literals";

/** How many packs a graph's own modules are shared out over, beside its prebundled dependencies'. Our call: a page's edit sends a sixteenth of its code again, and sixteen requests go out at once on any connection. */
const PACKS = 16;

/** One module of a pack: its code as bytes and their hash, the addresses it imports, and whether it reads its own. */
interface Piece {
  bytes: Uint8Array;
  hash: Uint8Array;
  imports: string[];
  readsUrl: boolean;
}

/** Each module's piece, by the transform that wrote it: made once however many graphs hold it. */
const pieces = new WeakMap<object, Piece>();

/** An address another module is imported from that only holds within its own folder: a prebundle's chunks import one another so. */
const RELATIVE = /^\.\.?\//u;

/**
 * Module `address`'s `code` as a pack holds it, and the addresses it
 * imports: each written as the page's import map names it. A module's code
 * in a pack is loaded from no address of the stage's, so neither a path nor
 * a relative one would resolve.
 */
function namedImports(
  code: string,
  address: string
): { code: string; imports: string[] } {
  const imports: string[] = [];
  const parts: string[] = [];
  let at = 0;
  for (const { start, end, value } of importLiterals(code)) {
    const relative = RELATIVE.test(value);
    if (!relative && (!value.startsWith("/") || value.startsWith("//"))) {
      continue;
    }
    const url = new URL(value, `http://stage${address}`);
    const named = relative ? `${url.pathname}${url.search}` : value;
    imports.push(named);
    parts.push(code.slice(at, start), JSON.stringify(`${PACKED_NAME}${named}`));
    at = end;
  }
  parts.push(code.slice(at));
  return { code: parts.join(""), imports };
}

/** Module `address`'s piece of a pack, off `result`, its transform as Vite's graph holds it; null where its code doesn't lex: the page asks for it on its own, and the browser says what is wrong with it. */
export function packed(
  address: string,
  result: { code: string }
): Piece | null {
  const kept = pieces.get(result);
  if (kept) {
    return kept;
  }
  let named: ReturnType<typeof namedImports>;
  try {
    named = namedImports(result.code, address);
  } catch {
    return null;
  }
  // Each on lines of its own: one may end in a comment.
  const bytes = Buffer.from(`${named.code}\n`);
  const piece = {
    bytes,
    hash: createHash("sha256").update(bytes).digest(),
    imports: named.imports,
    readsUrl: named.code.includes("import.meta.url"),
  };
  pieces.set(result, piece);
  return piece;
}

/** The packs each graph was last handed, by the graph's name: a pack's bytes are its pieces', held once. */
const handed = new Map<string, Map<string, Uint8Array[]>>();

/** Which pack a module goes in: the prebundled dependencies', which move only with the lockfile, or its folder's, so files edited together move together. */
const packOf = (address: string, prebundled: boolean): string => {
  if (prebundled) {
    return "deps";
  }
  const [path = ""] = address.split("?");
  const folder = createHash("sha256")
    .update(path.slice(0, path.lastIndexOf("/")))
    .digest();
  return String(folder.readUInt32BE() % PACKS);
};

/**
 * The plan of graph `name`'s packs, for states files `sections`: `modules`, each address with its piece
 * (null: asked for on its own), at the page's key prefix `at`. What a
 * packed module imports only as its code runs is outside them: asked for at
 * its own address, by the name the pack says it by.
 */
export function packPlanOf(
  name: string,
  at: string,
  sections: string[],
  modules: { address: string; piece: Piece | null; prebundled: boolean }[]
): PackPlan {
  const outside = new Set(
    modules.flatMap(({ address, piece }) => piece?.imports ?? [address])
  );
  const shared = new Map<string, { address: string; piece: Piece }[]>();
  for (const { address, piece, prebundled } of modules) {
    if (!piece) {
      continue;
    }
    outside.delete(address);
    const into = packOf(address, prebundled);
    const had = shared.get(into) ?? [];
    had.push({ address, piece });
    shared.set(into, had);
  }
  const bodies = new Map<string, Uint8Array[]>();
  const packs = [...shared.values()].map((held) => {
    // In the order of their addresses: the graph is walked as its transforms end, another order each start.
    const inOrder = held.toSorted((a, b) => (a.address < b.address ? -1 : 1));
    // Named by its pieces' hashes, each made once: hashing a graph's 20 MB again for each document took 40 ms of it.
    const hash = createHash("sha256");
    for (const { piece } of inOrder) {
      hash.update(piece.hash);
    }
    const address = `${PACKS_PATH}${hash.digest("base64url")}`;
    bodies.set(
      address,
      inOrder.map(({ piece }) => piece.bytes)
    );
    return {
      at: address,
      modules: inOrder.map(
        ({ address: one, piece }): [string, number, 0 | 1] => [
          one,
          piece.bytes.byteLength,
          piece.readsUrl ? 1 : 0,
        ]
      ),
    };
  });
  handed.set(name, bodies);
  return { at, outside: [...outside], packs, sections };
}

/** The pack at `address`, whole; undefined where no graph was last handed it: the page then asks for its modules one by one. */
export function packServed(address: string): Uint8Array | undefined {
  for (const bodies of handed.values()) {
    const body = bodies.get(address);
    if (body) {
      return Buffer.concat(body);
    }
  }
}
