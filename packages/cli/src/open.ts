/**
 * `cawco open`: the dashboard in the person's browser, let in. Where the hub
 * requires paired devices and runs on this machine, the address carries a
 * one-time way in the hub gives this machine's own user (hub-request.ts): so
 * a browser here never needs another device to approve it, and a browser on
 * the person's own computer opens a hub they installed over SSH. The way in
 * is the address's fragment, which no request carries: the page hands it to
 * the hub itself (dashboard hub-auth.svelte.ts `enterByLink`).
 *
 * An opener takes the address as an argument, which another account on this
 * computer can read while it runs. The link is spent by the browser it opens
 * within a second or two; one that got there first would leave the person's
 * browser saying the link was used, and its device in the list to remove. A
 * page on disk that sends the browser on would hide it, and a browser packed
 * as a snap or flatpak reads neither a hidden folder nor another's /tmp.
 */
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { readInstallation } from "@cawco/core/binary-installation";
import { databaseHolder } from "@cawco/core/db-lock";
import { WAY_IN_FRAGMENT, WAY_IN_MS } from "@cawco/core/hub-auth";
import { keptListens } from "@cawco/core/hub-listens";
import { hubDbPath } from "@cawco/core/paths/hub";
import { localDashboardPort } from "@cawco/core/ports";
import { reachableLinks } from "@cawco/core/reachable-links";
import { askHub, HubRequestError } from "./hub-request";
import { hasScreen, openPage, sshAddress } from "./screen";

/** This machine's IPv4 addresses on the links other devices reach it by. */
const networkAddresses = async (): Promise<string[]> => {
  const reachable = new Set((await reachableLinks()).map((link) => link.name));
  return Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    reachable.has(name)
      ? (entries ?? [])
          .filter((entry) => entry.family === "IPv4" && !entry.internal)
          .map((entry) => entry.address)
      : []
  );
};

/** The dashboard's port on this machine: the one its install recorded, else CawCo's own. */
const dashboardPort = async (): Promise<number> => {
  const url = (await readInstallation())?.dashboardUrl;
  return url ? Number(new URL(url).port) : localDashboardPort();
};

/** Where the person opens the dashboard, and what they are told with it. */
interface Way {
  /** The hub answers on this machine alone, and the person is not at its screen: the address opens only there. */
  hereOnly: boolean;
  /** Whether the address lets one browser in, once. */
  once: boolean;
  /** This machine's other addresses the dashboard answers at, when the person is not at its screen. */
  others: string[];
  url: string;
}

/** The dashboard's address for whoever runs this command, with a way in where the hub here asks for one. */
const wayToOpen = async (): Promise<Way> => {
  const port = await dashboardPort();
  const db = hubDbPath();
  const hubHere = existsSync(db);
  if (hubHere && (await databaseHolder(db)) === undefined) {
    throw new HubRequestError(
      "the hub on this machine is not running. Start it with `cawco service restart hub`."
    );
  }
  const answer = hubHere ? await askHub(db, "way-in") : { ok: true as const };
  if (answer === "gone") {
    throw new HubRequestError(
      "the hub on this machine stopped before it answered. `cawco status` says why."
    );
  }
  const { token } = answer;
  // A hub that answers here alone is on `localhost`, whoever asks.
  const hereOnly = !hasScreen() && hubHere && keptListens() === "here";
  const away = !(hasScreen() || hereOnly) && hubHere;
  const at = away ? await networkAddresses() : [];
  const first = (away ? (sshAddress() ?? at[0]) : undefined) ?? "localhost";
  return {
    hereOnly,
    once: token !== undefined,
    others: at.filter((one) => one !== first).map((one) => `${one}:${port}`),
    url: `http://${first}:${port}/${token ? `#${WAY_IN_FRAGMENT}=${token}` : ""}`,
  };
};

/** Opens the dashboard where there is a screen, and says its address either way: the lines printed. */
export const openDashboard = async (): Promise<string[]> => {
  // The browser is given a link of its own, so the one printed still lets one
  // in where nothing opened, or it opened in a browser the person isn't in.
  const opened = hasScreen() && openPage((await wayToOpen()).url);
  const { hereOnly, once, others, url } = await wayToOpen();
  const minutes = WAY_IN_MS / 60_000;
  const lead = hereOnly
    ? "CawCo answers on this machine only. Open it in a browser here:"
    : "Open CawCo in your browser:";
  return [
    opened ? "Opening CawCo in your browser:" : lead,
    `  ${url}`,
    ...(once
      ? [
          `The link lets in one browser and works for ${minutes} minutes. cawco open makes another.`,
        ]
      : []),
    ...(others.length > 0
      ? [`This machine also answers at ${others.join(", ")}.`]
      : []),
  ];
};
