/** What a module imports, read off its code where it stands: the stage keys these addresses (host.ts), and names them in a pack (link.ts). */
import { parse as lex } from "es-module-lexer";

/** The quote a string literal opens with: an `import("…")` of one names a module; of a template or an expression, none the stage reads. */
const STRING_QUOTE = /^["']$/u;

/** A string literal a module imports from: its span in the code, quotes and all, its value, and whether it is an `import("…")`. */
export interface ImportLiteral {
  dynamic: boolean;
  end: number;
  start: number;
  value: string;
}

/**
 * The string literals `code` imports from (static, re-exported, and
 * `import("…")` of a literal), as their spans in it: read by
 * es-module-lexer, the lexer Vite's own import analysis reads each module
 * with, where a parse of the whole module (Babel's, before) cost a cold
 * canvas of NeedsCard 1.1 s of the stage's one thread for its 698 modules,
 * read twice (its graph walked, then each module keyed as it was served).
 * Throws where `code` doesn't lex.
 */
export function importLiterals(code: string): ImportLiteral[] {
  const [imports] = lex(code);
  const spans: ImportLiteral[] = [];
  for (const one of imports) {
    if (one.type === "static" || one.type === "reexport-star") {
      // A static import's span is its specifier, inside its quotes.
      spans.push({
        start: one.start - 1,
        end: one.end + 1,
        value: one.specifier,
        dynamic: false,
      });
    } else if (
      one.type === "dynamic" &&
      one.specifier !== undefined &&
      !one.glob &&
      STRING_QUOTE.test(code[one.start] ?? "")
    ) {
      // A dynamic import's span is its argument, quotes and all.
      spans.push({
        start: one.start,
        end: one.end,
        value: one.specifier,
        dynamic: true,
      });
    }
  }
  return spans;
}

/**
 * `code` with each `import()` of anything but a string literal marked as
 * one Vite's import analysis leaves be, which else warns of it. Found by the
 * same lexer, since a comment may hold the words `import()` too: Vite
 * 8.4.6's module runner has one, and a mark written there ended the comment.
 */
export function unanalysed(code: string): string {
  const [imports] = lex(code);
  let marked = code;
  for (const one of imports.toReversed()) {
    if (one.type === "dynamic" && one.specifier === undefined) {
      marked = `${marked.slice(0, one.start)}/* @vite-ignore */ ${marked.slice(one.start)}`;
    }
  }
  return marked;
}
