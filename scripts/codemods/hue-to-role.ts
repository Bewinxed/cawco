// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/hue-to-role.ts [--dry]`: status hues mean state,
 * label hues mean identity (house/status-role). Each colour named by its
 * legacy hue takes what it says:
 *
 *   red      danger      (a failure, a refusal, an error)
 *   green    success     (done, reachable, secure)
 *   cyan     live        (running, now)
 *   orange   needs       where it waits on the person (IconNeedsYou, a
 *                        needs-you dot, a state word "needs you")
 *            caution     where it warns (a warning triangle, a near limit,
 *                        a time past, a stored copy that differs)
 *            label-orange where it names a kind (New Session's chips' glyphs)
 *
 * A colour that names an identity takes its label, `label-<hue>`: every
 * `var(--color-<hue>)` handed to a `hue` (a section, a chip, a stage, a
 * project's kind, a series, confetti), a change's added and removed lines
 * (DiffModal's counts, the graph's differences), the spawn chips' glyphs.
 * The one fallback that says a failure (RowFault's reason ink) takes
 * `danger`. Orange is decided per file below; the dry run prints each.
 * Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  house,
  lineAt,
  modelOf,
  read,
  Tally,
} from "./lib/lint-sites";

const STATE: Record<string, string> = {
  red: "danger",
  green: "success",
  cyan: "live",
};

/** Orange by what it says in each file (the dry run's per-site reading). */
const ORANGE: Record<string, string> = {
  // Waits on the person.
  "src/lib/cawco/ToolUpdateCell.svelte": "needs",
  "src/lib/cawco/find/Finder.svelte": "needs",
  "src/lib/cawco/find/FindRow.svelte": "needs",
  "src/lib/cawco/project/CawAtWork.svelte": "needs",
  "src/lib/cawco/project/DraftColumn.svelte": "needs",
  "src/lib/cawco/project/NeedsYouFilter.svelte": "needs",
  "src/lib/cawco/project/SetupDraft.svelte": "needs",
  "src/lib/cawco/tasks/TaskFacts.svelte": "needs",
  "src/lib/cawco/tasks/TaskTable.svelte": "needs",
  "src/lib/cawco/waiting/WaitingChip.svelte": "needs",
  "src/lib/cawco/waiting/preview/SessionWaitingFixture.svelte": "needs",
  "src/lib/cawco/PeekPane.svelte": "needs",
  "src/lib/cawco/files/ArtifactCardBody.svelte": "needs",
  "src/lib/cawco/StatTile.svelte": "needs",
  "src/lib/cawco/routines/RunStatus.svelte": "needs",
  "src/lib/cawco/UnlockKeychain.svelte": "needs",
  // Warns.
  "src/lib/cawco/ContextMeter.svelte": "caution",
  "src/lib/cawco/HarnessBlock.svelte": "caution",
  "src/lib/cawco/MachineAuthStatus.svelte": "caution",
  "src/lib/cawco/RuleActivity.svelte": "caution",
  "src/lib/cawco/forgotten/ForgottenProjects.svelte": "caution",
  "src/lib/cawco/project/settings/SettingsSection.svelte": "caution",
  "src/lib/cawco/connect/RunningStep.svelte": "caution",
  "src/lib/cawco/tasks/BulkBar.svelte": "caution",
  "src/routes/(app)/config/subagents/+page.svelte": "caution",
  // Names a kind: New Session's chips' glyphs.
  "src/lib/cawco/spawn/LocationChip.svelte": "label-orange",
  "src/lib/cawco/spawn/LocationSection.svelte": "label-orange",
  "src/lib/cawco/spawn/NewSessionForm.svelte": "label-orange",
  "src/lib/cawco/spawn/ProjectChip.svelte": "label-orange",
  "src/lib/cawco/spawn/ToolChips.svelte": "label-orange",
};

/** Files whose hue classes name an identity: each takes its label. */
const IDENTITY = new Set([
  // A change's added and removed lines.
  "src/lib/components/features/DiffModal.svelte",
  "src/lib/cawco/graph/StagePane.svelte",
  "src/lib/cawco/graph/WholeCard.svelte",
  // New Session's machine chip's glyph, beside the orange kinds.
  "src/lib/cawco/spawn/MachinesChip.svelte",
  // A clip's kind on the motion graph's timeline, its wash the label's tint.
  "src/lib/cawco/graph/ClipBar.svelte",
  "src/lib/cawco/graph/MoveFace.svelte",
]);

/** The variables that say a state, by file; every other names an identity. */
const STATE_VARS: Record<string, string> = {
  "src/lib/cawco/RowFault.svelte": "danger",
  "src/lib/cawco/spawn/permission-look.ts": "caution",
};

const HUE_IN = /^(.*-)(red|orange|yellow|green|cyan|blue|purple)(\/\d+)?$/u;
const VAR = /var\(--color-(red|orange|yellow|green|cyan|blue|purple)\)/gu;

const tally = new Tally();
const edits = new Edits();

const roleOf = (file: string, hue: string): string | null => {
  if (IDENTITY.has(file)) {
    return `label-${hue}`;
  }
  if (hue === "orange") {
    return ORANGE[file] ?? null;
  }
  return STATE[hue] ?? null;
};

for (const file of dashboardFiles()) {
  const found = house.statusHues(modelOf(file)) as {
    start: number;
    end: number;
  }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  for (const { start, end } of found) {
    const token = text.slice(start, end);
    const v = VAR.exec(token);
    VAR.lastIndex = 0;
    if (v) {
      const to = `var(--color-${STATE_VARS[file] ?? `label-${v[1]}`})`;
      tally.count(token, to);
      edits.add(file, { start, end, text: to });
      continue;
    }
    const m = HUE_IN.exec(token);
    const role = m ? roleOf(file, m[2] ?? "") : null;
    if (!(m && role)) {
      tally.leave(`${file}:${lineAt(text, start)} ${token}`, "no role decided");
      continue;
    }
    // An identity's wash at a share is its label's tint role.
    const to =
      m[3] && role.startsWith("label-")
        ? `${m[1]}${role}-tint`
        : `${m[1]}${role}${m[3] ?? ""}`;
    tally.count(token, to);
    edits.add(file, { start, end, text: to });
  }
}

tally.print("hue-to-role");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
