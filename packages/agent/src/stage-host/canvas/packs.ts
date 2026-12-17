/**
 * A width's document's modules, loaded from their packs (core `PackPlan`,
 * host packs.ts): a script of its own in the document's head, run before
 * any module of the page's. Each module's code is a slice of its pack, made
 * a module by a `blob:` address of its own (packs-worker.ts), and the import
 * map, which must stand before the first module loads, gives that address to
 * whoever asks for the module: by its address on the stage (an HMR update's
 * import of it, a story runner's, host.ts `keyedModule`) or by its name in
 * a pack. One module, one instance, however it is asked for.
 *
 * A slice copies nothing and reads nothing: the browser decodes a module's
 * text once, as it compiles it.
 */
import { PACK_PLAN_ID, PACKED_NAME, type PackPlan } from "@cawco/core/stage";
import type { FrameEntry } from "./page";

/** Bundled in by build.ts: packs-worker.ts, a script of its own. */
declare const __PACKS_WORKER__: string;

declare global {
  interface Window {
    /** Settles the document's entry ({@link Window.__cawcoFrame}) with what the entry module loaded (host.ts `entryModule`). */
    __cawcoEntered?: (entry: Promise<FrameEntry>) => void;
    /** Each packed module's own address on the stage, by the `blob:` address it runs at (canvas measure.ts `readPacked`). */
    __cawcoPacked?: ReadonlyMap<string, string>;
  }
}

/** The page's module scripts as the stage holds them back (host.ts `packedPage`). */
const HELD = 'script[type="cawco-module"]';

const plan = document.getElementById(PACK_PLAN_ID)?.textContent ?? "";
const worker = new Worker(
  URL.createObjectURL(new Blob([__PACKS_WORKER__], { type: "text/javascript" }))
);

/** The import map the packs make, as its JSON. */
const made = new Promise<string>((done, failed) => {
  worker.addEventListener("message", (event) => done(event.data));
  worker.addEventListener("error", (event) =>
    failed(new Error(`[cawco] the packs did not load: ${event.message}`))
  );
  worker.postMessage([plan, location.origin]);
});

/**
 * `entry` as the page is handed it, the packs let go once the page has
 * loaded all they hold: the shared styles and the preview file, and each
 * section they were made for. A module the document has loaded answers
 * every later import of it, its `blob:` address gone or not. While one of
 * them has failed, what it never reached may still be asked for (a save
 * that mends it), so they stay.
 */
function lettingGo(entry: FrameEntry): FrameEntry {
  const { sections }: PackPlan = JSON.parse(plan);
  const owed = new Set<string | undefined>([undefined, ...sections]);
  const paid = <T>(loading: Promise<T>, of?: string): Promise<T> =>
    loading.then((loaded) => {
      if (owed.delete(of) && owed.size === 0) {
        worker.terminate();
      }
      return loaded;
    });
  return {
    ...entry,
    load: (file, fresh) => paid(entry.load(file, fresh), file),
    shared: () => paid(entry.shared()),
  };
}

/** The page's module scripts, let go in their order. */
function release(failed: (error: Error) => void): void {
  for (const held of document.querySelectorAll<HTMLScriptElement>(HELD)) {
    const script = document.createElement("script");
    for (const { name, value } of held.attributes) {
      script.setAttribute(name, value);
    }
    script.type = "module";
    // A script made by script runs as soon as it can unless it is told to keep its turn.
    script.async = false;
    script.textContent = held.textContent;
    script.addEventListener("error", () =>
      failed(new Error(`[cawco] ${script.src} did not load`))
    );
    held.replaceWith(script);
  }
}

async function load(failed: (error: Error) => void): Promise<void> {
  if (document.readyState === "loading") {
    await new Promise((done) => {
      document.addEventListener("DOMContentLoaded", done, { once: true });
    });
  }
  const map = document.createElement("script");
  map.type = "importmap";
  map.textContent = await made;
  const { imports }: { imports: Record<string, string> } = JSON.parse(
    map.textContent
  );
  window.__cawcoPacked = new Map(
    Object.entries(imports).flatMap(([own, at]) =>
      at.startsWith("blob:") && !own.startsWith(PACKED_NAME) ? [[at, own]] : []
    )
  );
  document.head.append(map);
  release(failed);
}

window.__cawcoFrame = new Promise((done, failed) => {
  window.__cawcoEntered = (entry) => done(entry.then(lettingGo));
  load(failed).catch(failed);
});
