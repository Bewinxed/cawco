// Planted for scripts/lint/in-array-names-some.grit: drizzle's own inArray, then what it leaves alone.
import { inArray, notInArray } from "drizzle-orm";
import { and, notInArray as besides } from "drizzle-orm";
import { inArray as named } from "./db/in-array";

export const taken = [inArray, notInArray, and, besides, named];
