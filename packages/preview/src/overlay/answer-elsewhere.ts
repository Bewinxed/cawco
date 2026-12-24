/**
 * What a page in a window of its own shows the person who answered it there,
 * where it holds no write key (core page-writes.ts): the link to the
 * artifact's own tab on the dashboard, which takes the answer. The dashboard
 * is one the hub is reached at, on this window's own host before any other.
 */
import { artifactTabPath } from "@cawco/core/preview/routes";
import { pageWritesWords } from "@cawco/core/words/page-writes";

let standing = false;

export const answerElsewhere = (artifact: string): void => {
  const dashboards =
    (window as unknown as { __cawcoParents?: readonly string[] })
      .__cawcoParents ?? [];
  const at =
    dashboards.find((one) => new URL(one).hostname === location.hostname) ??
    dashboards[0];
  if (standing || !at) {
    return;
  }
  standing = true;
  const host = document.createElement("div");
  host.setAttribute("role", "alert");
  host.style.cssText =
    "all:initial;position:fixed;inset-inline:0;inset-block-end:0;z-index:2147483647";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent =
    "p{margin:0;display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:center;padding:12px 16px calc(12px + env(safe-area-inset-bottom));font:14px/20px system-ui,sans-serif;color:light-dark(#100f0f,#fffcf0);background:light-dark(#fffcf0,#1c1b1a);border-block-start:1px solid light-dark(#dad8ce,#343331);color-scheme:light dark}a{color:inherit;font-weight:600}";
  const line = document.createElement("p");
  const link = document.createElement("a");
  link.href = new URL(artifactTabPath(artifact), at).href;
  link.textContent = pageWritesWords.answerInCawCoLink;
  line.append(pageWritesWords.answerInCawCo, " ", link);
  root.append(style, line);
  document.documentElement.append(host);
};
