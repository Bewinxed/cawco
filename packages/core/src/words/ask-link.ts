/** What an ask's link is called (core asks.ts `askLink`), and what it asks read back off that label. */

const QUESTION = "question: ";

export const askLinkWords = {
  question: (words: string): string => `${QUESTION}${words}`,
  approval: (tool: string): string => `approval of ${tool}`,
  /** The question a link's `label` names, in its own words; null for any other link's. */
  asked: (label: string): string | null =>
    label.startsWith(QUESTION) ? label.slice(QUESTION.length) : null,
};
