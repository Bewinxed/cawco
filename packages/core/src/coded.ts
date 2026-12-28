/**
 * Words that name code (a slug, a path, `${VAR}`) as core writes them: each
 * such run between backticks. A backtick with no other to close it is one of
 * the words.
 */

/** One run of `text`: code, or the words round it. */
export interface CodedRun {
  code: boolean;
  words: string;
}

/** `text` cut into its runs of code and of words, as every surface sets it. */
export const codedRuns = (text: string): CodedRun[] =>
  text.split("`").map((words, at, { length }) => {
    const opened = at % 2 === 1;
    const code = opened && at < length - 1;
    return { code, words: opened && !code ? `\`${words}` : words };
  });

/** `text` as it is read out: the code's words without the backticks that mark them. */
export const codedSpoken = (text: string): string =>
  codedRuns(text)
    .map((run) => run.words)
    .join("");
