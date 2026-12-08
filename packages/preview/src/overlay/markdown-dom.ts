/**
 * An agent's reply in a page's own tab drawn as the panel draws it, as
 * markdown (alone.ts): its tokens from marked's lexer (core
 * markdown-read.ts), each made a node of its own with its words as text,
 * so nothing an answer says is ever parsed as the page's HTML. A raw HTML
 * span or block reads as the words it is. A link opens only an http(s)
 * address, in a tab of its own; any other reads as its words.
 */
import {
  type MarkdownToken,
  type MarkdownTokens,
  readMarkdown,
} from "@cawco/core/markdown-read";

const WEB = /^https?:\/\//iu;

/** An element of `tag` holding `children`. */
const node = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  children: Node[]
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  made.append(...children);
  return made;
};

const text = (words: string): Node => document.createTextNode(words);

/** A run of inline tokens as nodes. */
function inline(tokens: readonly MarkdownToken[]): Node[] {
  return tokens.flatMap((token): Node[] => {
    switch (token.type) {
      case "strong":
        return [
          node("strong", inline((token as MarkdownTokens.Strong).tokens)),
        ];
      case "em":
        return [node("em", inline((token as MarkdownTokens.Em).tokens))];
      case "del":
        return [node("del", inline((token as MarkdownTokens.Del).tokens))];
      case "codespan":
        return [node("code", [text((token as MarkdownTokens.Codespan).text)])];
      case "br":
        return [document.createElement("br")];
      case "link": {
        const link = token as MarkdownTokens.Link;
        const words = inline(link.tokens);
        if (!WEB.test(link.href)) {
          return words;
        }
        const a = node("a", words);
        a.href = link.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        return [a];
      }
      case "image":
        return [text((token as MarkdownTokens.Image).text)];
      case "text": {
        const run = token as MarkdownTokens.Text;
        return run.tokens ? inline(run.tokens) : [text(run.text)];
      }
      default:
        return [text("text" in token ? String(token.text) : token.raw)];
    }
  });
}

/** One block token as nodes. */
function block(token: MarkdownToken): Node[] {
  switch (token.type) {
    case "space":
    case "def":
      return [];
    case "paragraph":
      return [node("p", inline((token as MarkdownTokens.Paragraph).tokens))];
    case "heading":
      return [
        node("p", [
          node("strong", inline((token as MarkdownTokens.Heading).tokens)),
        ]),
      ];
    case "code":
      return [
        node("pre", [
          node("code", [text((token as MarkdownTokens.Code).text)]),
        ]),
      ];
    case "blockquote":
      return [
        node(
          "blockquote",
          (token as MarkdownTokens.Blockquote).tokens.flatMap(block)
        ),
      ];
    case "hr":
      return [document.createElement("hr")];
    case "list": {
      const list = token as MarkdownTokens.List;
      const made = node(
        list.ordered ? "ol" : "ul",
        list.items.map((item) =>
          node(
            "li",
            item.tokens.flatMap((one) =>
              one.type === "text" ? inline([one]) : block(one)
            )
          )
        )
      );
      if (list.ordered && typeof list.start === "number" && list.start !== 1) {
        made.setAttribute("start", String(list.start));
      }
      return [made];
    }
    case "text": {
      const run = token as MarkdownTokens.Text;
      return [node("p", run.tokens ? inline(run.tokens) : [text(run.text)])];
    }
    default:
      // A table or a raw HTML block reads as it was written.
      return [node("p", [text(token.raw.trim())])];
  }
}

/** `source`, markdown, as the nodes a thread's entry holds. */
export const markdownNodes = (source: string): Node[] =>
  readMarkdown(source).flatMap(block);
