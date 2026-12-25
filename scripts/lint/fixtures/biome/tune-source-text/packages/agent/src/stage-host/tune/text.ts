import { readFileSync, writeFileSync } from "node:fs";

export const sourceText = (file: string): string => readFileSync(file, "utf8");
writeFileSync("app.css", "body {}");
