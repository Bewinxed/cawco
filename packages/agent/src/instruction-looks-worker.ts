/**
 * The thread the instruction files of the workspaces' harnesses are judged
 * on (instruction-looks.ts asks it, one ask at a time): each look goes over
 * every folder of a workspace's clone, and a slow disk holds the thread that
 * reads it. It keeps what its looks saw (core workspace-judge.ts
 * `SeenTrees`), so the next reads only what changed. Shipped in the binary
 * as scripts/binary/instruction-looks-worker.ts.
 */
import {
  judgeInstructions,
  readPolicy,
  SeenTrees,
  type Verdict,
} from "@cawco/core/workspace-judge";
import type { LookAsk, Numbered } from "./instruction-looks";

declare const self: Worker;

const trees = new SeenTrees();

self.onmessage = ({ data }: MessageEvent<Numbered<LookAsk>>) => {
  const { look, what: ask } = data;
  let said: Verdict;
  try {
    said = judgeInstructions(readPolicy(ask.policy), ask, trees);
  } catch (error) {
    said = {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  self.postMessage({ look, what: said } satisfies Numbered<Verdict>);
};
