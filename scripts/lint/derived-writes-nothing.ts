/**
 * A `$derived` writes nothing: Svelte may work it out again at any time, in
 * the same update too, and does while an older batch is open
 * (sveltejs/svelte#20045), and the second answer must be the first. One that
 * noted in a plain field that it had answered said "nothing new" when it was
 * asked again, and a conversation opened empty (01d881f119). What has
 * happened is noted where it happened: an effect after the drawing, the
 * event itself.
 *
 * A write whose value is the answer stands: the last of something held while
 * it is away (`last = now; return last`), an answer kept by what it was made
 * from (`made.set(key, one); return one`). Asked again, each is given again.
 * A count never is, nor is a note the answer does not give back. One that
 * still gives the same answer twice says why in a comment over the derived,
 * or over the write or the function that makes it:
 *
 *   // @kept <why a second answer is the same>
 *
 * A finding is a write to anything declared outside the derived, a
 * collection's `set`, `add`, `push` and their like included, in its own body
 * or in a function, method or getter of the same file that it calls. What
 * another file's function writes is not seen here.
 *
 * NOT COVERED: the other way a second answer goes wrong. A derived that makes
 * an object anew writes nothing, yet whoever stores that object and compares
 * it by `===` never meets it again; one such pair ran an effect until Svelte
 * stopped it and took the page down (`stay` in SessionPane, mended in
 * b1b1cbfe66). This rule passes it: compare a name or a flag instead.
 *
 * golar.config.ts runs it over the dashboard's source;
 * scripts/lint/fixtures/derived-writes.ts holds what it must report and what
 * it must let stand.
 */
import { defineRule } from "golar/unstable";
import {
  type ClassLikeDeclaration,
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isBindingElement,
  isBlock,
  isCallExpression,
  isClassLikeDeclaration,
  isConditionalExpression,
  isDeleteExpression,
  isElementAccessExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isMethodDeclaration,
  isNonNullExpression,
  isObjectLiteralExpression,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPrivateIdentifier,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isReturnStatement,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
  isThisExpression,
  isVariableDeclaration,
  type Node,
  type SourceFile,
  SyntaxKind,
} from "golar/unstable-tsgo";

const MESSAGE =
  "A $derived counts here, or notes something its answer doesn't give back. Svelte may work it out again at any time, in the same update too, and the second answer then differs. Note it where it happened: in an effect after the drawing, or in the event. Or keep the answer itself with what it was made from, and give that back. Where a second answer is the same all the same, say why over the derived: `// @kept <why>`.";

/** The reason an exception gives: three words at the least. */
const KEPT = /@kept(?:\s+[^\s*/]\S*){3,}/u;

/** The methods that change the collection they are called on. */
const CHANGES = new Set([
  "add",
  "clear",
  "delete",
  "pop",
  "push",
  "set",
  "shift",
  "splice",
  "unshift",
]);

/** The calls that run a function handed to them before they return. */
const RUNS = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "flatMap",
  "forEach",
  "from",
  "map",
  "reduce",
  "some",
  "sort",
  "toSorted",
  "untrack",
]);

/** `node` without the parentheses, casts and assertions round it. */
const bare = (node: Node): Node =>
  isParenthesizedExpression(node) ||
  isAsExpression(node) ||
  isSatisfiesExpression(node) ||
  isNonNullExpression(node)
    ? bare(node.expression)
    : node;

/** What `node` is a member of, at any depth: `a` for `a.b[c].d`. */
const rootOf = (node: Node): Node => {
  const whole = bare(node);
  return isPropertyAccessExpression(whole) || isElementAccessExpression(whole)
    ? rootOf(whole.expression)
    : whole;
};

const isFunction = (node: Node): boolean =>
  isArrowFunction(node) ||
  isFunctionExpression(node) ||
  isFunctionDeclaration(node) ||
  isMethodDeclaration(node) ||
  isGetAccessorDeclaration(node);

/** The name a call or a member goes by: `b` for `a.b`, `a` for `a`. */
const nameOf = (node: Node): string | undefined => {
  if (isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  return isIdentifier(node) || isPrivateIdentifier(node)
    ? node.text
    : undefined;
};

/** The rune a call is: `$derived.by`, `$effect`; undefined for any other call. */
const runeOf = (node: Node): string | undefined => {
  if (!isCallExpression(node)) {
    return;
  }
  const root = rootOf(node.expression);
  if (!(isIdentifier(root) && root.text.startsWith("$"))) {
    return;
  }
  return isPropertyAccessExpression(node.expression)
    ? `${root.text}.${node.expression.name.text}`
    : root.text;
};

const isDerived = (rune: string | undefined): boolean =>
  rune === "$derived" || rune === "$derived.by";

/** Every place the left side of an assignment writes. */
const written = (left: Node): Node[] => {
  const node = bare(left);
  if (isArrayLiteralExpression(node)) {
    return node.elements.flatMap(written);
  }
  if (isSpreadElement(node) || isSpreadAssignment(node)) {
    return written(node.expression);
  }
  if (isObjectLiteralExpression(node)) {
    return node.properties.flatMap((one: Node) => {
      if (isPropertyAssignment(one)) {
        return written(one.initializer);
      }
      return isShorthandPropertyAssignment(one) ? [one.name] : written(one);
    });
  }
  // `[a = 1] = …`: the default is the binding's.
  return isBinaryExpression(node) ? written(node.left) : [node];
};

/** The operators that put a value whole, and count on nothing. */
const PUTS = new Set<SyntaxKind>([
  SyntaxKind.EqualsToken,
  SyntaxKind.QuestionQuestionEqualsToken,
]);

/** The operators that write their left side. */
const assigns = (operator: SyntaxKind): boolean =>
  operator >= SyntaxKind.FirstAssignment &&
  operator <= SyntaxKind.LastAssignment;

/** What `node` writes, itself. */
const writesOf = (node: Node): Node[] => {
  if (isBinaryExpression(node)) {
    return assigns(node.operatorToken.kind) ? written(node.left) : [];
  }
  if (isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node)) {
    return node.operator === SyntaxKind.PlusPlusToken ||
      node.operator === SyntaxKind.MinusMinusToken
      ? [node.operand]
      : [];
  }
  if (isDeleteExpression(node)) {
    return [node.expression];
  }
  return isCallExpression(node) &&
    isPropertyAccessExpression(node.expression) &&
    CHANGES.has(node.expression.name.text)
    ? [node.expression.expression]
    : [];
};

/** Everything `body` answers with: what it returns, not what a function inside it does. */
const answersOf = (body: Node): Node[] => {
  const answers: Node[] = [];
  const visit = (node: Node): void => {
    if (isReturnStatement(node)) {
      if (node.expression) {
        answers.push(node.expression);
      }
      return;
    }
    if (!isFunction(node)) {
      node.forEachChild(visit);
    }
  };
  if (!isFunction(body)) {
    return [body];
  }
  if (isArrowFunction(body) && !isBlock(body.body)) {
    return [body.body];
  }
  body.forEachChild(visit);
  return answers;
};

/** What a write puts there, where it puts one value whole; undefined for a count. */
const putBy = (node: Node): Node | undefined => {
  if (isBinaryExpression(node)) {
    return PUTS.has(node.operatorToken.kind) ? bare(node.right) : undefined;
  }
  return isCallExpression(node) && nameOf(bare(node.expression)) === "set"
    ? node.arguments[1] && bare(node.arguments[1])
    : undefined;
};

/** `value` and, for a record made in place, each thing it keeps. */
const partsOf = (value: Node): Node[] =>
  isObjectLiteralExpression(value)
    ? value.properties.flatMap((one: Node) => {
        if (isPropertyAssignment(one)) {
          return [bare(one.initializer)];
        }
        return isShorthandPropertyAssignment(one) ? [one.name] : [];
      })
    : [value];

/** The names declared anywhere in `scope`: its parameters, variables and functions. */
const namesIn = (scope: Node): Set<string> => {
  const names = new Set<string>();
  const visit = (node: Node): void => {
    if (
      (isVariableDeclaration(node) ||
        isParameterDeclaration(node) ||
        isBindingElement(node) ||
        isFunctionDeclaration(node)) &&
      node.name &&
      isIdentifier(node.name)
    ) {
      names.add(node.name.text);
    }
    node.forEachChild(visit);
  };
  visit(scope);
  return names;
};

/** The functions of a file by the name they are called by: each class's members, and the rest. */
interface Functions {
  readonly loose: Map<string, Node>;
  readonly members: Map<Node, Map<string, Node>>;
}

/** The function `value` is, written in place; undefined for any other value. */
const functionIn = (value: Node | undefined): Node | undefined => {
  const whole = value && bare(value);
  return whole && isFunction(whole) ? whole : undefined;
};

/** The function a class's `member` is or holds. */
const functionOfMember = (member: Node): Node | undefined => {
  if (isMethodDeclaration(member) || isGetAccessorDeclaration(member)) {
    return member;
  }
  return isPropertyDeclaration(member)
    ? functionIn(member.initializer)
    : undefined;
};

const membersOf = (owner: ClassLikeDeclaration): Map<string, Node> => {
  const own = new Map<string, Node>();
  for (const member of owner.members as readonly Node[]) {
    const made = functionOfMember(member);
    const { name } = member as { name?: Node };
    if (made && name) {
      own.set(nameOf(name) ?? "", made);
    }
  }
  return own;
};

/** The function `node` declares under a name of its own, outside a class. */
const looseFunction = (node: Node): [string, Node] | undefined => {
  if (isFunctionDeclaration(node)) {
    return node.name && [node.name.text, node];
  }
  const made = isVariableDeclaration(node)
    ? functionIn(node.initializer)
    : undefined;
  const name = made && isVariableDeclaration(node) && nameOf(node.name);
  return made && name ? [name, made] : undefined;
};

const functionsOf = (file: SourceFile): Functions => {
  const loose = new Map<string, Node>();
  const members = new Map<Node, Map<string, Node>>();
  const visit = (node: Node): void => {
    if (isClassLikeDeclaration(node)) {
      members.set(node, membersOf(node));
    }
    const made = looseFunction(node);
    if (made) {
      loose.set(...made);
    }
    node.forEachChild(visit);
  };
  file.forEachChild(visit);
  return { loose, members };
};

const classOf = (node: Node): Node | undefined => {
  for (let at: Node | undefined = node.parent; at; at = at.parent) {
    if (isClassLikeDeclaration(at)) {
      return at;
    }
  }
};

/** The function of the file that `node` names, read or called where it stands. */
const namedBy = (node: Node, functions: Functions): Node | undefined => {
  if (isIdentifier(node)) {
    return functions.loose.get(node.text);
  }
  if (isPropertyAccessExpression(node) && isThisExpression(node.expression)) {
    const own = classOf(node);
    return own && functions.members.get(own)?.get(node.name.text);
  }
};

/** The functions that run as `node` does: the one it calls, those it hands to a call that runs them, a getter it reads. */
const runBy = (node: Node, functions: Functions): Node[] => {
  if (isCallExpression(node)) {
    const callee = bare(node.expression);
    const handed = RUNS.has(nameOf(callee) ?? "") ? [...node.arguments] : [];
    return [
      isFunction(callee) ? callee : namedBy(callee, functions),
      ...handed.map((one) => namedBy(bare(one), functions)),
    ].filter((one) => one !== undefined);
  }
  const read = isPropertyAccessExpression(node)
    ? namedBy(node, functions)
    : undefined;
  return read && isGetAccessorDeclaration(read) ? [read] : [];
};

/** Whether `node` runs later, or on its own account: a derived or an effect made here, a function handed on. */
const runsApart = (node: Node): boolean => {
  const rune = runeOf(node);
  if (isDerived(rune) || rune?.startsWith("$effect")) {
    return true;
  }
  const call = node.parent;
  return (
    isFunction(node) &&
    !(isCallExpression(call) && RUNS.has(nameOf(bare(call.expression)) ?? ""))
  );
};

/** Whether `answer` is what `text` names, or a member of it. */
const isGiven = (answer: Node, text: string, file: SourceFile): boolean => {
  const at = bare(answer);
  if (at.getText(file) === text) {
    return true;
  }
  let within: Node[] = [];
  if (isConditionalExpression(at)) {
    within = [at.whenTrue, at.whenFalse];
  } else if (isPrefixUnaryExpression(at)) {
    within = [at.operand];
  } else if (isBinaryExpression(at)) {
    within = [at.left, at.right];
  } else if (isPropertyAccessExpression(at)) {
    within = [at.expression];
  }
  return within.some((one) => isGiven(one, text, file));
};

/** Whether what `node` writes goes past `local`, and no answer gives it back. */
const writesPast = (
  node: Node,
  local: ReadonlySet<string>,
  answers: Node[],
  file: SourceFile
): boolean => {
  const value = putBy(node);
  const given = (one: Node): boolean =>
    answers.some((answer) => isGiven(answer, one.getText(file), file));
  return writesOf(node).some((target) => {
    const root = rootOf(target);
    const outside =
      isThisExpression(root) || (isIdentifier(root) && !local.has(root.text));
    // The answer is what was written, by the name of either.
    return outside && !(value && [bare(target), ...partsOf(value)].some(given));
  });
};

/** Whether `node`, or what it stands in, says why a second answer is the same. */
const kept = (node: Node, file: SourceFile): boolean => {
  for (let at: Node | undefined = node; at?.parent; at = at.parent) {
    if (KEPT.test(file.text.slice(at.pos, at.getStart(file)))) {
      return true;
    }
  }
  return false;
};

/** What the `$derived` made by `node` works out, where nothing over it says it may write. */
const workOf = (
  node: Node,
  functions: Functions,
  file: SourceFile
): Node | undefined => {
  const rune = runeOf(node);
  if (
    !(isCallExpression(node) && isDerived(rune) && node.arguments[0]) ||
    kept(node, file)
  ) {
    return;
  }
  const asked = bare(node.arguments[0]);
  return rune === "$derived.by" && !isFunction(asked)
    ? namedBy(asked, functions)
    : asked;
};

export const derivedWritesNothing = defineRule({
  name: "house/derived-writes-nothing",
  setup(context) {
    const file: SourceFile = context.sourceFile;
    if (!file.text.includes("$derived")) {
      return;
    }
    const functions = functionsOf(file);
    const reported = new Set<Node>();

    /** Reads `body` as Svelte runs it: what it writes past `local`, and the functions it runs, each once (`seen`). */
    const read = (
      body: Node,
      local: ReadonlySet<string>,
      seen: Set<Node>
    ): void => {
      seen.add(body);
      const answers = answersOf(body);
      const visit = (node: Node): void => {
        if (node !== body && runsApart(node)) {
          return;
        }
        if (
          !reported.has(node) &&
          writesPast(node, local, answers, file) &&
          !kept(node, file)
        ) {
          reported.add(node);
          context.report({
            message: MESSAGE,
            range: { begin: node.getStart(file), end: node.end },
          });
        }
        for (const next of runBy(node, functions)) {
          if (!seen.has(next)) {
            read(next, new Set([...local, ...namesIn(next)]), seen);
          }
        }
        node.forEachChild(visit);
      };
      visit(body);
    };

    const visit = (node: Node): void => {
      const work = workOf(node, functions, file);
      if (work) {
        read(work, namesIn(work), new Set());
      }
      node.forEachChild(visit);
    };
    file.forEachChild(visit);
  },
});
