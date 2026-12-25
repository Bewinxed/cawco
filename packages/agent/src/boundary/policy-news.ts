/**
 * Word that a workspace's policy file was written again (ensure.ts
 * `armHook`), for a session whose harness is handed what the policy lets it
 * read rather than reading the file at each call (harnesses/claude.ts).
 */
const hearers = new Map<string, Set<() => void>>();

/** Policy file `file` was written. */
export const policyWritten = (file: string): void => {
  for (const hear of hearers.get(file) ?? []) {
    hear();
  }
};

/** Runs `hear` each time policy file `file` is written, until the answered call. */
export const onPolicyWritten = (
  file: string,
  hear: () => void
): (() => void) => {
  const hearing = hearers.get(file) ?? new Set();
  hearers.set(file, hearing.add(hear));
  return () => {
    hearing.delete(hear);
    if (hearing.size === 0 && hearers.get(file) === hearing) {
      hearers.delete(file);
    }
  };
};
