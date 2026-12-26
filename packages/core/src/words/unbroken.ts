/**
 * A name in a sentence (a machine's, a build's), kept whole at a line's end:
 * a word joiner (U+2060, zero width and read as nothing) after each hyphen,
 * where a line may otherwise break ("obelisk-" / "of-light"), while the
 * sentence around it still wraps.
 */
export const unbroken = (name: string): string =>
  name.replaceAll("-", "-\u2060");
