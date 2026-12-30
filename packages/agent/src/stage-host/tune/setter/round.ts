/**
 * What a component does with the element it draws, where it stands round one
 * (core stage-tune `TuneWrap`): its code writes the element, or it was given
 * it, and then may put classes of its own on it (setters.ts `slotOf`).
 */

import { Effect } from "effect";
import { type Code, type Node, nameOf, nodeAt, textOf } from "../source";
import { heldBy } from "./library";
import { inPackages, TuneProject } from "./project";
import { returnsOf } from "./scope";
import { everyNode } from "./tags";
import { type Component, reachOf, type Start } from "./walk";

/** Whether the code of one of the components `called` writes the tag of `inner`. */
export const writes = (called: readonly Component[], inner: Start): boolean =>
  called.some(
    ({ file, fn }) =>
      file === inner.code.file && (fn === null || inner.path.includes(fn))
  );

/** What of a component's code may change an element it is given: a clone of it, one made of its parts. */
const REMAKES = /\b(?:cloneElement|createElement)\b/u;

/** What a function's `node` hands back, each branch of a condition apart, a name by what the function gives it. */
function handsBack(fn: Node, node: Node | null): (Node | null)[] {
  if (!node) {
    return [];
  }
  switch (node.type) {
    case "ConditionalExpression":
      return ["consequent", "alternate"].flatMap((key) =>
        handsBack(fn, nodeAt(node, key))
      );
    case "LogicalExpression":
      return ["left", "right"].flatMap((key) =>
        handsBack(fn, nodeAt(node, key))
      );
    case "Identifier":
      return [...everyNode(fn)].flatMap((one) =>
        one.type === "VariableDeclarator" &&
        nameOf(nodeAt(one, "id")) === nameOf(node)
          ? [nodeAt(one, "init")]
          : []
      );
    default:
      return [node];
  }
}

/** Whether a component of the project's may change an element it is given: by its own code, which makes another of it, or by what it hands it to (`return useRender({ render })`). Drawn as it was given, the element takes nothing of the component's. */
export const remakes = Effect.fnUntraced(function* ({
  file,
  fn,
}: Component): Effect.fn.Return<boolean, never, TuneProject> {
  const project = yield* TuneProject;
  const code = yield* project
    .read(file)
    .pipe(Effect.orElseSucceed((): Code | null => null));
  return !(
    code &&
    fn &&
    !REMAKES.test(textOf(code, fn)) &&
    returnsOf(fn)
      .flatMap((one) => handsBack(fn, one))
      .every((one) => one?.type !== "CallExpression")
  );
});

/** Whether a package's component may put a class of its own, or the one its tag at `start` gives, on what it is given: `none` where the tag gives none and no string of what it runs is one of the element's classes `tuned` (library.ts). */
export const packagePuts = Effect.fnUntraced(function* (
  start: Start,
  { file }: Component,
  tuned: readonly string[]
): Effect.fn.Return<"may" | "none" | "unknown", never, TuneProject> {
  const { literals, opens } = yield* reachOf(start);
  if (literals.length + opens.length > 0) {
    return "may";
  }
  const { unread, words } = yield* inPackages(heldBy(file));
  if (tuned.some((one) => words.has(one))) {
    return "may";
  }
  return unread ? "unknown" : "none";
});
