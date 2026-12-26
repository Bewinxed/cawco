/**
 * Whether this machine runs off its battery now, so work nobody waits on is
 * left for when it doesn't. Linux says it in sysfs, one folder a supply
 * (https://docs.kernel.org/power/power_supply_class.html): a battery of the
 * system's own that is `Discharging`, never a mouse's or a phone's (scope
 * `Device`). macOS says it in the first line of `pmset -g batt`: "Now
 * drawing from 'Battery Power'". A machine that says neither has none.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { systemProgram } from "@cawco/core/workspace-needs";

const SUPPLIES = "/sys/class/power_supply";

/** What supply `name` says of `what`; empty where it says nothing. */
const saidOf = (name: string, what: string): Promise<string> =>
  readFile(join(SUPPLIES, name, what), "utf8").then(
    (text) => text.trim(),
    () => ""
  );

export async function onBattery(): Promise<boolean> {
  if (process.platform === "darwin") {
    const said = Bun.spawn([systemProgram("pmset"), "-g", "batt"], {
      env: process.env,
      stderr: "ignore",
      stdout: "pipe",
    });
    return (await new Response(said.stdout).text()).includes("'Battery Power'");
  }
  const names = await readdir(SUPPLIES).catch((): string[] => []);
  const drained = await Promise.all(
    names.map(
      async (name) =>
        (await saidOf(name, "type")) === "Battery" &&
        (await saidOf(name, "scope")) !== "Device" &&
        (await saidOf(name, "status")) === "Discharging"
    )
  );
  return drained.includes(true);
}
