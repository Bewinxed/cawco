/**
 * The one-load origins (db/previews.ts `loadOrigin`) whose frame was handed
 * its page's write key (core page-writes.ts), so that none is handed one
 * again. A page's script can leave its address and come back to it through
 * another site, or by the history, and such a load reads as any other site's
 * does; a blank window the page opened before still holds the frame, and
 * would reach the page there before its overlay. The dashboard loads a page
 * again on an origin it was never on (dashboard preview-reach.svelte.ts
 * `renew`), which no such window reaches.
 *
 * Kept beside the hub's database: a frame, and the window that holds it,
 * outlive this process.
 */
import { dirname, join } from "node:path";
import { readRecordSync, writeStateFileSync } from "@cawco/core/state-file";
import { z } from "zod";
import { DB_PATH } from "../config";

const FILE = join(dirname(DB_PATH), "preview-keyed-loads.json");

const KeyedSchema = z.array(z.string());

let known: Set<string> | undefined;
const keyed = (): Set<string> => {
  known ??= new Set(readRecordSync(FILE, KeyedSchema));
  return known;
};

/** Origin `key`'s page is being handed its key: kept before it is, with those of `held`, the origins that keep a port. */
export const loadKeyed = (key: string, held: readonly string[]): void => {
  if (keyed().has(key)) {
    return;
  }
  known = new Set([...keyed()].filter((one) => held.includes(one))).add(key);
  writeStateFileSync(FILE, JSON.stringify([...known]));
};

/** Whether origin `key`'s page was handed its key already. */
export const wasKeyed = (key: string): boolean => keyed().has(key);
