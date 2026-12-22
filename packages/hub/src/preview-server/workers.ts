/**
 * The machine origins whose app registered a service worker in a person's
 * browser. Such a worker answers its origin's every load from then on, so it
 * could read a document's ticket for its page's write key off the answer
 * before the browser does (core page-writes.ts): a load there is ticketed
 * no more (serve.ts `ticketsMachine`). A browser fetches a worker's script
 * with `Service-Worker: script`, which nothing else sends, so every one
 * registered was asked for here first.
 *
 * Kept beside the hub's database, by origin and device: a worker outlives
 * this process, and another device's browser holds none of it.
 */
import { dirname, join } from "node:path";
import { readRecordSync, writeStateFileSync } from "@cawco/core/state-file";
import { z } from "zod";
import { DB_PATH } from "../config";

const FILE = join(dirname(DB_PATH), "preview-workers.json");

const RegisteredSchema = z.array(z.string());

let known: Set<string> | undefined;
const registered = (): Set<string> => {
  known ??= new Set(readRecordSync(FILE, RegisteredSchema));
  return known;
};

const nameOf = (key: string, deviceId: string | null): string =>
  `${key} ${deviceId ?? "-"}`;

/** Origin `key`'s app registers a service worker in device `deviceId`'s browser: kept before its script is served. */
export const workerRegistered = (
  key: string,
  deviceId: string | null
): void => {
  const held = registered();
  const name = nameOf(key, deviceId);
  if (!held.has(name)) {
    held.add(name);
    writeStateFileSync(FILE, JSON.stringify([...held]));
  }
};

/** Whether a service worker of origin `key`'s app may answer its loads in device `deviceId`'s browser. */
export const hasWorker = (key: string, deviceId: string | null): boolean =>
  registered().has(nameOf(key, deviceId));
