/**
 * How this machine launches the browser tool CawCo carries (core
 * browser-tool.ts): the package's own program, from the tree this build
 * holds it in, on the bun this build runs on. No npm, Node or network: a
 * machine that installed CawCo and nothing else has all of it.
 *
 * It runs on Bun as on Node: every kind of its tools (pages, input,
 * scripts, screenshots, network, a trace, Lighthouse, a heap snapshot, the
 * DevTools window) answered alike on both at 1.17.0 with Bun 1.4.5.
 */
import { join } from "node:path";
import { BROWSER_TOOL_PACKAGE } from "@cawco/core/browser-tool";
import type { FleetMcpConfig } from "@cawco/core/fleet";
import { packageFolder } from "@cawco/core/published-package";
import { BUN_SCRIPT_ENV, bunScriptRuntime } from "../bun-runtime";

/** The package's program (its package.json `bin`). */
const PROGRAM = "out/Default/gen/src/bin/chrome-devtools-mcp.js";

/**
 * What it would send to Google unasked, off: its own usage statistics, and
 * the addresses a performance trace visits, for their field data (its
 * `--help`: "Set to false to opt-out"). Nobody who has it as part of CawCo
 * was asked.
 */
const SENDS_NOTHING = ["--no-usage-statistics", "--no-performance-crux"];

/** The browser tool's launch, `args` the row's own after its name. */
export const browserToolLaunch = (
  args: readonly string[],
  path: string
): FleetMcpConfig => ({
  command: bunScriptRuntime(),
  args: [
    join(packageFolder(BROWSER_TOOL_PACKAGE, import.meta.dir), PROGRAM),
    ...SENDS_NOTHING,
    ...args,
  ],
  env: {
    ...BUN_SCRIPT_ENV,
    // Its version moves with CawCo's own updates: no npm to look a newer one up in.
    CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1",
    PATH: path,
  },
});
