/**
 * Resolving a plain skill to its files (NEW.md §11). An installer CLI is a
 * wrapper around copying a directory into `~/.claude/skills/`, so cawco runs
 * none of them: the hub downloads the source once, reads the skill out of it,
 * and sync carries the files to every machine.
 */

import { lstat, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { fetchLive, QUIET_MS } from "@cawco/core/bounded";
import { projectClaudeRelative } from "@cawco/core/claude-dirs";
import { hashFiles } from "@cawco/core/file-hash";
import {
  frontMatterBlock,
  SKILL_SKIPPED_DIRS,
  type SkillFile,
  skillDescription,
} from "@cawco/core/fleet";
import { makeFolder } from "@cawco/core/folders";
import { runLive } from "@cawco/core/run-captured";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { writeStateFile } from "@cawco/core/state-file";
import { secondsOf } from "@cawco/core/time";
import { $ } from "bun";
import { Effect, Schema } from "effect";
import { looseObject, optional, record, safeParse, string } from "valibot";
import { skillMdName } from "./fleet-versions";
import { skillTextProblems } from "./skill-text-rules";

/** What a `source` string names, once its scheme has been read off it. */
export type SkillSource =
  | {
      kind: "repo";
      owner: string;
      repo: string;
      /** A `github:` source's directory inside the repo, which selects outright. */
      path?: string;
      ref?: string;
      /** A `skills:` slug's `@name`, which picks one of the skills discovery found. */
      skill?: string;
    }
  | { kind: "npm"; pkg: string; version?: string }
  | { kind: "url"; url: string }
  | {
      kind: "file";
      /**
       * The machine the folder is on, by its hostname: `file://<machine>/<path>`.
       * Absent until the calling session's machine is bound to it
       * ({@link bindSkillSource}).
       */
      machine?: string;
      /** The skill folder, absolute (or `~/`, before it is bound). */
      path: string;
    };

/**
 * Reads a skill folder off a machine through its agent (agent fleet.ts
 * `readSkillFolder`): its files, or a throw in a sentence.
 */
export type SkillFolderReader = (
  machine: string,
  path: string
) => Promise<SkillFile[]>;

/** A resolved skill: the files, and what they came to. */
export interface ResolvedSkill {
  bytes: number;
  files: SkillFile[];
  hash: string;
  /** The skill directory's own name, which is what the source called it. */
  name: string;
}

/**
 * Why it could not be resolved — and, when the answer is that the source did
 * not say which skill it meant, the ones it could have meant.
 */
export interface UnresolvedSkill {
  choices?: string[];
  error: string;
}

/*
 * A skill carries no media its instructions never name: an image or video
 * (gif, jpg, jpeg, png, webp, svg, mp4, mov, webm, avif) rides along only when
 * a markdown file in the skill other than README.md names its path, its
 * basename or a folder it is under ("study every image in `avoid/`").
 * README demo renders are for people browsing the repo, not for the agent.
 * There is no size or file-count cap: a machine already holding a skill's hash
 * is sent the skill without its files, so the bytes cross once per machine per
 * version.
 */

/**
 * Where a repo keeps its skills, in the order the skills CLI looks — except
 * that `.claude/skills` comes before `.agents/skills`: a repo that ships one
 * variant per agent has tuned the Claude one for Claude Code, and that is the
 * one a cawco fleet wants.
 */
const CONTAINERS = [
  "skills",
  "skills/.curated",
  "skills/.experimental",
  "skills/.system",
  projectClaudeRelative("skills"),
  ".agents/skills",
  ".cursor/skills",
];

/** Directories no skill lives in, and every one of them is a big download. */
const SKIP = SKILL_SKIPPED_DIRS;

const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A step of a fetch at the hub failed: its sentence, as every failure here is one. */
export class FetchFailed extends Schema.TaggedError<FetchFailed>()(
  "FetchFailed",
  { message: Schema.String }
) {}

/**
 * An async step of a fetch, its failure as its sentence ({@link
 * FetchFailed}); `signal` aborts as the fetch is interrupted.
 */
export const fetchStep = <A>(
  run: (signal: AbortSignal) => Promise<A>
): Effect.Effect<A, FetchFailed> =>
  Effect.tryPromise({
    try: run,
    catch: (error) => new FetchFailed({ message: said(error) }),
  });

const URL_SOURCE_RE = /^https?:\/\//iu;
const ZIP_NAME_RE = /\.zip$/iu;
const MD_PATH_RE = /\.md$/iu;
const ARCHIVE_PATH_RE = /\.(zip|tgz|tar\.gz)$/iu;
const MEDIA_PATH_RE = /\.(gif|jpe?g|png|webp|svg|mp4|mov|webm|avif)$/iu;
const README_NAME_RE = /^readme\.md$/iu;
/**
 * A folder named as one: a path ending in its slash, with no file name after
 * it (`avoid/`, `shots/*.png`). `avoid/one.png` names the file alone.
 */
const FOLDER_NAMED_RE = /(?:[\w.@-]+\/)+(?![\w.@-])/gu;
/** What an installed skill's own path puts before a folder of it: `.claude/skills/<name>/`. */
const SKILL_HOME_RE = /^.*?\bskills\/[^/]+\/(?=.)/u;
const FILE_URL_RE = /^file:\/\//iu;
const FILE_SCHEME_RE = /^file:/iu;

/**
 * A local source: `file://<machine>/<path>` (RFC 8089's file URI, its host the
 * machine), `file:<path>`, or a bare absolute or `~/` path. Undefined for
 * every other source.
 */
const parseFileSource = (
  trimmed: string
): (SkillSource & { kind: "file" }) | undefined => {
  if (FILE_URL_RE.test(trimmed)) {
    const url = URL.parse(trimmed);
    if (!url) {
      return;
    }
    const path = decodeURIComponent(url.pathname);
    return url.hostname
      ? { kind: "file", machine: url.hostname, path }
      : { kind: "file", path };
  }
  const path = FILE_SCHEME_RE.test(trimmed)
    ? trimmed.slice("file:".length)
    : trimmed;
  return path.startsWith("/") || path.startsWith("~/")
    ? { kind: "file", path }
    : undefined;
};

/** A local source as it is stored: the folder `path` on `machine`. */
const fileSource = (machine: string, path: string): string => {
  const url = pathToFileURL(path);
  url.hostname = machine;
  return url.href;
};

/**
 * `source` with the calling session's machine bound to it, when it is a local
 * source that names none (`file:/path`, `/path`, `~/path`): stored as
 * `file://<machine>/<path>`, so the hub reads the folder off that machine and
 * a reinstall from the same folder updates the same row. Every other source
 * comes back as given. Throws, in a sentence, for a path that is not absolute
 * once `~/` is the machine's `home`.
 */
export const bindSkillSource = (
  source: string,
  machine: { home?: string; hostname: string }
): string => {
  const parsed = parseFileSource(source.trim());
  if (!parsed || parsed.machine) {
    return source;
  }
  const path = parsed.path.startsWith("~/")
    ? machine.home && join(machine.home, parsed.path.slice(2))
    : parsed.path;
  if (!(path && isAbsolute(path))) {
    throw new Error(
      `${source} is not a folder ${machine.hostname} can name: give the skill folder's absolute path`
    );
  }
  return fileSource(machine.hostname, path);
};

/** What a skill folder's SKILL.md declares. */
export interface DeclaredSkill {
  description: string;
  name: string;
}

/**
 * The name and description a skill folder's SKILL.md front matter declares,
 * which is what Claude Code lists the skill by. Throws, in a sentence naming
 * `where`, when the folder has no SKILL.md or its front matter leaves either
 * out.
 */
const declaredSkill = (
  files: readonly SkillFile[],
  where: string
): DeclaredSkill => {
  const file = files.find((one) => one.path === "SKILL.md");
  if (!file) {
    throw new Error(`${where} holds no SKILL.md`);
  }
  const text = Buffer.from(file.contentBase64, "base64").toString("utf8");
  if (!frontMatterBlock(text)) {
    throw new Error(
      `${where}/SKILL.md opens with no front matter: it needs a --- block with name and description`
    );
  }
  const name = skillMdName(text);
  const description = skillDescription(text);
  if (!(name && description)) {
    throw new Error(
      `${where}/SKILL.md's front matter has no ${name ? "description" : "name"}: Claude Code lists a skill by both`
    );
  }
  return { name, description };
};

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: parses the five source shapes (url, file:, npm:, github:, bare owner/repo) cawco accepts; each branch is a distinct grammar, not incidental complexity.
export const parseSkillSource = (source: string): SkillSource | undefined => {
  const trimmed = source.trim();
  if (URL_SOURCE_RE.test(trimmed)) {
    return { kind: "url", url: trimmed };
  }

  const local = parseFileSource(trimmed);
  if (local) {
    return local;
  }

  if (trimmed.startsWith("npm:")) {
    const rest = trimmed.slice("npm:".length);
    // A scoped package wears its own `@` at the front; only a later one is a version.
    const at = rest.lastIndexOf("@");
    if (!rest) {
      return undefined;
    }
    return at > 0
      ? { kind: "npm", pkg: rest.slice(0, at), version: rest.slice(at + 1) }
      : { kind: "npm", pkg: rest };
  }

  if (trimmed.startsWith("github:")) {
    const rest = trimmed.slice("github:".length);
    const at = rest.lastIndexOf("@");
    const [owner, repo, ...segments] = (
      at > 0 ? rest.slice(0, at) : rest
    ).split("/");
    if (!(owner && repo)) {
      return undefined;
    }
    return {
      kind: "repo",
      owner,
      repo,
      ref: at > 0 ? rest.slice(at + 1) : undefined,
      path: segments.join("/") || undefined,
    };
  }

  // A bare `owner/repo` is what the user would have typed after `bunx skills add`.
  const slug = trimmed.startsWith("skills:")
    ? trimmed.slice("skills:".length)
    : trimmed;
  const hash = slug.indexOf("#");
  const body = hash === -1 ? slug : slug.slice(0, hash);
  const at = body.lastIndexOf("@");
  const [owner, repo, ...segments] = (at > 0 ? body.slice(0, at) : body).split(
    "/"
  );
  if (!(owner && repo)) {
    return undefined;
  }
  return {
    kind: "repo",
    owner,
    repo,
    ref: hash === -1 ? undefined : slug.slice(hash + 1),
    // The registry's own ids are `owner/repo/<skill>`, so a third segment names one too.
    skill: at > 0 ? body.slice(at + 1) : segments[0],
  };
};

/** What the source is called in the sentence a failure comes back as. */
const describe = (source: SkillSource): string => {
  if (source.kind === "npm") {
    return source.pkg;
  }
  if (source.kind === "url") {
    return source.url;
  }
  if (source.kind === "file") {
    return source.path;
  }
  return `${source.owner}/${source.repo}`;
};

/**
 * One GET waited on while its bytes arrive (core bounded.ts `fetchLive`):
 * its head, then each chunk of its body. One that goes a quiet spell with
 * none throws so, as every failure here is a sentence.
 */
export const get = (url: string): Effect.Effect<Response, FetchFailed> =>
  fetchStep((signal) => fetchLive(url, { signal })).pipe(
    Effect.flatMap((read) =>
      read.kind === "answered"
        ? Effect.succeed(read.value)
        : Effect.fail(
            new FetchFailed({
              message: `${url} sent nothing for ${secondsOf(QUIET_MS)} s`,
            })
          )
    )
  );

/**
 * The downloaded archive, extracted, with the one directory both tarball kinds
 * wrap everything in stripped — GitHub's is named for the ref, npm's `package`.
 */
export const unpack = (
  response: Response,
  work: string,
  name: string
): Effect.Effect<string, FetchFailed> =>
  fetchStep(async () => {
    const archive = join(work, "archive");
    await writeStateFile(archive, new Uint8Array(await response.arrayBuffer()));
    return await extract(archive, work, name);
  });

/** An archive already on disk, extracted, with its one wrapping directory stripped. */
const extract = async (
  archive: string,
  work: string,
  name: string
): Promise<string> => {
  const into = join(work, "src");
  await makeFolder(into);
  if (ZIP_NAME_RE.test(name)) {
    await $`unzip -q ${archive} -d ${into}`.env(hostEnvironment()).quiet();
  } else {
    await $`tar -xzf ${archive} -C ${into}`.env(hostEnvironment()).quiet();
  }

  const entries = await readdir(into, { withFileTypes: true });
  const [only] = entries;
  return entries.length === 1 && only.isDirectory()
    ? join(into, only.name)
    : into;
};

/**
 * A GitHub repo at one ref, extracted, fetched through the system `git`.
 *
 * `git` because it needs nothing of cawco's: a public repository is read with
 * no account at all, and a private one with whatever credential helper the
 * hub machine's own git already has. Cawco never reads, stores or passes a
 * token. It is still fetched HERE, once: a machine never needs reachability
 * to github or an account of its own, which is what resolving at the hub is
 * for. A source that pinned no ref fetches `HEAD`, which is the repository's
 * real default branch, never a guess at its name; a pinned ref may be a
 * branch, a tag or a full commit sha.
 *
 * Only the one commit is fetched, and `git archive` writes it out, so the
 * files are what a release tarball of that commit holds (`export-ignore`
 * honoured) and no `.git` comes with them. A credential the helper does not
 * have is a failure that says so: prompts are off, so it never waits on a
 * terminal nobody is at.
 */
export const downloadRepo = (
  owner: string,
  repo: string,
  ref: string | undefined,
  work: string
): Effect.Effect<string, FetchFailed> => {
  const slug = `${owner}/${repo}`;
  const store = join(work, "repo.git");
  // One `git` child per step, run while it lives (core run-captured.ts
  // `runLive`), and ended with its group when it goes quiet or whatever
  // interrupts the fetch lets it go. A stalled transfer ends itself by
  // git's own rule over the same quiet spell (`http.lowSpeedTime`).
  const git = (step: string, args: string[]) =>
    fetchStep((signal) =>
      runLive(
        safeGitArgv([
          `--git-dir=${store}`,
          "-c",
          "http.lowSpeedLimit=1",
          "-c",
          `http.lowSpeedTime=${secondsOf(QUIET_MS)}`,
          step,
          ...args,
        ]),
        { env: { ...process.env, ...SAFE_GIT_ENV }, signal }
      )
    ).pipe(
      Effect.flatMap((ran) => {
        if (ran.kind === "unanswered") {
          return Effect.fail(
            new FetchFailed({
              message: `git ${step} for ${slug} said nothing and did no work for ${secondsOf(QUIET_MS)} s, so it was stopped`,
            })
          );
        }
        const { code, stderr } = ran.value;
        return code === 0
          ? Effect.void
          : Effect.fail(
              new FetchFailed({
                message: `git ${step} failed for ${slug}: ${stderr.trim() || `exit ${code}`}`,
              })
            );
      })
    );

  // One wrapping directory, so `extract` strips exactly it whatever the root holds.
  const archive = join(work, "archive.tar.gz");
  return Effect.gen(function* () {
    yield* git("init", ["--quiet", "--bare"]);
    yield* git("fetch", [
      "--progress",
      "--depth",
      "1",
      `https://github.com/${slug}.git`,
      ref ?? "HEAD",
    ]);
    yield* git("archive", [
      "--format=tar.gz",
      `--prefix=${repo}/`,
      `--output=${archive}`,
      "FETCH_HEAD",
    ]);
    return yield* fetchStep(() => extract(archive, work, "archive.tar.gz"));
  });
};

/**
 * A directory read as files, hashed. The identity of a tree is its contents, so
 * two machines given the same hash hold the same bytes — which is the property
 * that makes a fleet converge rather than merely all-succeed.
 */
export const readTree = async (
  dir: string,
  keep: (found: Found[]) => Promise<Found[]> = async (found) => found
): Promise<{ files: SkillFile[]; hash: string; bytes: number }> => {
  const found = await keep(await walk(dir));
  const bytes = found.reduce((total, file) => total + file.size, 0);
  const files: SkillFile[] = await Promise.all(
    found.map(async (file) => ({
      path: file.rel,
      contentBase64: Buffer.from(await Bun.file(file.path).bytes()).toString(
        "base64"
      ),
      executable: file.executable,
    }))
  );
  return { files, hash: hashFiles(files), bytes };
};

/** What the registry says about a package: enough of it to find one tarball. */
/** An npm packument, of the parts a skill's install reads: its tags and each version's tarball. */
const Packument = looseObject({
  "dist-tags": optional(record(string(), string())),
  versions: optional(
    record(
      string(),
      looseObject({
        dist: optional(looseObject({ tarball: optional(string()) })),
      })
    )
  ),
});

const npmRoot = Effect.fnUntraced(function* (
  source: SkillSource & { kind: "npm" },
  work: string
): Effect.fn.Return<string, FetchFailed> {
  const metadata = yield* get(`https://registry.npmjs.org/${source.pkg}`);
  if (!metadata.ok) {
    return yield* new FetchFailed({
      message: `the npm registry answered ${metadata.status} for ${source.pkg}`,
    });
  }

  const read = safeParse(Packument, yield* fetchStep(() => metadata.json()));
  if (!read.success) {
    return yield* new FetchFailed({
      message: `the npm registry's answer for ${source.pkg} is no packument`,
    });
  }
  const packument = read.output;
  const version = source.version ?? packument["dist-tags"]?.latest;
  const tarball = version
    ? packument.versions?.[version]?.dist?.tarball
    : undefined;
  if (!tarball) {
    return yield* new FetchFailed({
      message: `the npm registry has no ${source.pkg}@${version ?? "latest"}`,
    });
  }

  const response = yield* get(tarball);
  if (!response.ok) {
    return yield* new FetchFailed({
      message: `${tarball} answered ${response.status}`,
    });
  }
  return yield* unpack(response, work, tarball);
});

/** Every directory under `container` that holds a `SKILL.md`, which is what a skill is. */
const discover = async (container: string): Promise<string[]> => {
  const entries = await readdir(container, { withFileTypes: true }).catch(
    () => []
  );
  const found: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || SKIP.includes(entry.name)) {
      continue;
    }
    const dir = join(container, entry.name);
    if (await Bun.file(join(dir, "SKILL.md")).exists()) {
      found.push(dir);
    } else {
      found.push(...(await discover(dir)));
    }
  }
  return found;
};

/**
 * The skills an archive turned out to hold. The first container that holds any
 * is the answer: the order is what decides between a repo's Claude variant and
 * its variants for other agents.
 */
const skillDirs = async (root: string): Promise<string[]> => {
  if (await Bun.file(join(root, "SKILL.md")).exists()) {
    return [root];
  }
  for (const container of CONTAINERS) {
    const found = await discover(join(root, container));
    if (found.length > 0) {
      return found.sort();
    }
  }
  return [];
};

/** The `name` a skill directory's SKILL.md front matter declares. */
const declaredName = async (dir: string): Promise<string | undefined> =>
  skillMdName(await Bun.file(join(dir, "SKILL.md")).text());

/**
 * Of several skills, the one a row already holds: the one whose directory or
 * declared name is among `held` (the row's own name, and the name its stored
 * SKILL.md declares). Undefined unless exactly one is.
 */
const heldDir = async (
  found: string[],
  held: readonly string[]
): Promise<string | undefined> => {
  if (held.length === 0) {
    return;
  }
  const names = await Promise.all(found.map(declaredName));
  const matches = found.filter(
    (dir, at) =>
      held.includes(basename(dir)) ||
      (names[at] !== undefined && held.includes(names[at]))
  );
  return matches.length === 1 ? matches[0] : undefined;
};

/** The one directory the source meant, or why the archive could not answer that. */
const pickSkillDir = async (
  root: string,
  source: SkillSource,
  held: readonly string[] = []
): Promise<{ dir: string } | UnresolvedSkill> => {
  if (source.kind === "repo" && source.path) {
    const dir = join(root, source.path);
    if (!(await Bun.file(join(dir, "SKILL.md")).exists())) {
      throw new Error(`${source.path} holds no SKILL.md`);
    }
    return { dir };
  }

  const found = await skillDirs(root);
  const names = found.map((dir) => basename(dir));
  if (found.length === 0) {
    // An installer package is the normal way to have none: its CLI fetches the
    // files from somewhere else at run time, and there is nothing here to copy.
    throw new Error(
      source.kind === "npm"
        ? `${source.pkg} carries no SKILL.md — its installer fetches the files at run time`
        : `${describe(source)} holds no SKILL.md`
    );
  }

  const wanted = source.kind === "repo" ? source.skill : undefined;
  if (wanted) {
    const dir = found.find((candidate) => basename(candidate) === wanted);
    return dir
      ? { dir }
      : {
          error: `${describe(source)} has no skill called ${wanted}`,
          choices: names,
        };
  }
  if (found.length > 1) {
    const kept = await heldDir(found, held);
    return kept
      ? { dir: kept }
      : {
          error: "repo has several skills — pick one with @<name>",
          choices: names,
        };
  }
  return { dir: found[0] };
};

/** One file of the skill, as the walk found it on disk. */
interface Found {
  /** Any execute bit as extracted; a zip without Unix modes extracts with none. */
  executable: boolean;
  path: string;
  rel: string;
  size: number;
}

/**
 * Every file under the skill's directory. Symlinks are left where they are: a
 * link out of the skill is a file that is not the skill's, and one into it is
 * already being read on its own account.
 */
const walk = async (dir: string, prefix = ""): Promise<Found[]> => {
  const entries = await readdir(dir, { withFileTypes: true });
  const found: Found[] = [];
  for (const entry of entries) {
    if (SKIP.includes(entry.name)) {
      continue;
    }
    const path = join(dir, entry.name);
    // Forward slashes whatever the hub runs on: the daemon joins them onto its own.
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (rel.startsWith("/") || rel.split("/").includes("..")) {
      continue;
    }

    const stats = await lstat(path);
    if (stats.isSymbolicLink()) {
      continue;
    }
    if (stats.isDirectory()) {
      found.push(...(await walk(path, rel)));
    } else if (stats.isFile()) {
      found.push({
        path,
        rel,
        size: stats.size,
        // biome-ignore lint/suspicious/noBitwiseOperators: the execute bits of a stat mode are a mask, and the mask is the question
        executable: (stats.mode & 0o111) !== 0,
      });
    }
  }
  return found;
};

/**
 * The folders a markdown file at `rel` names, as paths from the skill's root:
 * each as written, and as read from the folder the file itself is in.
 */
const foldersNamed = (rel: string, text: string): string[] =>
  [...text.matchAll(FOLDER_NAMED_RE)].flatMap(([named]) => [
    posix.join(named),
    posix.join(named.replace(SKILL_HOME_RE, "")),
    posix.join(dirname(rel), named),
  ]);

/** Every folder a file is under, as paths ending in a slash: `a/b/c.png` is under `a/` and `a/b/`. */
const foldersOver = (rel: string): string[] => {
  const parts = rel.split("/").slice(0, -1);
  return parts.map((_, at) => `${parts.slice(0, at + 1).join("/")}/`);
};

/**
 * The walk's files less the media the skill's own instructions never name: a
 * gif or jpg is kept only when a markdown file other than README.md mentions
 * its relative path, its basename or a folder it is under.
 */
const namedMedia = async (found: Found[]): Promise<Found[]> => {
  const instructions = await Promise.all(
    found
      .filter(
        (file) =>
          MD_PATH_RE.test(file.rel) && !README_NAME_RE.test(basename(file.rel))
      )
      .map(async (file) => ({
        rel: file.rel,
        text: await Bun.file(file.path).text(),
      }))
  );
  const text = instructions.map((one) => one.text).join("\n");
  const folders = new Set(
    instructions.flatMap((one) => foldersNamed(one.rel, one.text))
  );
  return found.filter(
    (file) =>
      !MEDIA_PATH_RE.test(file.rel) ||
      text.includes(file.rel) ||
      text.includes(basename(file.rel)) ||
      foldersOver(file.rel).some((folder) => folders.has(folder))
  );
};

const readSkill = async (dir: string): Promise<ResolvedSkill> => {
  const { files, hash, bytes } = await readTree(dir, namedMedia);
  return { name: basename(dir), hash, bytes, files };
};

/** A URL is either the skill's own file or an archive holding it. */
const fetchUrl = Effect.fnUntraced(function* (
  url: string,
  work: string,
  held: readonly string[]
): Effect.fn.Return<ResolvedSkill | UnresolvedSkill, FetchFailed> {
  const response = yield* get(url);
  if (!response.ok) {
    return yield* new FetchFailed({
      message: `${url} answered ${response.status}`,
    });
  }

  const path = new URL(url).pathname;
  if (MD_PATH_RE.test(path)) {
    const content = Buffer.from(yield* fetchStep(() => response.arrayBuffer()));
    const files: SkillFile[] = [
      {
        path: "SKILL.md",
        contentBase64: content.toString("base64"),
        executable: false,
      },
    ];
    // A lone file has no directory of its own; the one it was served from names it.
    return {
      name: basename(dirname(path)),
      hash: hashFiles(files),
      bytes: content.byteLength,
      files,
    };
  }
  if (!ARCHIVE_PATH_RE.test(path)) {
    yield* fetchStep(async () => {
      await response.body?.cancel();
    });
    return yield* new FetchFailed({
      message: `${url} is neither a SKILL.md nor an archive`,
    });
  }

  const root = yield* unpack(response, work, path);
  return yield* fetchStep(() => pickAndRead(root, { kind: "url", url }, held));
});

/** The skill out of a fetched `root`, or why none. */
const pickAndRead = async (
  root: string,
  source: SkillSource,
  held: readonly string[]
): Promise<ResolvedSkill | UnresolvedSkill> => {
  const picked = await pickSkillDir(root, source, held);
  return "error" in picked ? picked : await readSkill(picked.dir);
};

const fetchSkill = (
  source: Exclude<SkillSource, { kind: "file" }>,
  work: string,
  held: readonly string[]
): Effect.Effect<ResolvedSkill | UnresolvedSkill, FetchFailed> => {
  if (source.kind === "url") {
    return fetchUrl(source.url, work, held);
  }
  return (
    source.kind === "npm"
      ? npmRoot(source, work)
      : downloadRepo(source.owner, source.repo, source.ref, work)
  ).pipe(
    Effect.flatMap((root) => fetchStep(() => pickAndRead(root, source, held)))
  );
};

/** The folder and machine a bound local source names; undefined for any other source. */
export const folderOf = (
  source: string
): { machine: string; path: string } | undefined => {
  const parsed = parseSkillSource(source);
  return parsed?.kind === "file" && parsed.machine
    ? { machine: parsed.machine, path: parsed.path }
    : undefined;
};

/**
 * Why an approved install from a folder is not run: what the folder holds is
 * not what the person was shown.
 */
export const FOLDER_CHANGED =
  "the folder changed after you were asked; ask again";

/** A skill folder read off its machine and checked: its files, what it declares, and their hash. */
export interface CheckedFolder {
  declared: DeclaredSkill;
  files: SkillFile[];
  /** {@link hashFiles} of every file: what an approval pins. */
  hash: string;
}

/**
 * The skill folder `path` on `machine`, read through its agent and checked
 * as {@link declaredSkill} checks it, and each markdown file of it against
 * the phrases skill-text-rules.ts bans. Throws its sentence when it can't
 * be.
 */
export const readCheckedFolder = async (
  machine: string,
  path: string,
  readFolder: SkillFolderReader
): Promise<CheckedFolder> => {
  const files = await readFolder(machine, path);
  const banned = files
    .filter((file) => file.path.endsWith(".md"))
    .flatMap((file) =>
      skillTextProblems(
        Buffer.from(file.contentBase64, "base64").toString("utf8")
      ).map((broken) => `${file.path} ${broken}`)
    );
  if (banned.length > 0) {
    throw new Error(`${path} can't be installed: ${banned.join("; ")}`);
  }
  return {
    declared: declaredSkill(files, path),
    files,
    hash: hashFiles(files),
  };
};

/**
 * A local source's skill, read off its machine through its agent and checked
 * as {@link declaredSkill} checks it. Never throws: a failure is its sentence.
 */
const readLocalSkill = async (
  source: SkillSource & { kind: "file" },
  readFolder: SkillFolderReader | undefined
): Promise<ResolvedSkill | UnresolvedSkill> => {
  if (!source.machine) {
    return {
      error: `${source.path} names no machine: write it as file://<machine>${source.path}`,
    };
  }
  if (!readFolder) {
    return { error: "this hub reads no folders off its machines" };
  }
  try {
    const { files, hash } = await readCheckedFolder(
      source.machine,
      source.path,
      readFolder
    );
    return {
      name: basename(source.path),
      hash,
      bytes: files.reduce(
        (total, file) =>
          total + Buffer.byteLength(file.contentBase64, "base64"),
        0
      ),
      files,
    };
  } catch (error) {
    return { error: said(error) };
  }
};

/**
 * The skill a source names, fetched and read once for the whole fleet. Every
 * failure comes back as a sentence rather than thrown: a source that cannot be
 * resolved is a row the dashboard shows, not a request that fell over.
 *
 * `held` names the skill the row is (its own name, and the name its stored
 * SKILL.md declares): a source that names none and holds several resolves to
 * the one of them those name, so a row installed from a bare multi-skill
 * source is fetched again, and checked, as the skill it holds.
 */
export const resolveSkill = (
  source: string,
  held: readonly string[] = [],
  readFolder?: SkillFolderReader
): Effect.Effect<ResolvedSkill | UnresolvedSkill> =>
  Effect.suspend(() => {
    const parsed = parseSkillSource(source);
    if (!parsed) {
      return Effect.succeed({
        error: `${source} is not a source cawco knows how to fetch`,
      });
    }
    if (parsed.kind === "file") {
      return Effect.promise(() => readLocalSkill(parsed, readFolder));
    }
    // The work directory goes however the fetch ends, interrupted too.
    return Effect.acquireUseRelease(
      fetchStep(() => mkdtemp(join(tmpdir(), "cawco-skill-"))),
      (work) => fetchSkill(parsed, work, held),
      (work) => Effect.promise(() => rm(work, { recursive: true, force: true }))
    ).pipe(
      Effect.catchTag("FetchFailed", ({ message }) =>
        Effect.succeed({ error: message })
      )
    );
  });
