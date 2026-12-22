/**
 * CawCo's skills and plugins by the name a message gives them (`/name`,
 * `/plugin:skill`), each with its file here, for every harness: one that
 * doesn't load a plugin, or was started without a skill, still loads what
 * the person names, by reading its file (core skill-words.ts
 * `withSkillMarkers`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PROJECT_SKILLS } from "@cawco/core/claude-dirs";
import { claudeSkillsDir } from "@cawco/core/paths/claude";
import {
  type ListedSkill,
  listedSkill,
  pluginListing,
} from "@cawco/core/skill-listing";
import type { KnownSkills } from "@cawco/core/skill-words";
import { pluginDirsAt } from "./fleet";

const SKILL_FILE = "SKILL.md";

/** Each skill in `dir`, one folder each, its file's whole path. */
const skillsIn = (dir: string): ListedSkill[] =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((name) => {
        const file = join(dir, name, SKILL_FILE);
        return existsSync(file)
          ? (listedSkill(name, file, readFileSync(file, "utf8")) ?? [])
          : [];
      })
    : [];

/** The skills and commands of the plugins at `dirs`, each file's whole path. */
export const pluginSkills = (dirs: readonly string[]): ListedSkill[] =>
  dirs.flatMap((dir) => {
    if (!existsSync(dir)) {
      return [];
    }
    const paths = readdirSync(dir, { recursive: true, encoding: "utf8" }).map(
      (path) => path.replaceAll("\\", "/")
    );
    return pluginListing(basename(dir), paths, (path) =>
      readFileSync(join(dir, path), "utf8")
    ).map((one) => ({ ...one, path: join(dir, one.path) }));
  });

/** A `/name` that may be one of CawCo's: a path's further `/` rules it out. */
const NAMES = /(?<![\w/])\/([\w][\w.:-]*)(?![\w.:/-])/gu;

/**
 * `known`, a session's skills as its harness has them, and each of CawCo's
 * that `text` names and the harness has not: its project's in `cwd`, the
 * fleet's, a plugin's. Those are read from their files, no harness's skill
 * tool holding them.
 */
export const withFleetNamed = async (
  text: string,
  known: KnownSkills,
  cwd: string
): Promise<KnownSkills> => {
  const has = new Set(known.keys());
  if ([...text.matchAll(NAMES)].every(([, name = ""]) => has.has(name))) {
    return known;
  }
  const files = new Map<string, string>();
  for (const { name, path } of [
    ...skillsIn(join(cwd, PROJECT_SKILLS)),
    ...skillsIn(claudeSkillsDir()),
    ...pluginSkills(await pluginDirsAt(cwd)),
  ]) {
    if (!(has.has(name) || files.has(name))) {
      files.set(name, path);
    }
  }
  return {
    keys: () => [...has, ...files.keys()],
    get: (name) => {
      const path = files.get(name);
      return path ? { path, hidden: true } : known.get(name);
    },
  };
};
