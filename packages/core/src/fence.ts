/** A fenced block that nothing `text` holds can close early. */
export const fenced = (text: string): string =>
  `\n\`\`\`\`\n${text.trimEnd()}\n\`\`\`\``;
