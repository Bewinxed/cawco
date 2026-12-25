/**
 * A name written in code, said in plain words: a story's export, a prop, a
 * dial's key, a component, a tool. The one reading of a code name in every
 * surface that says one.
 */

/**
 * The products and abbreviations CawCo's own copy (`words/`) names, each as
 * it is written there: they keep that spelling wherever a code name holds
 * them, however the code cased them (`Mcp`, `mcp` and `MCP` are "MCP").
 */
const SPELLINGS = [
  "AI",
  "API",
  "Antigravity",
  "Base64",
  "Caw",
  "CawCo",
  "Chrome",
  "Claude",
  "Claude Code",
  "CLI",
  "Cloudflare",
  "Codex",
  "CPU",
  "CSS",
  "DNS",
  "Gemini",
  "Gitea",
  "GitHub",
  "GitLab",
  "HTML",
  "HTTP",
  "HTTPS",
  "ID",
  "iOS",
  "IP",
  "iPad",
  "iPhone",
  "JSON",
  "macOS",
  "MCP",
  "OAuth",
  "OpenCode",
  "PDF",
  "PNG",
  "PR",
  "QR",
  "Safari",
  "SDK",
  "SHA256",
  "SSH",
  "SVG",
  "Tailscale",
  "TLS",
  "URL",
  "UTF8",
  "VM",
] as const;

const SPELLED = new Map<string, string>(
  SPELLINGS.map((one) => [one.replace(" ", "").toLowerCase(), one])
);

const CAPITALS_ALONE = /^[A-Z]+$/u;
/** One word as the rules read one: capitals alone, or a capital and small letters. */
const ONE_WORD = /^(?:[A-Z]+|[A-Z][a-z]+)$/u;

/** Written in capitals alone: takes an `s` for several ("URLs"), and an article before it is a word of its own ("a URL"). */
const ABBREVIATIONS = SPELLINGS.filter((one) => CAPITALS_ALONE.test(one));

/** Spellings a word's rules would part in two, by a capital past the first letter (`GitHub`, `iPad`, `OAuth`) or a figure (`Base64`): read whole. */
const HUMPED = SPELLINGS.filter((one) => !ONE_WORD.test(one))
  .map((one) => {
    const joined = one.replace(" ", "");
    return `[${joined[0].toUpperCase()}${joined[0].toLowerCase()}]${joined.slice(1)}`;
  })
  .join("|");

/**
 * One word of a name, in the order it is tried: an article before a name
 * that starts in capitals (`AnA|URL`, `A|IPad`), a spelling read whole, a
 * run of capitals with its `s` (`URLs`), a run of capitals up to the word
 * after it (`URL|Once`, `A|Page`), a letter and its figure (`H1`, `a11y`),
 * a word, a figure with its unit (`100px`, `3D`).
 */
const WORD = new RegExp(
  [
    `A(?=(?:${HUMPED})(?!\\p{Ll}))`,
    `A(?=(?:${ABBREVIATIONS.join("|")})s?(?:\\p{Lu}\\p{Ll}|[^\\p{L}]|$))`,
    `(?:${HUMPED})(?![\\p{Ll}\\d])`,
    "\\p{Lu}{2,}s(?!\\p{Ll})",
    "\\p{Lu}+(?![\\p{Ll}\\d])",
    "\\p{L}\\d+\\p{Ll}*(?!\\p{Ll})",
    "\\p{Lu}+(?!\\p{Ll})",
    "\\p{Lu}?\\p{Ll}+",
    "\\d+(?:\\p{Ll}+|D(?!\\p{Ll}))?",
  ].join("|"),
  "gu"
);
const SEPARATORS = /[\s_.-]+/gu;
const SMALL = /\p{Ll}/u;
const CAPITALS = /^\p{Lu}{2,}s?$/u;
const LABEL = /^(?:\p{Lu}\d*|\d+D)$/u;

/** One word as a sentence says it, `last` where it ends the name; `shouted`: the whole name is in capitals (`SAVE_FILE`), so they mean nothing. */
function spelled(word: string, last: boolean, shouted: boolean): string {
  const small = word.toLowerCase();
  const known = SPELLED.get(small);
  if (known) {
    return known;
  }
  const one = small.endsWith("s") ? SPELLED.get(small.slice(0, -1)) : undefined;
  if (one && CAPITALS.test(one)) {
    return `${one}s`;
  }
  // "A" inside a name is the article; at its end, and any other letter alone, it is a label ("Plan B", "X axis").
  const label = LABEL.test(word) && (last || word !== "A");
  return !shouted && (label || CAPITALS.test(word)) ? word : small;
}

/**
 * `name` in plain words, sentence case: `OnAPage` is "On a page",
 * `ApprovalOnIPad` "Approval on iPad", `LoadsURLOnce` "Loads URL once",
 * `Step2Done` "Step 2 done", `list_sessions` "List sessions". Empty where
 * it holds nothing but separators.
 */
export function nameWords(name: string): string {
  const parted = name.replace(SEPARATORS, " ").trim();
  const shouted = parted.includes(" ") && !SMALL.test(parted);
  let said = "";
  let end = 0;
  for (const { 0: word, index } of parted.matchAll(WORD)) {
    said += index === end && end > 0 ? " " : parted.slice(end, index);
    end = index + word.length;
    said += spelled(word, end === parted.length, shouted);
  }
  said += parted.slice(end);
  // A name spelled small at its start stays so: "iPad only".
  const [first = ""] = said.split(" ", 1);
  return SPELLED.get(first.toLowerCase()) === first
    ? said
    : said.charAt(0).toUpperCase() + said.slice(1);
}
