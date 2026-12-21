/**
 * How the sidebar's lists are grouped, kept per browser (and copied to
 * the server, which draws the first paint by them: kept.svelte.ts) the way
 * folder-prefs keeps a shut folder: Recent's up to three levels (Day,
 * Project, Area, Machine; Day then Project until the reader picks), its
 * Older's own up to two (Project, Time, Area, Machine; Project alone) and
 * Projects' up to two (Area, Machine; Area first). The rail and the phone's
 * home read the one answer. A level by area is skipped while no project has
 * one, its pick kept. Which group parents are folded is kept here too, by
 * their fold's name: Older and every group in it start folded, every other
 * group open.
 */
import { isOneOf } from "@cawco/core/one-of";
import { z } from "zod";
import { parseJson, stored, writeJson } from "../../platform/storage";
import { drawnFrom } from "../kept.svelte";
import { areas } from "./areas.svelte";

/** What one level of Recent groups its sessions by. */
export type GroupBy = "day" | "project" | "area" | "machine";
/** What one level of Recent's Older groups its sessions by. */
export type OlderGroupBy = "project" | "time" | "area" | "machine";
/** What one level of Projects groups its projects by. */
export type ProjectGroupBy = "area" | "machine";

/** A list's levels in order, a cleared one `null`. */
export type Levels<T extends string> = (T | null)[];

export const RECENT_OPTIONS: readonly GroupBy[] = [
  "day",
  "project",
  "area",
  "machine",
];
export const OLDER_OPTIONS: readonly OlderGroupBy[] = [
  "project",
  "time",
  "area",
  "machine",
];
export const PROJECT_OPTIONS: readonly ProjectGroupBy[] = ["area", "machine"];

const RECENT_KEY = "cawco-recent-groups";
const OLDER_KEY = "cawco-older-groups";
const PROJECTS_KEY = "cawco-project-groups";
const FOLDS_KEY = "cawco-recent-folds";

/** The levels as `raw` holds them, each one an option or cleared, `count` of them. */
function levelsOf<T extends string>(
  raw: string | null,
  options: readonly T[],
  fallback: Levels<T>
): Levels<T> {
  const kept = parseJson(raw, z.array(z.string().nullable()), fallback);
  if (kept.length !== fallback.length) {
    return fallback;
  }
  return kept.map((by) => (isOneOf(options, by) ? by : null));
}

const recentOf = (raw: string | null) =>
  levelsOf<GroupBy>(raw, RECENT_OPTIONS, ["day", "project", null]);
const olderOf = (raw: string | null) =>
  levelsOf<OlderGroupBy>(raw, OLDER_OPTIONS, ["project", null]);
const projectsOf = (raw: string | null) =>
  levelsOf<ProjectGroupBy>(raw, PROJECT_OPTIONS, ["area", null]);

/** The fold's name of Today's groups and Yesterday's, in place of either day's. */
const LATELY = "lately";
/** A fold named by its day, today's or yesterday's: no group reads one. */
const BY_ITS_DAY = /(?:^|\/)day:(?:today|yesterday)\//u;

/**
 * The name a group's own groups keep their folds under: its own, but for
 * Today and Yesterday, which share one, so a project folded under Today is
 * folded under Yesterday once midnight has moved its sessions there.
 */
export const foldUnder = (path: string, by: string, key: string): string =>
  by === "day" && (key === "today" || key === "yesterday")
    ? `${path.slice(0, path.lastIndexOf("/") + 1)}${LATELY}`
    : path;

/**
 * A parent folded by default: Older, at the list's top level, every group
 * in it, and a project's running sessions under its row in Projects.
 */
const foldedAtFirst = (name: string): boolean =>
  name === "day:older" ||
  name.startsWith("day:older/") ||
  name.startsWith("running:");

/** The folds as kept, only those a group reads and that differ from its default. */
const foldsOf = (raw: string | null): Record<string, boolean> =>
  Object.fromEntries(
    Object.entries(
      parseJson(raw, z.record(z.string(), z.boolean()), {})
    ).filter(
      ([name, folded]) =>
        !BY_ITS_DAY.test(name) && folded !== foldedAtFirst(name)
    )
  );

const state = $state({
  recent: recentOf(stored("local", RECENT_KEY)),
  older: olderOf(stored("local", OLDER_KEY)),
  projects: projectsOf(stored("local", PROJECTS_KEY)),
  /** Each group parent's fold, by its name, where it differs from its default (`foldedAtFirst`). */
  folds: foldsOf(stored("local", FOLDS_KEY)),
});

/** Whether a list may group by `by` now: always, but by area only once a project has one. */
const offered = (by: string): boolean => by !== "area" || areas.used;

/**
 * The levels in force, in order: a cleared level skipped, one that repeats
 * a level above it too (a stored pair from before a pick freed it), and
 * Area while no project has one.
 */
export function inForce<T extends string>(levels: Levels<T>): T[] {
  return levels.filter(
    (by, at): by is T => by !== null && levels.indexOf(by) === at && offered(by)
  );
}

/**
 * A menu's columns: what each may group by, and the levels it shows, by
 * their place. A level holding Area while no project has one is left out,
 * so its pick stays as it was; past a column an option, the last cleared
 * ones are left out too.
 */
export function menuOf<T extends string>(
  levels: Levels<T>,
  options: readonly T[]
): { columns: number[]; options: T[] } {
  const shown = options.filter(offered);
  const columns = levels.flatMap((by, at) =>
    by === null || offered(by) ? [at] : []
  );
  while (columns.length > shown.length) {
    const cleared = columns.findLastIndex((at) => levels[at] === null);
    if (cleared === -1) {
      break;
    }
    columns.splice(cleared, 1);
  }
  return { columns, options: shown };
}

/**
 * A press on a column's item: on the ticked one, the level clears; on
 * another, the level takes it. A grouping another level holds is not
 * offered there (the menu greys it), so a level never repeats one.
 */
function picked<T extends string>(levels: Levels<T>, at: number, by: T) {
  const next = [...levels];
  next[at] = next[at] === by ? null : by;
  return next;
}

/** The fold of a project's running sessions under its row in Projects, by its name among the folds. */
export const runningPath = (projectId: string): string =>
  `running:${projectId}`;

export const grouping = {
  get recent(): Levels<GroupBy> {
    return drawnFrom(RECENT_KEY, state.recent, recentOf);
  },
  get older(): Levels<OlderGroupBy> {
    return drawnFrom(OLDER_KEY, state.older, olderOf);
  },
  get projects(): Levels<ProjectGroupBy> {
    return drawnFrom(PROJECTS_KEY, state.projects, projectsOf);
  },
  pickRecent(at: number, by: GroupBy): void {
    state.recent = picked(state.recent, at, by);
    writeJson(RECENT_KEY, state.recent);
  },
  pickOlder(at: number, by: OlderGroupBy): void {
    state.older = picked(state.older, at, by);
    writeJson(OLDER_KEY, state.older);
  },
  pickProjects(at: number, by: ProjectGroupBy): void {
    state.projects = picked(state.projects, at, by);
    writeJson(PROJECTS_KEY, state.projects);
  },
  /** Whether the parent whose fold is `name` is folded. */
  folded(name: string): boolean {
    return (
      drawnFrom(FOLDS_KEY, state.folds, foldsOf)[name] ?? foldedAtFirst(name)
    );
  },
  toggle(name: string): void {
    const folded = !grouping.folded(name);
    if (folded === foldedAtFirst(name)) {
      delete state.folds[name];
    } else {
      state.folds[name] = folded;
    }
    writeJson(FOLDS_KEY, state.folds);
  },
};

/** A rail section's fold, by its path among the folds (SectionHead). */
export const sectionPath = (section: RailSection): string =>
  `section:${section}`;

/** The rail's sections, each folded on its head. */
type RailSection = "recent" | "projects" | "machines";
