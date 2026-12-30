/**
 * Where an element is written whose line the browser didn't keep (core
 * stage-tune `TuneUnlined`).
 *
 * React names an element's line by the stack its JSX call was made in, and
 * WebKit runs a call a function returns in that function's place, with no
 * frame of its own (ES2015's proper tail calls): `return <Comp />` and
 * `(row) => <Row />` leave none. The page knows the component that ran, or
 * the call whose callback did, and the kind of element it made. The code
 * says the rest: of the tags that function returns, the one that can be of
 * that kind. Where several can, no line is told.
 */

import { isAbsolute, relative, resolve } from "node:path";
import type { TuneStamp, TuneUnlined } from "@cawco/core/stage-tune";
import { Effect } from "effect";
import {
  type Code,
  childrenOf,
  lineAt,
  type Node,
  nameOf,
  nodeAt,
  offsetAt,
} from "../source";
import { tagsOf } from "./component-uses";
import { imported, importOf } from "./modules";
import { inPackages, TuneProject } from "./project";
import { isFunction, returnsOf, type Use } from "./scope";
import { listAt, tagNameOf, tagPathAtOffset } from "./tags";
import { calledAt, elementsNamed, packageNamed } from "./walk";

/** What ran to make an element: a function of the project's, with its code; or a package's, by its file. */
type Ran = { code: Code; fn: Node } | { package: string };

const NODE_MODULES = "node_modules/";

const COMPONENT = /^[A-Z]|\./u;

/** What a function returning `node` calls in its own place, a JSX element or a function: a branch of a condition is, what the condition tests is not. */
function returned(node: Node | null): Node[] {
  if (!node) {
    return [];
  }
  switch (node.type) {
    case "CallExpression":
    case "JSXElement":
      return [node];
    case "ConditionalExpression":
      return [
        ...returned(nodeAt(node, "consequent")),
        ...returned(nodeAt(node, "alternate")),
      ];
    case "LogicalExpression":
      return returned(nodeAt(node, "right"));
    case "ParenthesizedExpression":
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
      return returned(nodeAt(node, "expression"));
    default:
      return [];
  }
}

const readAt = Effect.fnUntraced(function* ({ column, file, line }: TuneStamp) {
  const project = yield* TuneProject;
  const abs = isAbsolute(file) ? file : resolve(project.root, file);
  const code = yield* project
    .read(abs)
    .pipe(Effect.orElseSucceed((): Code | null => null));
  return code && { code, offset: offsetAt(code.text, line, column) };
});

/** What the component used at `call` runs; null where it may be any of several. */
const componentRan = Effect.fnUntraced(function* (
  call: TuneStamp
): Effect.fn.Return<Ran | null, never, TuneProject> {
  const at = yield* readAt(call);
  const path = at && tagPathAtOffset(at.code, at.offset);
  if (!(at && path)) {
    return null;
  }
  const { root } = yield* TuneProject;
  const [one, ...others] = yield* inPackages(calledAt({ code: at.code, path }));
  if (!one || others.length > 0) {
    return null;
  }
  if (one.file.includes(NODE_MODULES)) {
    return { package: relative(root, one.file) };
  }
  const inside = yield* readAt({ column: 1, file: one.file, line: 1 });
  return one.fn && inside ? { code: inside.code, fn: one.fn } : null;
});

/** The function handed to the innermost call that stands at `place`; null where none or several are. */
const callbackRan = Effect.fnUntraced(function* (
  place: TuneStamp
): Effect.fn.Return<Ran | null, never, TuneProject> {
  const at = yield* readAt(place);
  if (!at) {
    return null;
  }
  const calls: Node[] = [];
  const visit = (node: Node): void => {
    if (node.start > at.offset || node.end <= at.offset) {
      return;
    }
    if (node.type === "CallExpression") {
      calls.push(node);
    }
    for (const child of childrenOf(node)) {
      visit(child);
    }
  };
  for (const program of at.code.programs) {
    visit(program);
  }
  const [fn, ...others] = listAt(calls.at(-1) ?? null, "arguments").filter(
    isFunction
  );
  return fn && others.length === 0 ? { code: at.code, fn } : null;
});

/** Whether the tag `path` ends with can make an element asked of, drawn from `uses`: its own name says, or what that name holds there. */
const canMake = Effect.fnUntraced(function* (
  { code, path, uses }: { code: Code; path: Node[]; uses: Use[] },
  { tag }: TuneUnlined
): Effect.fn.Return<boolean, never, TuneProject> {
  const name = tagNameOf(code, path.at(-1) as Node);
  if (!COMPONENT.test(name)) {
    return name.toLowerCase() === tag?.toLowerCase();
  }
  const names = yield* elementsNamed({ code, path, uses });
  if (tag !== null) {
    return names.includes(tag);
  }
  return (
    names.length === 0 || (yield* packageNamed({ code, path, uses })) !== null
  );
});

/** The use sites `calls` as the walk takes them, as far out as each opens a tag. */
const usesOf = Effect.fnUntraced(function* (
  calls: TuneUnlined["calls"]
): Effect.fn.Return<Use[], never, TuneProject> {
  const uses: Use[] = [];
  for (const call of calls) {
    const at = yield* readAt(call);
    if (!(at && tagPathAtOffset(at.code, at.offset))) {
      break;
    }
    uses.push({ file: at.code.file, offset: at.offset });
  }
  return uses;
});

/** The function that made an element asked of: its component's, or the callback its call was handed. */
const ranFor = ({ at, calls: [call] }: TuneUnlined) => {
  if (at) {
    return callbackRan(at);
  }
  return call ? componentRan(call) : Effect.succeed(null);
};

/** The place of the tag that starts at `start` in `code`, from `root`. */
const placeAt = (root: string, code: Code, start: number): TuneStamp => ({
  column: start - code.text.lastIndexOf("\n", start - 1),
  file: relative(root, code.file),
  line: lineAt(code.text, start),
});

/** What a function returns the calls of: each tag of its own, as the nodes down to it, and each other call. */
interface Tails {
  calls: Node[];
  tags: Node[][];
}
/** Each function's, read once: a page asks of every use of a component apart. */
const tailsRead = new WeakMap<Node, Tails>();

function tailsOf(code: Code, fn: Node): Tails {
  const had = tailsRead.get(fn);
  if (had) {
    return had;
  }
  const tails = new Set(returnsOf(fn).flatMap(returned));
  const read: Tails = {
    calls: [...tails].filter(({ type }) => type === "CallExpression"),
    tags: tagsOf(code).filter((path) => tails.has(path.at(-2) as Node)),
  };
  tailsRead.set(fn, read);
  return read;
}

/** The package whose functions a component returns the calls of alone (`return useRender({ … })`), by the file its import loads; null for any other. */
const packageCalled = Effect.fnUntraced(function* (
  code: Code,
  calls: readonly Node[]
): Effect.fn.Return<string | null, never, TuneProject> {
  const { root } = yield* TuneProject;
  const files = new Set<string | null>();
  for (const call of calls) {
    const by = importOf(code, nameOf(nodeAt(call, "callee")) ?? "");
    const found = by && (yield* imported(by.source, by.imported, code.file));
    files.add(found?.kind === "package" ? found.of.file : null);
  }
  const [file, ...others] = files;
  return file && others.length === 0 ? relative(root, file) : null;
});

/** What a package made stands at: its file, no line of it. */
const inPackage = (file: string): TuneStamp => ({ column: 0, file, line: 0 });

/** Where one element is written: the one tag its function returns that can make it, or, of several, the one of its name; null for none, or several still, and where the function returns another's call too, which may have made it. */
const placeUnlined = Effect.fnUntraced(function* (
  asked: TuneUnlined
): Effect.fn.Return<TuneStamp | null, never, TuneProject> {
  const { root } = yield* TuneProject;
  const ran = yield* ranFor(asked);
  if (!ran) {
    return null;
  }
  if ("package" in ran) {
    return inPackage(ran.package);
  }
  const { code, fn } = ran;
  const { calls, tags } = tailsOf(code, fn);
  if (calls.length > 0) {
    const file = tags.length === 0 ? yield* packageCalled(code, calls) : null;
    return file === null ? null : inPackage(file);
  }
  const uses = yield* usesOf(asked.calls);
  const can: Node[] = [];
  for (const path of tags) {
    if (yield* canMake({ code, path, uses }, asked)) {
      can.push(path.at(-1) as Node);
    }
  }
  const isNamed = (tag: Node) =>
    tagNameOf(code, tag).split(".").at(-1) === asked.name;
  const [one, ...others] = can.length > 1 ? can.filter(isNamed) : can;
  return one && others.length === 0 ? placeAt(root, code, one.start) : null;
});

/** The place each of `asked` is written at, from the root; null for one no tag alone can be. */
export const placesUnlined = (asked: readonly TuneUnlined[]) =>
  Effect.forEach(asked, placeUnlined);
