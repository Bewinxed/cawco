/**
 * What Tune asks a project's Tailwind, whichever its major (tailwind.ts
 * asks it, tailwind-v3.ts answers it for v3): a class's parse, its print,
 * its order, the theme's namespaces, and the tokens a declaration reads.
 */

/** What Tune uses of a parsed candidate (Tailwind v4 `Candidate`; a v3 class parsed into its shape). */
export interface Candidate {
  important: boolean;
  kind: "static" | "functional" | "arbitrary";
  modifier?: { kind: string; value: string } | null;
  property?: string;
  raw: string;
  root?: string;
  value?:
    | { fraction?: string | null; kind: "named"; value: string }
    | { dataType?: string | null; kind: "arbitrary"; value: string }
    | string
    | null;
  variants: { kind: string; root?: string }[];
}

/** The theme tokens one declaration of a class reads. */
export interface Tokens {
  /** The token its value is, whole: the step the class stands on; null for none. */
  whole: string | null;
  /** Every token its value reads: the whole one, or one a negative, a modifier or an inlined shadow changes. */
  within: readonly string[];
}

/**
 * What Tune asks a project's Tailwind, whichever its major: v4's own
 * design system (tailwind.ts `fromV4`), or a v3 context read into the same
 * answers (tailwind-v3.ts).
 */
export interface DesignSystem {
  candidatesToCss: (classes: string[]) => (string | null)[];
  /** The words of a file's text its build takes for classes, by the file's extension, as the project's own scanner reads them: one it reads none of (v4's, of `class=px-4`) has no style by standing there. Null where the project has no scanner to ask. */
  classesRead: ((text: string, extension: string) => Set<string>) | null;
  getClassList: () => string[];
  getClassOrder: (classes: string[]) => [string, bigint | null][];
  parseCandidate: (candidate: string) => readonly Candidate[];
  /** What the project's prefix puts in a class's name: `whole` before all of it, its variants too (`tw:`, v4), or `utility` before its utility's own name (`tw-`, v3); each empty where it does neither. */
  prefix: { utility: string; whole: string };
  theme: {
    /** Its tokens are custom properties the page declares (v4); else each is a theme value only the design system holds (v3), and a step carries it. */
    declared: boolean;
    /** A theme key (`--color-red-500`) by a token's name: null for a token that is none of the theme's. */
    keyOf: (token: string) => string | null;
    namespace: (namespace: string) => Map<string | null, string>;
    /** The token a theme key is as the page has it: under v4's `prefix(tw)`, `--tw-color-red-500`. */
    tokenOf: (key: string) => string;
  };
  /** The theme tokens declaration `written` of class `candidate` reads. */
  tokensOf: (candidate: string, written: Written) => Tokens;
}

/** One declaration a class writes, with the group rules round it (outermost first) and its rule's selector. */
export interface Written {
  conditions: string[];
  property: string;
  /** The selector of the style rule it stands in, as it matches (nesting resolved); null for none (an `@property`'s descriptors). */
  selector: string | null;
  value: string;
}
