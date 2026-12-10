import { error } from "@sveltejs/kit";

// The `/dev` pages are tools for `vite dev` alone (the skeletons' capture
// and measure, the takeover bench, the graph's dials): a built dashboard
// answers 404 under here, and ships none of their code (vite.config.ts
// `devPagesLeftOut`).
export function load() {
  if (!import.meta.env.DEV) {
    error(404, "Not found");
  }
}
