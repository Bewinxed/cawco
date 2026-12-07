/**
 * What a linked result's chip says of it (core linked.ts, words/linked.ts):
 * its state in a word or two after its title, and its peek's lines. The
 * one place a linked result's state is put in words, for its chip in
 * written words and on a page of another origin alike.
 */
import type { LinkedView } from "@cawco/core/linked";
import { linkedWords } from "@cawco/core/words/linked";

/** A URL's scheme, which its peek leaves off. */
const SCHEME = /^[a-z]+:\/\//iu;

/** A linked result's state, as its chip says it; null while not known. */
function linkedState(view: LinkedView): string | null {
  if (view.state === null) {
    return null;
  }
  if (view.kind === "commit" && view.state === "base") {
    return linkedWords.state.commit.base(view.base ?? "main");
  }
  if (view.kind === "issue" && view.stateName) {
    return view.stateName;
  }
  const words: Record<string, unknown> = linkedWords.state[view.kind];
  const said = words[view.state];
  return typeof said === "string" ? said : null;
}

/** A commit's peek line: what its state means. */
function commitPeek(view: LinkedView): string | null {
  const words = linkedWords.commitPeek;
  if (view.state === "base") {
    return words.base(view.base ?? "main");
  }
  if (view.state === "shipped") {
    return view.tag ? words.shipped(view.tag) : null;
  }
  return view.state === "local" || view.state === "pushed"
    ? words[view.state]
    : null;
}

/** Its state's words and its peek's lines: what its state means, where it lives, and a state not read now. */
export function linkedFace(view: LinkedView): {
  peek: string[];
  state: string | null;
} {
  const peek = [
    view.kind === "commit" ? commitPeek(view) : null,
    view.kind === "commit" && view.sha ? view.sha.slice(0, 12) : null,
    view.url ? view.url.replace(SCHEME, "") : null,
    view.problem ? linkedWords.unread(view.problem) : null,
  ].filter((line): line is string => !!line);
  return { state: linkedState(view), peek };
}
