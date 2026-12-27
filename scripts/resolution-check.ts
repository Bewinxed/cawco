/**
 * Every module a TypeScript project in this repository resolves comes from
 * inside the checkout: its own files, or the packages its install linked. So
 * `bun run check` gives the same answer on any machine, whatever sits in
 * a `node_modules` above the checkout.
 *
 * TypeScript looks a bare import up in each ancestor folder's `node_modules`,
 * past the repository's root and on to `/`. An import nothing in the checkout
 * answers (a package the importing workspace never declared, or a store
 * package's own undeclared import) is answered by whatever an ancestor holds:
 * on the owner's Mac `~/node_modules`, where svelte 4's ambient
 * `declare module 'svelte/compiler'` once replaced svelte 5's types.
 *
 * The answer is tsconfig.paths.json, which every project extends: it maps
 * each such name to the copy the root package.json declares, from either
 * store layout.
 *
 * For each project (lib/projects.ts) this reads the build info `golar tsc -b`
 * left as it checked the project (`bun run check` runs this after it): the files of its
 * program, each one a name in it resolved to. A file outside the checkout
 * fails the check, and only then is the project's program built again
 * (`golar tsc --listFilesOnly --traceResolution`), to name the import and the
 * file that made it. Tracing every project on every run was 165 CPU-seconds
 * (2026-12-26) of work the type check had just done.
 * Inside means under the root, under the folder the checkout's
 * `node_modules` links to where it is a link, or under a store entry the checkout's
 * `node_modules/.bun` links to: with bun's global virtual store a package
 * realpaths into `<cache>/links/` (bun.com/docs/pm/global-store:
 * "project/node_modules/.bun/react@18.3.1 -> ~/.bun/install/cache/links/…").
 *
 * A project that maps names of its own (the Biome plugins' fixtures) sets
 * `paths`, which replaces the shared map rather than merging with it, so it
 * repeats the shared entries. Each one it drops or points elsewhere fails the
 * check, before any trace.
 *
 * The check proves itself first: a fixture made in the temp dir, a checkout
 * importing `leaky` that only a `node_modules` above it holds, must fail it
 * and name that path.
 *
 * `bun scripts/resolution-check.ts`, in `bun run check` after the
 * type check.
 */
import { realpathSync } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { configOf, projects } from "./lib/projects";

const ROOT = await realpath(join(import.meta.dir, ".."));
const GOLAR = join(ROOT, "node_modules/.bin/golar");
const HEADER =
  /^======== Resolving (?:module '(?<module>[^']+)' from|type reference directive '(?<type>[^']+)', containing file) '(?<from>[^']+)'/u;
const RESOLVED = /successfully resolved to '(?<path>[^']+)'/u;

interface Leak {
  from: string;
  path: string;
  project: string;
  specifier: string;
}

/**
 * The folders a resolved path may lie in: the root, the folder its
 * `node_modules` links to where it is a link, and each store entry it
 * links (Bun's global store: the host's, under a workspace's view).
 */
const insides = async (root: string): Promise<string[]> => {
  const modules = join(root, "node_modules");
  const linkedModules = (
    await lstat(modules).catch(() => undefined)
  )?.isSymbolicLink()
    ? [await realpath(modules)]
    : [];
  const store = join(modules, ".bun");
  const entries = await readdir(store).catch(() => []);
  const linked = await Promise.all(
    entries.map(async (name) => {
      const at = join(store, name);
      return (await lstat(at)).isSymbolicLink() ? realpath(at) : undefined;
    })
  );
  return [root, ...linkedModules, ...linked.filter((at) => at !== undefined)];
};

/**
 * Real folders, each looked up once. tsc names a project's own files by the
 * path it was started in, which may run through a symlink ($TMPDIR on macOS
 * is one), and a package's files by their real path.
 */
const realFolders = new Map<string, string>();
const real = (path: string): string => {
  const folder = dirname(path);
  let found = realFolders.get(folder);
  if (found === undefined) {
    found = realpathSync(folder);
    realFolders.set(folder, found);
  }
  return join(found, basename(path));
};

const within = (path: string, folders: string[]): boolean => {
  const at = real(path);
  return folders.some((folder) => at === folder || at.startsWith(folder + sep));
};

const JSON_FILE = /\.json$/u;
/** The build info `golar tsc` writes for `project`, as TypeScript names it: where the config says, else its own name under `outDir`. */
const buildInfoOf = (root: string, project: string): string => {
  const config = join(root, project);
  const { options } = configOf(project, root);
  return (
    options.tsBuildInfoFile ??
    join(
      options.outDir ?? dirname(config),
      basename(config).replace(JSON_FILE, ".tsbuildinfo")
    )
  );
};

/** TypeScript's own libraries, which build info names by their bare names. */
const LIBRARY = /^lib\.[\w.]*d\.ts$/u;

/** Whether the program `project`'s build info records holds a file outside `folders`. */
const reachesOut = async (
  root: string,
  project: string,
  folders: string[]
): Promise<boolean> => {
  const path = buildInfoOf(root, project);
  const info = Bun.file(path);
  if (!(await info.exists())) {
    throw new Error(
      `${project}: no build info at ${path}, which \`golar tsc -b\` writes as it checks the project`
    );
  }
  const { fileNames } = (await info.json()) as { fileNames: string[] };
  return fileNames.some(
    (name) =>
      !(LIBRARY.test(name) || within(resolve(dirname(path), name), folders))
  );
};

/** The imports `project` (a tsconfig under `root`) resolves outside `root`. */
const leaksOf = async (
  root: string,
  project: string,
  folders: string[]
): Promise<Leak[]> => {
  const child = Bun.spawn(
    [
      GOLAR,
      "tsc",
      "--project",
      join(root, project),
      "--listFilesOnly",
      "--traceResolution",
    ],
    { env: process.env, cwd: ROOT, stdout: "pipe", stderr: "pipe" }
  );
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) {
    throw new Error(
      `golar tsc --project ${project} --listFilesOnly exited ${code}\n${err}${out
        .split("\n")
        .filter((line) => line.includes("error TS"))
        .join("\n")}`
    );
  }
  // Golar reads a project's `.svelte` components through svelte2tsx, so
  // their imports are in the same trace.
  return leaksIn(out.split("\n"), project, folders);
};

/** The leaks a resolution trace's `lines` show, crossings first. */
const leaksIn = (
  lines: string[],
  project: string,
  folders: string[]
): Leak[] => {
  const leaks = new Map<string, Leak>();
  let specifier = "";
  let from = "";
  for (const line of lines) {
    const header = HEADER.exec(line);
    if (header?.groups) {
      const { module, type, from: containing } = header.groups;
      specifier = module ?? `types:${type}`;
      from = containing;
      continue;
    }
    const path = RESOLVED.exec(line)?.groups?.path;
    const key = `${from}\0${specifier}`;
    if (path && !within(path, folders) && !leaks.has(key)) {
      leaks.set(key, { project, specifier, from, path });
    }
  }
  // The crossings: an import made inside the checkout that resolved outside
  // it. What the files outside import in turn follows from those.
  const all = [...leaks.values()];
  const crossings = all.filter((leak) => within(leak.from, folders));
  return crossings.length > 0 ? crossings : all;
};

const leaksUnder = async (root: string, among: string[]): Promise<Leak[]> => {
  const folders = await insides(root);
  return (
    await Promise.all(
      among.map(async (project) => {
        if (!(await reachesOut(root, project, folders))) {
          return [];
        }
        const leaks = await leaksOf(root, project, folders);
        if (leaks.length === 0) {
          throw new Error(
            `${project}: its program holds a file outside the checkout, and its trace names no import that made it.
Its build info can be from before the packages moved: remove ${dirname(buildInfoOf(root, project))} and run the check again.`
          );
        }
        return leaks;
      })
    )
  ).flat();
};

const describe = (root: string, leak: Leak): string =>
  `${leak.project}: ${relative(root, leak.from)} imports '${leak.specifier}', resolved outside the checkout to ${leak.path}`;

/** The fixture: `<tmp>/node_modules/leaky` above `<tmp>/checkout`, which imports it undeclared. */
const selfTest = async (): Promise<void> => {
  const dir = await realpath(
    await mkdtemp(join(tmpdir(), "resolution-check-"))
  );
  try {
    const checkout = join(dir, "checkout");
    await mkdir(join(checkout, "node_modules"), { recursive: true });
    // Golar's Svelte codegen loads the svelte a component's project resolves.
    await symlink(
      realpathSync(join(ROOT, "node_modules/svelte")),
      join(checkout, "node_modules/svelte")
    );
    // Bun.write makes the folders it writes into.
    await Promise.all(
      ["leaky", "leaky-component"].flatMap((name) => [
        Bun.write(
          join(dir, "node_modules", name, "package.json"),
          JSON.stringify({ name, version: "1.0.0", types: "index.d.ts" })
        ),
        Bun.write(
          join(dir, "node_modules", name, "index.d.ts"),
          "export declare const leaky: number;\n"
        ),
      ])
    );
    await Bun.write(
      join(checkout, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          module: "ESNext",
          moduleResolution: "bundler",
          noEmit: true,
          types: [],
          incremental: true,
          tsBuildInfoFile: "tsconfig.tsbuildinfo",
        },
        include: ["*"],
      })
    );
    await Bun.write(
      join(checkout, "index.ts"),
      'export { leaky } from "leaky";\n'
    );
    await Bun.write(
      join(checkout, "App.svelte"),
      '<script lang="ts">\n  import { leaky } from "leaky-component";\n</script>\n\n<p>{leaky}</p>\n'
    );
    // Its own type check, as the repository's ran before this.
    await Bun.$`${GOLAR} tsc --project ${join(checkout, "tsconfig.json")}`
      .cwd(ROOT)
      .quiet()
      .nothrow();
    const found = await leaksUnder(checkout, ["tsconfig.json"]);
    for (const name of ["leaky", "leaky-component"]) {
      const expected = join(dir, "node_modules", name, "index.d.ts");
      if (!found.some((leak) => leak.path === expected)) {
        console.error(
          `resolution-check: its fixture, which imports ${expected} from above its checkout, passed; the check no longer sees a leak`
        );
        process.exit(1);
      }
    }
    for (const leak of found) {
      console.log(`fixture (fails, as it must): ${describe(checkout, leak)}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

await selfTest();

type Paths = Record<string, string[]>;
const pathsOf = async (config: string): Promise<Paths | undefined> =>
  (
    Bun.JSONC.parse(await Bun.file(join(ROOT, config)).text()) as {
      compilerOptions?: { paths?: Paths };
    }
  ).compilerOptions?.paths;
const targets = (config: string, paths: Paths, name: string): string =>
  (paths[name] ?? []).map((to) => resolve(ROOT, dirname(config), to)).join();

const checked = projects();
const sharedPaths = (await pathsOf("tsconfig.paths.json")) ?? {};
const dropped: string[] = [];
for (const project of checked) {
  const own = await pathsOf(project);
  if (own === undefined) {
    continue;
  }
  for (const name of Object.keys(sharedPaths)) {
    if (
      targets(project, own, name) !==
      targets("tsconfig.paths.json", sharedPaths, name)
    ) {
      dropped.push(
        `${project}: its own \`paths\` maps '${name}' elsewhere than tsconfig.paths.json does, or not at all`
      );
    }
  }
}
if (dropped.length > 0) {
  console.error(dropped.join("\n"));
  console.error(
    "resolution-check: a project's own `paths` replaces the shared map; repeat each shared entry in it, relative to its tsconfig"
  );
  process.exit(1);
}
const outside = await leaksUnder(ROOT, checked);
for (const leak of outside) {
  console.error(describe(ROOT, leak));
}
if (outside.length > 0) {
  console.error(
    `resolution-check: ${outside.length} module(s) resolved outside the checkout; declare each in the root package.json and map it in tsconfig.paths.json`
  );
  process.exit(1);
}
console.log(
  `resolution-check: ${checked.length} TypeScript projects resolve every module inside the checkout`
);
