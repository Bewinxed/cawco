import { readFileSync } from "node:fs";
import { sourceText } from "./text";

export const wrong = readFileSync("app.css", "utf8");
export const bytes = readFileSync("app.css");
export const right = sourceText("app.css");
