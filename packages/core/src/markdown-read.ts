/**
 * A markdown text read into its tokens by marked's lexer (a CommonMark and
 * GFM reader), for a surface that draws it itself, outside the dashboard's
 * renderer: the preview overlay's thread in a page's own tab draws an
 * agent's reply from these as DOM it builds node by node, never as HTML
 * (preview overlay/markdown-dom.ts).
 */
import { Lexer, type Token } from "marked";

export type { Token as MarkdownToken, Tokens as MarkdownTokens } from "marked";

/** `text`'s block tokens, each holding its inline ones. */
export const readMarkdown = (text: string): Token[] =>
  new Lexer({ gfm: true }).lex(text);
