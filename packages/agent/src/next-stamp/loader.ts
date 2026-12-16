/**
 * The loader `next dev` runs on each of the project's own script files,
 * under Turbopack and under webpack, ahead of every other (./adapter.cjs
 * adds it): each element the file writes stamped with its own place, and
 * the map back to the file as written (stage-host stamp.ts). Bundled into a
 * CommonJS file (stage-host build.ts `buildNextStampLoader`), which Next's
 * own Node loads from CawCo's install and which requires the stamp beside it.
 *
 * Its one option, `root`, is the project's dir: Turbopack takes a loader's
 * options only as JSON. A file it can't stamp is passed on as written, and
 * Next is told why as the loader's warning, once for each version of it.
 */
import { sep } from "node:path";
import { stampedModule } from "../stage-host/stamp";

/** What of webpack's loader context this loader reads, which Turbopack's gives too. */
interface LoaderContext {
  async: () => (error: Error | null, code?: string, map?: object) => void;
  emitWarning: (warning: Error) => void;
  getOptions: () => { root: string };
  resourcePath: string;
}

/** @public The loader Next runs: a webpack loader, which Turbopack runs as webpack does. */
export default function stampLoader(this: LoaderContext, source: string): void {
  const done = this.async();
  const { root } = this.getOptions();
  const file = this.resourcePath;
  if (
    !file.startsWith(`${root}${sep}`) ||
    file.includes(`${sep}node_modules${sep}`)
  ) {
    done(null, source);
    return;
  }
  stampedModule(source, file, root, { fileType: "jsx" }, (message) =>
    this.emitWarning(new Error(message))
  ).then(
    (stamped) =>
      stamped
        ? done(null, stamped.code, { ...stamped.map })
        : done(null, source),
    // Never a module that compiles turned into one that doesn't.
    () => done(null, source)
  );
}
