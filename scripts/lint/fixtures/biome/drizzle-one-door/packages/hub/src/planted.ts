// Planted for scripts/lint/drizzle-one-door.grit: drizzle opened past the hub's one door.
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import type { BunSQLiteDatabase as Db } from "drizzle-orm/bun-sqlite";

export const open = (path: string): BunSQLiteDatabase & Db => drizzle(path);
