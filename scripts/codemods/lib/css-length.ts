// biome-ignore-all lint/performance/useTopLevelRegex: codemod helpers, run by hand, never on a hot path.
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: a reader of CSS math, one case a branch; run by hand.
// biome-ignore-all lint/style/noNestedTernary: codemod helpers, run by hand.
// biome-ignore-all lint/style/useDestructuring: codemod helpers, run by hand.
/**
 * A length as the theme says it, worked out where it is a constant: the
 * design codemods ask whether a value written in a component (`calc(var(
 * --spacing) * 24)`, `var(--spacing-space-2) * 2 + var(--spacing-icon-16)`)
 * is one number of pixels at every width and pointer, so it can stand on
 * the number scale or a rhythm step, or whether it varies (a share of its
 * box or the screen, a font's unit, a token the theme declares again under
 * a query, a variable the component or its parent sets) and must be named.
 */
import postcss from "postcss";
import { read } from "./lint-sites";

/** Each theme variable's declarations, by name, over the token sheets and the dashboard's two stylesheets. */
const declared = new Map<string, { value: string; where: string }[]>();
for (const sheet of [
  "src/lib/tokens/theme.css",
  "src/lib/tokens/tokens.css",
  "src/design.css",
  "src/app.css",
]) {
  postcss.parse(read(sheet)).walkDecls((decl) => {
    if (!decl.prop.startsWith("--")) {
      return;
    }
    const list = declared.get(decl.prop) ?? [];
    const parent = decl.parent;
    const where =
      parent?.type === "atrule"
        ? `@${(parent as postcss.AtRule).name} ${(parent as postcss.AtRule).params}`
        : parent?.type === "rule"
          ? (parent as postcss.Rule).selector
          : "?";
    list.push({ value: decl.value, where: `${sheet} ${where}` });
    declared.set(decl.prop, list);
  });
}

/**
 * Whether a value holds at the root, so a variable set to it as `var(--…)`
 * reads the same wherever it stands: every variable it reads is the
 * theme's, declared in `@theme` (not `@theme inline`, whose tokens the root
 * never holds) or on `:root`, and so on down.
 */
export function holdsAtRoot(value: string, seen = new Set<string>()): boolean {
  return [...value.matchAll(/var\(\s*(--[\w-]+)/gu)].every((m) => {
    const name = m[1] as string;
    if (name === "--spacing" || seen.has(name)) {
      return true;
    }
    seen.add(name);
    const list = declared.get(name);
    return Boolean(
      list?.every(
        (d) =>
          (/@theme(?! inline)/u.test(d.where) || /:root/u.test(d.where)) &&
          holdsAtRoot(d.value, seen)
      )
    );
  });
}

/** Whether a theme token is an alias of a variable: declared once, as `var(<variable>)` or with a fallback. */
export const aliases = (token: string, variable: string) => {
  const list = declared.get(token);
  return (
    list?.length === 1 &&
    new RegExp(`^var\\(\\s*${variable}\\s*[,)]`, "u").test(
      list[0]?.value.trim() ?? ""
    )
  );
};

/** Whether the theme declares a variable at all (in any sheet). */
export const isThemeVariable = (name: string) => declared.has(name);

/** A theme variable's one value, when it is declared once: the same at every width and pointer. */
const onlyValue = (name: string): string | null => {
  const list = declared.get(name);
  return list?.length === 1 ? (list[0]?.value ?? null) : null;
};

const PX_PER_REM = 16;

type Num = { px: number } | { n: number };

/** A tiny reader of CSS math over constants: `null` where the value varies. */
class Reader {
  #i = 0;
  readonly #s: string;
  readonly #local: (name: string) => string | null;
  readonly #seen: Set<string>;

  constructor(
    s: string,
    local: (name: string) => string | null,
    seen: Set<string>
  ) {
    this.#s = s;
    this.#local = local;
    this.#seen = seen;
  }

  #ws() {
    while (/\s/u.test(this.#s[this.#i] ?? "")) {
      this.#i += 1;
    }
  }

  #peek() {
    this.#ws();
    return this.#s[this.#i] ?? "";
  }

  #eat(ch: string) {
    if (this.#peek() === ch) {
      this.#i += 1;
      return true;
    }
    return false;
  }

  whole(): Num | null {
    const v = this.#sum();
    this.#ws();
    return this.#i === this.#s.length ? v : null;
  }

  #sum(): Num | null {
    let left = this.#product();
    for (;;) {
      const op = this.#peek();
      if (op !== "+" && op !== "-") {
        return left;
      }
      this.#i += 1;
      const right = this.#product();
      if (!(left && right && "px" in left && "px" in right)) {
        if (left && right && "n" in left && "n" in right) {
          left = { n: op === "+" ? left.n + right.n : left.n - right.n };
          continue;
        }
        return null;
      }
      left = { px: op === "+" ? left.px + right.px : left.px - right.px };
    }
  }

  #product(): Num | null {
    let left = this.#unary();
    for (;;) {
      const op = this.#peek();
      if (op !== "*" && op !== "/") {
        return left;
      }
      this.#i += 1;
      const right = this.#unary();
      if (!(left && right)) {
        return null;
      }
      if (op === "*") {
        if ("px" in left && "n" in right) {
          left = { px: left.px * right.n };
        } else if ("n" in left && "px" in right) {
          left = { px: left.n * right.px };
        } else if ("n" in left && "n" in right) {
          left = { n: left.n * right.n };
        } else {
          return null;
        }
      } else if ("n" in right && right.n !== 0) {
        left =
          "px" in left ? { px: left.px / right.n } : { n: left.n / right.n };
      } else {
        return null;
      }
    }
  }

  #unary(): Num | null {
    if (this.#eat("-")) {
      const v = this.#unary();
      return v ? ("px" in v ? { px: -v.px } : { n: -v.n }) : null;
    }
    this.#eat("+");
    return this.#atom();
  }

  #atom(): Num | null {
    this.#ws();
    if (this.#eat("(")) {
      const v = this.#sum();
      return this.#eat(")") ? v : null;
    }
    const rest = this.#s.slice(this.#i);
    const num = /^(\d+\.?\d*|\.\d+)([a-z%]*)/iu.exec(rest);
    if (num) {
      this.#i += num[0].length;
      const n = Number(num[1]);
      switch (num[2]) {
        case "":
          return { n };
        case "px":
          return { px: n };
        case "rem":
          return { px: n * PX_PER_REM };
        default:
          return null;
      }
    }
    const fn = /^([a-z-]+)\(/iu.exec(rest);
    if (!fn) {
      return null;
    }
    this.#i += fn[0].length;
    const name = fn[1]?.toLowerCase();
    if (name === "calc") {
      const v = this.#sum();
      return this.#eat(")") ? v : null;
    }
    if (name === "var") {
      return this.#variable();
    }
    if (name === "--spacing") {
      const v = this.#sum();
      return this.#eat(")") && v && "n" in v ? { px: v.n * 4 } : null;
    }
    if (name === "min" || name === "max" || name === "clamp") {
      const args: Num[] = [];
      for (;;) {
        const v = this.#sum();
        if (!(v && "px" in v)) {
          return null;
        }
        args.push(v);
        if (this.#eat(")")) {
          break;
        }
        if (!this.#eat(",")) {
          return null;
        }
      }
      const px = args.map((a) => ("px" in a ? a.px : 0));
      if (name === "min") {
        return { px: Math.min(...px) };
      }
      if (name === "max") {
        return { px: Math.max(...px) };
      }
      const [lo = 0, mid = 0, hi = 0] = px;
      return { px: Math.min(Math.max(mid, lo), hi) };
    }
    return null;
  }

  #variable(): Num | null {
    const m = /^\s*(--[\w-]+)\s*/u.exec(this.#s.slice(this.#i));
    if (!m) {
      return null;
    }
    this.#i += m[0].length;
    const name = m[1] as string;
    let fallback: Num | null | undefined;
    if (this.#eat(",")) {
      fallback = this.#sum();
    }
    if (!this.#eat(")")) {
      return null;
    }
    const value = this.#local(name) ?? onlyValue(name);
    if (value === null || this.#seen.has(name)) {
      return fallback === undefined ? null : null;
    }
    return lengthOf(value, this.#local, new Set([...this.#seen, name]));
  }
}

/**
 * A value's pixels, when it is one number at every width and pointer: the
 * theme's `--spacing` steps and the tokens declared once from them, worked
 * through `calc`, `min`, `max` and `clamp`. `local` answers a variable the
 * component sets itself (with its value), or null.
 */
export function lengthOf(
  value: string,
  local: (name: string) => string | null = () => null,
  seen: Set<string> = new Set()
): { px: number } | null {
  if (value.trim() === "--spacing") {
    return null;
  }
  const v = new Reader(value.replace(/_/gu, " "), local, seen).whole();
  if (v && "px" in v) {
    return { px: Math.round(v.px * 1000) / 1000 };
  }
  if (v && "n" in v && v.n === 0) {
    return { px: 0 };
  }
  return null;
}
