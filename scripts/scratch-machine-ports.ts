/**
 * Preloaded into the scratch machine's agent (scratch-machine.ts `run`): its
 * browsers' gate and ports (core browser.ts `BROWSER_PORTS`, fixed, with no
 * variable to move them) are served 30000 higher, so the scratch agent runs
 * beside a machine's own agent, which holds them. Nothing else changes.
 */
import { BROWSER_PORTS } from "../packages/core/src/browser";

// @limit measured: the browsers' range moved to 44070-44131, clear of it and of the scratch stack's ports (scratch-stack.sh: a dashboard port, its hub one above, previews 200-250 above)
const SHIFT = 30_000;

const serve = Bun.serve.bind(Bun);
Object.assign(Bun, {
  serve: ((options: Parameters<typeof Bun.serve>[0]) => {
    const port = "port" in options ? Number(options.port) : Number.NaN;
    if (port >= BROWSER_PORTS.first && port <= BROWSER_PORTS.last) {
      Object.assign(options, { port: port + SHIFT });
    }
    return serve(options);
  }) as typeof Bun.serve,
});
