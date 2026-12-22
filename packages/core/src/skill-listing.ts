/**
 * What the `/` menu calls each of CawCo's skills and plugin parts, read off
 * their files: the hub lists them for every menu from the files it keeps
 * (hub routes/fleet.ts), and each machine finds the file behind a name a
 * message holds (agent fleet-named.ts). The names are Claude Code's own.
 */
import { frontMatterBlock, skillDescription } from "./fleet";

/** One name of the `/` menu, and the file that is it. */
export interface ListedSkill {
  description: string;
  /** Without the leading slash; a plugin's under its name (`plugin:skill`). */
  name: string;
  /** Under the skill's or plugin's folder. */
  path: string;
}

const SKILL_FILE = "SKILL.md";
const COMMANDS = "commands/";
const MARKDOWN = /\.md$/u;
const QUOTES = /^["']|["']$/gu;
/** `./skills/x/`, as a manifest writes a path. */
const DOT_SLASH = /^(?:\.\/)+|\/+$/gu;

/** A plugin's manifest, in its folder. */
const PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

/** What a file at `path`, called `fallback` where it names itself nothing, is in the menu; none when it says a person can't invoke it. */
export const listedSkill = (
  fallback: string,
  path: string,
  text: string
): ListedSkill | undefined => {
  const lines = frontMatterBlock(text)?.lines ?? [];
  const said = (key: string) =>
    lines.find((line) => line.key === key)?.value.replace(QUOTES, "");
  return said("user-invocable") === "false"
    ? undefined
    : {
        name: said("name") || fallback,
        description: skillDescription(text) ?? "",
        path,
      };
};

/** What a manifest says: the plugin's name, and folders of skills beside `skills/`. */
const manifestOf = (
  text: string | undefined
): { name?: string; skills: string[] } => {
  let read: { name?: unknown; skills?: unknown } | null = null;
  try {
    read = JSON.parse(text ?? "null");
  } catch {
    // A manifest that does not parse says nothing: the plugin goes by its folder.
  }
  return {
    ...(typeof read?.name === "string" ? { name: read.name } : {}),
    skills: [read?.skills]
      .flat()
      .filter((path): path is string => typeof path === "string")
      .map((path) => path.replace(DOT_SLASH, "")),
  };
};

/** The folder `path` is in, and that folder's own name. */
const folderOf = (path: string): { dir: string; name: string } => {
  const dir = path.slice(0, Math.max(0, path.lastIndexOf("/")));
  return { dir, name: dir.slice(dir.lastIndexOf("/") + 1) };
};

/**
 * A plugin's skills and commands: each `<name>/SKILL.md` in `skills/` or a
 * folder its manifest names, or that folder's own SKILL.md
 * (code.claude.com/docs/en/plugins/manifest-reference), and each
 * `commands/**.md`. `folder` is the plugin's, `paths` its files', `/`
 * between their parts; `read` gives one's text.
 */
export const pluginListing = (
  folder: string,
  paths: readonly string[],
  read: (path: string) => string
): ListedSkill[] => {
  const manifest = manifestOf(
    paths.includes(PLUGIN_MANIFEST) ? read(PLUGIN_MANIFEST) : undefined
  );
  const plugin = manifest.name ?? folder;
  const dirs = new Set(["skills", ...manifest.skills]);
  const isSkill = (path: string): boolean => {
    const { dir } = folderOf(path);
    return (
      path.endsWith(`/${SKILL_FILE}`) &&
      (dirs.has(dir) || dirs.has(folderOf(dir).dir))
    );
  };
  return paths
    .flatMap((path) => {
      if (isSkill(path)) {
        return listedSkill(folderOf(path).name, path, read(path)) ?? [];
      }
      if (path.startsWith(COMMANDS) && MARKDOWN.test(path)) {
        // A command goes by where it is, whatever it names itself.
        const name = path
          .slice(COMMANDS.length)
          .replace(MARKDOWN, "")
          .replaceAll("/", ":");
        const listed = listedSkill(name, path, read(path));
        return listed ? { ...listed, name } : [];
      }
      return [];
    })
    .map((one) => ({ ...one, name: `${plugin}:${one.name}` }));
};
