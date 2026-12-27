/**
 * What CawCo's own repository no longer has, and never takes back. Its
 * history was rewritten on 27 December 2026 to take private data out, so every
 * commit from {@link OLD_HISTORY} on has another id since. A clone, a carry or
 * a retired workspace from before still stands on the old commits: git reads
 * all of them as its own work, and one push of it puts the whole old history
 * back on origin. A rebase onto the new one gives the commits new ids and
 * brings the files that were taken out with them, so those are known here too.
 *
 * An id names its content, so this holds in any clone, and a repository that
 * has none of these is never refused. Asked by the git door, which every push
 * of a workspace goes through, and by the repository's pre-push hook for a
 * checkout outside any workspace (both agent git/old-history.ts), and by a
 * landing before it rebases (hub landing.ts).
 */
import { createHash } from "node:crypto";
import { shellQuote } from "./shell-quote";

/** The first commit the rewrite changed, by its old id: every old commit after it descends from it. */
export const OLD_HISTORY = "15ed45e42deb1096443cfff318fc1a6f8fdde2a2";

/** The versions of files that were taken out, each the SHA-256 of its git id: the id itself would say where to find one that a host still keeps. */
const TAKEN_OUT: ReadonlySet<string> = new Set([
  "000ba29ca91c4c3779a1292f1de2725767976390b77d07ebf52967258999ac09",
  "0074fea1010e74dce3fb38fc45e8c62f928dff3b50e1caffb7b6934d2721b000",
  "0d912b428ad6454707ea3788209fc186ec073b0ecec038b077a8691a17a4bf8b",
  "0f9a8068340d75311930ac5c8272dbe37d17d0589dd62f58fc9aefd2de6655c6",
  "1f5b4b47f815ae0aa49095dc63145f03eac5612ab37fa05a1be4e7efd2563a22",
  "352f7f5f54a5f8b78c8f7f9df3919faed0e2622a1262669192f53c4f4fa712d3",
  "35c2cc5672fa03fa17076fd43385a7df5a8a25bf89ab95b85cd3fa6e86853ade",
  "36211eda5a5b250715506de18f32fb062184026cfa27b46ff79cff24a9d2dea4",
  "5698fd6da42f80f1bb449cad07bd94a8c7429b9ec11d70f9928ce87c9da72736",
  "57c3406cbe20d6dd1dde25f0ac9d95829af246a41ba2724760b1b832061652bb",
  "5882da01659dcded2293ae59252fc41f366f9f55cd811a9e09ce525c7a3bb4ff",
  "5beff9df5164ec485108130d2e0a08812227e81b5b18139b5d35b94ade1913d4",
  "5f23551b7006bc406f28fecaca4a15a5ea60752b50ad0d62f25fb4f860b85ec9",
  "65b24537ce464acec06a20616893c44661ac18adc22459c2b25b39d8195ac3a9",
  "6811fe16ca235ae1c6804719edbe2eff96647b569d184e1b979f6888cf81edfb",
  "81fdff67030b76ffa89e3567714253f7c690ccf86a74ded0bd017f15452efea8",
  "87b6a5d657e73832275881507ac1e007252f365a8130ea01ac368e981dffe350",
  "9d4e4ca8ed6d302796890bd78fe5aaf0409923371c534c4cdd48812ff130720f",
  "ada6fe1a83a3cb683e9f7ee4a8f57a9f801928729bfeab4218b45c88db943c85",
  "e3298c4a0e4377d1b727833243964c0282c5b0f3dc1d2f7235304709372a1523",
  "e770e11e8bb63f712e5335c6bec31f5a1b15c9ea6a722932472301b44285b7fe",
  "ead698cfed4e5e2189ba3b4c7a68305181effd8f4f557fa34532f519fbdf1d1f",
  "f467eb4e99d104f06be41e661d534d8073f4d274738e7998003e7d2473be2d50",
  "f8a98d41da2a39a21f31138262ed319f535206208bf5c90b492fe625c6c02156",
]);

/** Whether the git object `id` is a version of a file that was taken out. */
export const wasTakenOut = (id: string): boolean =>
  TAKEN_OUT.has(createHash("sha256").update(id).digest("hex"));

/**
 * A shell line that ends its script with `words` on stderr when HEAD stands on
 * the old history. A clone that lacks the commit has none of it: git exits 128
 * there, and the script goes on.
 */
export const refuseOldHistory = (words: string): string =>
  `if git merge-base --is-ancestor ${OLD_HISTORY} HEAD 2>/dev/null; then echo ${shellQuote(words)} >&2; exit 1; fi`;
