/**
 * The machine's capabilities, every registered harness's CLI among them: the
 * one probe the daemon and the CLI run. Apart from capabilities.ts, which
 * the browser and the boundary read for the browser's executable alone and
 * which so never loads the adapters.
 */
import type { MachineCapabilities } from "@cawco/core/capabilities";
import { probeCapabilities } from "./capabilities";
import { harnesses } from "./harnesses";

/** What this machine can do, read fresh: on registration and every explicit probe. */
export const probeMachineCapabilities = (): Promise<MachineCapabilities> =>
  probeCapabilities(harnesses());

/** Whether any harness's CLI is on this machine now, found as {@link probeMachineCapabilities} finds each. */
export const anyHarnessInstalled = async (): Promise<boolean> => {
  const found = await Promise.all(
    harnesses().map((adapter) => adapter.cli.find())
  );
  return found.some(Boolean);
};
