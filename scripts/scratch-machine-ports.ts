/**
 * Preloaded into the scratch machine's agent (scratch-machine.ts `run`): its
 * browsers' gate and ports (core browser.ts `BROWSER_PORTS`, fixed, with no
 * variable to move them) are served from `SCRATCH_BROWSER_PORTS_FROM`, which
 * scratch-machine.ts reads off its stack's own ports, so the scratch agent
 * runs beside a machine's own agent, which holds the fixed range, and beside
 * another scratch stack on other ports. Nothing else changes.
 */
import { BROWSER_PORTS } from "../packages/core/src/browser";

const from = Number(process.env.SCRATCH_BROWSER_PORTS_FROM);
if (!Number.isInteger(from)) {
  throw new Error(
    "scratch-machine-ports.ts: SCRATCH_BROWSER_PORTS_FROM names no port; scratch-machine.ts sets it"
  );
}
const SHIFT = from - BROWSER_PORTS.first;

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
