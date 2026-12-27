/**
 * What leaves git with the story files (story-files-out.ts), worked out from
 * what the tree's files name of each other, and each file's text as it reads
 * once moved. Pure over the tree it is given: the checkout's own, or a
 * commit's.
 *
 * A file goes when it is a states file, or when every file that names it,
 * however far up, is one: reached from a states file, and from nothing that
 * stays. A picture or a page a story shows goes by the same rule. What a
 * script or a route names is reached from there, so it stays.
 *
 * What SvelteKit loads by its name alone (a route's `+page.svelte`, a hook) no
 * file has to name, so it is the product's, and all it reaches, though a
 * story mounts it too.
 *
 * Nothing outside the dashboard goes, whatever names it: another package's
 * file is that package's, and the dashboard's folder has no place for it.
 *
 * One kind stays though only stories draw it yet: the component a states
 * file is named for (`bento.stories.ts`'s `bento.svelte`) is the project's,
 * its story being about it, and so are its folder's index and all it is
 * made of. Moved, it would be
 * no component any more (agent design-map), and nothing the product may
 * import.
 */
import { posix } from "node:path";
import ts from "typescript";
import { STORY_FILE } from "../../../packages/core/src/stage";
import { otherStatesName } from "../../../packages/core/src/ui-mocks";
import { parsed } from "../../lib/parse-source";
import { fileAt, targetOf } from "../../lib/workspace-imports";
import { isTooling } from "../../lint/design/feature-code.mjs";

/** The toolchain root whose story files these are, from the repository's. */
export const MEMBER = "apps/dashboard/";
const LIB = `${MEMBER}src/lib/`;

const CODE = /\.(?:[cm]?[jt]sx?|svelte)$/u;
const STYLES = /\.(?:css|svelte)$/u;
/** Where code that may name a dashboard file stands; what is left out is vendored, or a mock-up of its own. */
const READ = /^(?:apps|packages|scripts|site)\//u;
const COMPONENT_FORMS = [".svelte", ".vue", ".tsx", ".jsx"];
const QUERY = /\?.*$/u;
const ENDING = /\.([^./]+)$/u;
const TS_ENDING = /\.ts$/u;
/** A stylesheet's references: `@import "x"`, `@reference "x"`, `url(x)`. */
const CSS_REFERENCE =
  /@(?:import|reference|plugin|config|source)\s+["'](\.[^"'\n]+)["']|url\(\s*["']?(\.[^"')\n]+)["']?\s*\)/gu;

/** A tree's files, by path from the repository's root. */
export interface Tree {
  files: readonly string[];
  read: (file: string) => Buffer;
}

/** Whether `file` may name a dashboard file: what a plan reads of a tree. */
export const isRead = (file: string): boolean =>
  READ.test(file) && (CODE.test(file) || STYLES.test(file));

/** A string in a file that names another: an import's specifier, a glob's pattern, a `new URL`'s, a stylesheet's. */
interface Naming {
  end: number;
  files: string[];
  glob: boolean;
  said: string;
  start: number;
}

export interface Plan {
  /** Components only stories draw yet, which stay ({@link Tree}'s doc): each with what it is made of. */
  kept: string[];
  /** Each file that goes, by its path beside its component; its text where that names a file by another path from the folder. */
  moves: Map<string, { bytes: Buffer; rewritten: number }>;
  /** Names in a file that goes that no file answers. */
  unanswered: string[];
}

export const isStatesFile = (file: string): boolean => STORY_FILE.test(file);

/** Whether SvelteKit loads `file` by its name alone (svelte.dev/docs/kit/project-structure): a route's `+` files, a param matcher, a hook, a service worker, an instrumentation. */
const isLoadedByName = (file: string): boolean =>
  file.startsWith(`${MEMBER}src/`) && LOADED_BY_NAME.test(file);
const LOADED_BY_NAME =
  /\/src\/(?:routes\/(?:.*\/)?\+[^/]+|params\/[^/]+|(?:hooks(?:\.client|\.server)?|service-worker|instrumentation\.server)(?:\/index)?\.[jt]s)$/u;

/** Where a file that goes stands then: core's name for it, from the toolchain root. */
export const movedTo = (file: string): string => {
  if (!file.startsWith(MEMBER)) {
    throw new Error(`${file} is outside ${MEMBER}, so it is no story file`);
  }
  return `${MEMBER}${otherStatesName(file.slice(MEMBER.length))}`;
};

/** The literals of `file` that name other files, by the call or statement each stands in. */
const literalsOf = (
  file: string,
  text: string
): { glob: boolean; node: ts.StringLiteralLike }[] => {
  const found: { glob: boolean; node: ts.StringLiteralLike }[] = [];
  const add = (node: ts.Node | undefined, glob = false): void => {
    if (node && ts.isStringLiteralLike(node)) {
      found.push({ glob, node });
    } else if (node && ts.isArrayLiteralExpression(node)) {
      for (const one of node.elements) {
        add(one, glob);
      }
    }
  };
  const ofCall = (node: ts.CallExpression): void => {
    const { expression } = node;
    if (
      expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(expression) && expression.text === "require")
    ) {
      add(node.arguments[0]);
    } else if (
      ts.isPropertyAccessExpression(expression) &&
      expression.name.text === "glob" &&
      ts.isMetaProperty(expression.expression)
    ) {
      add(node.arguments[0], true);
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) {
      add(node.expression);
    } else if (ts.isLiteralTypeNode(node) && ts.isImportTypeNode(node.parent)) {
      add(node.literal);
    } else if (ts.isCallExpression(node)) {
      ofCall(node);
    } else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "URL" &&
      node.arguments?.length === 2
    ) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed(file, text));
  return found;
};

/** The file `said` in `file` names: a module as a resolver finds it, or a file by its own name. */
const named = (
  file: string,
  said: string,
  present: ReadonlySet<string>
): string | undefined => {
  const bare = said.replace(QUERY, "");
  const target =
    targetOf(file, bare) ??
    (bare.startsWith(".")
      ? posix.normalize(posix.join(posix.dirname(file), bare))
      : undefined);
  return target === undefined ? undefined : fileAt(target, present);
};

const matching = (
  file: string,
  pattern: string,
  files: readonly string[]
): string[] => {
  const from = pattern.startsWith("/")
    ? posix.join(MEMBER, pattern)
    : posix.normalize(posix.join(posix.dirname(file), pattern));
  const glob = new Bun.Glob(from);
  return files.filter((one) => glob.match(one));
};

const namingsOf = (
  file: string,
  tree: Tree,
  present: ReadonlySet<string>
): Naming[] => {
  const text = tree.read(file).toString("utf8");
  const code = CODE.test(file) ? literalsOf(file, text) : [];
  const found = code.map(({ glob, node }): Naming => {
    const start = node.end - node.text.length - 1;
    if (text.slice(start, node.end - 1) !== node.text) {
      throw new Error(`${file}: "${node.text}" is not where it was read`);
    }
    const one = glob ? undefined : named(file, node.text, present);
    return {
      end: node.end - 1,
      files: glob
        ? matching(file, node.text, tree.files)
        : [one].flatMap((path) => path ?? []),
      glob,
      said: node.text,
      start,
    };
  });
  if (STYLES.test(file)) {
    for (const match of text.matchAll(CSS_REFERENCE)) {
      const said = match[1] ?? match[2] ?? "";
      const start = match.index + match[0].lastIndexOf(said);
      const one = named(file, said, present);
      found.push({
        end: start + said.length,
        files: one ? [one] : [],
        glob: false,
        said,
        start,
      });
    }
  }
  return found;
};

/** The component of the project's that states file `story` is named for, beside it. */
const componentOf = (
  story: string,
  present: ReadonlySet<string>
): string | undefined =>
  COMPONENT_FORMS.map((form) => story.replace(STORY_FILE, form)).find(
    (file) => present.has(file) && !isTooling(file)
  );

/** A file as a specifier spells it: a `.ts` module as the `.js` it is imported by (lib-import-check.ts), one asked for as text or an address (`?raw`, `?url`) by its own name. */
const spelled = (path: string, query: string): string =>
  `${query ? path : path.replace(TS_ENDING, ".js")}${query}`;

const relativeName = (from: string, to: string): string => {
  const path = posix.relative(posix.dirname(from), to);
  return path.startsWith(".") ? path : `./${path}`;
};

/** What the moved `file` writes where it wrote `naming`; undefined where that still names the same. */
const rewritten = (
  file: string,
  { files, glob, said }: Naming,
  goes: (path: string) => boolean
): string | undefined => {
  const [to] = files;
  if (to === undefined) {
    return;
  }
  const going = files.filter(goes).length;
  if (going > 0 && going < files.length) {
    throw new Error(
      `${file}: "${said}" names files that go and files that stay: write it as two`
    );
  }
  if (glob) {
    const pattern = posix.normalize(posix.join(posix.dirname(file), said));
    return going > 0 ? undefined : relativeName(movedTo(file), pattern);
  }
  const query = QUERY.exec(said)?.[0] ?? "";
  if (said.startsWith(".")) {
    if (going > 0) {
      return;
    }
    return spelled(
      to.startsWith(LIB)
        ? `#lib/${to.slice(LIB.length)}`
        : relativeName(movedTo(file), to),
      query
    );
  }
  // `#lib/` is the product's folder: a mock file is named from where it is.
  return going > 0 && said.startsWith("#")
    ? spelled(relativeName(file, to), query)
    : undefined;
};

/** Every file `from` reaches, itself among them. */
const reached = (
  from: Iterable<string>,
  namings: ReadonlyMap<string, Naming[]>
): Set<string> => {
  const all = new Set(from);
  for (const file of all) {
    for (const { files } of namings.get(file) ?? []) {
      for (const one of files) {
        all.add(one);
      }
    }
  }
  return all;
};

/** The plan for `tree`; `product`, files known to be the product's whatever names them, and `helpers`, ones known to be a story's, which go though no story names them any more, unless what stays does. */
export const planOf = (
  tree: Tree,
  {
    helpers = [],
    product = [],
  }: { helpers?: readonly string[]; product?: readonly string[] } = {}
): Plan => {
  const present = new Set(tree.files);
  const namings = new Map(
    tree.files
      .filter(isRead)
      .map((file) => [file, namingsOf(file, tree, present)])
  );
  const stories = tree.files.filter(
    (file) => file.startsWith(`${MEMBER}src/`) && isStatesFile(file)
  );
  const fromStories = reached(
    [...stories, ...helpers.filter((file) => present.has(file))],
    namings
  );
  const components = stories.flatMap((story) => {
    const component = componentOf(story, present);
    const barrel =
      component && posix.join(posix.dirname(component), "index.ts");
    // What the product would import it by, where its folder has one.
    return [component, barrel].flatMap((file) =>
      file && fromStories.has(file) ? file : []
    );
  });
  const roots = tree.files.filter(
    (file) =>
      !(fromStories.has(file) && file.startsWith(MEMBER)) ||
      isLoadedByName(file)
  );
  const used = reached([...roots, ...product], namings);
  const stays = reached([...used, ...components], namings);
  const moving = new Set(
    [...fromStories].filter((file) => isStatesFile(file) || !stays.has(file))
  );
  // A type that stands for a file goes with it (`x.json`'s `x.d.json.ts`).
  for (const file of [...moving]) {
    const typed = file.replace(ENDING, ".d.$1.ts");
    if (present.has(typed)) {
      moving.add(typed);
    }
  }
  const goes = (path: string): boolean => moving.has(path);
  const unanswered: string[] = [];
  const moves: Plan["moves"] = new Map();
  for (const file of [...moving].sort()) {
    const bytes = tree.read(file);
    const edits = (namings.get(file) ?? []).flatMap((naming) => {
      if (naming.files.length === 0 && naming.said.startsWith(".")) {
        unanswered.push(`${file}: "${naming.said}"`);
      }
      const to = rewritten(file, naming, goes);
      return to === undefined || to === naming.said ? [] : [{ naming, to }];
    });
    let text = edits.length > 0 ? bytes.toString("utf8") : "";
    for (const { naming, to } of edits.sort(
      (a, b) => b.naming.start - a.naming.start
    )) {
      text = text.slice(0, naming.start) + to + text.slice(naming.end);
    }
    moves.set(file, {
      bytes: edits.length > 0 ? Buffer.from(text) : bytes,
      rewritten: edits.length,
    });
  }
  return {
    kept: [...fromStories]
      .filter((file) => stays.has(file) && !used.has(file))
      .sort(),
    moves,
    unanswered,
  };
};
