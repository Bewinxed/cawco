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
  getClassList: () => string[];
  getClassOrder: (classes: string[]) => [string, bigint | null][];
  parseCandidate: (candidate: string) => readonly Candidate[];
  theme: {
    /** Its tokens are custom properties the page declares (v4); else each is a theme value only the design system holds (v3), and a step carries it. */
    declared: boolean;
    namespace: (namespace: string) => Map<string | null, string>;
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
