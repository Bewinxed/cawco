import { codeLanguageOf } from "@cawco/core/file-kinds";

/** The file's language for highlighting (core file-kinds.ts), or undefined to let the library guess. */
export const languageOf = (path: string): string | undefined =>
  codeLanguageOf(path);

export const fileName = (path: string): string => path.split("/").pop() || path;
