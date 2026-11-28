export const TYPES: Record<string, string> = {
  png: "image/png",
  ".mp4": "video/mp4",
  css: "text/css",
};
export const PICTURE = /\.(png|jpe?g|gif)$/iu;
export const OPTIONS = { png: false, svg: "Drawing" };
export const NAMED = /\b[\w-]+\.(png|tsx?)\b/iu;
