/**
 * Why a file could not be drawn, as the person reads it (FileFallback): the
 * libraries that draw them (@silurus/ooxml, PDF.js) name what stopped them
 * by a code or a class and say it in words for whoever builds on them, which
 * go to the console.
 */
import type { FileKind } from "@cawco/core/file-kinds";
import { fileCardWords as words } from "@cawco/core/words/file-viewer";

/** What an error calls itself: its code, else its name. */
const namedBy = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return "";
  }
  return "code" in error && typeof error.code === "string"
    ? error.code
    : error.name;
};

export const drawFailure = (error: unknown, kind: FileKind): string => {
  console.warn("A file was not drawn:", error);
  switch (namedBy(error)) {
    case "encrypted":
    case "invalid-password":
    case "unsupported-encryption":
    case "PasswordException":
      return words.locked;
    case "ooxml-resource-limit":
    case "ooxml-decoded-image-limit":
      return words.tooLarge;
    case "legacy-binary-format":
    case "not-ooxml":
    case "InvalidPDFException":
      return words.notOne(words.kindOf(kind));
    default:
      return words.notDrawn;
  }
};
