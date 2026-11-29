/**
 * The skills CawCo ships itself (Projects spec §5.4, D14), carried to every
 * machine by fleet sync. Their files live in `packages/hub/skills/` and, in
 * the standalone binary, among its embedded assets (`build-binary.ts`).
 *
 * - {@link BUNDLED_SKILLS} reach every session on every machine: `show`
 *   (what the person does with anything opened in their panel, before any
 *   kind's skill), `decision-page` (§5.8), `inline-block` (the block library
 *   an agent draws in its reply, tsk-330), the planning skills and the design skills,
 *   `design-explore` and `design-graph` among them: every agent's
 *   design graph is built by them, `choosing-preview-libraries` (the
 *   libraries and house look a preview draws with), `office-files` (how an
 *   agent edits a Word, Excel or PowerPoint file, tsk-587),
 *   `knowledge-verification` (the gate on a knowledge deliverable: citations,
 *   tie-outs in code, Office diffs, typography, exceptions first; the
 *   knowledge packs' types load it, core knowledge-packs.ts), and one skill per kind
 *   of trigger a project's sessions hear (trigger-event.ts `EVENT_SKILLS`).
 * - {@link TEMPLATE_SKILLS} are each project template's starter skills: bound
 *   to every project made from that template (`projects.template`) and
 *   placed at each of its checkouts and workspaces, as a project's own skills
 *   are (D15, project-placements.ts).
 *
 * An operator's own skill of the same name is theirs to keep: the fleet
 * payload sends theirs and leaves this one out.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { codeTheme } from "@cawco/core/code-theme";
import { hashFiles } from "@cawco/core/file-hash";
import type { FleetSkillPayload, SkillFile } from "@cawco/core/fleet";
import { runtimeTree, standalone } from "@cawco/core/runtime";
import { houseCss, themeVariablesCss } from "@cawco/core/theme-css";
import type { StagesTemplate } from "@cawco/core/views";

export const BUNDLED_SKILLS = [
  "show",
  "decision-page",
  "inline-block",
  "grill",
  "to-tasks",
  "triage",
  "screen",
  "restyle",
  "drift",
  "design-explore",
  "design-system",
  "design-graph",
  "choosing-preview-libraries",
  "office-files",
  "knowledge-verification",
  // One per kind of trigger a project's sessions hear, named in each
  // trigger's words (trigger-event.ts `EVENT_SKILLS`).
  "project-routine-run",
  "project-routine-report",
  "project-delegate-report",
  "project-attempt-judgement",
  "project-task-move",
  "project-inbound-event",
  "project-person-request",
  "project-task-input",
  "project-fleet-watch",
  "project-connection",
  "project-decision",
  "project-held-triggers",
  "project-setup",
  "project-view",
] as const;

/**
 * Each template's starter skills, by the work its stages run. A skill in
 * {@link BUNDLED_SKILLS} is never one too: it already reaches every
 * session, and a second, project-bound copy would list it twice.
 */
export const TEMPLATE_SKILLS: Record<StagesTemplate, readonly string[]> = {
  code: ["review-attempt"],
  launch: ["launch-plan"],
  seo: ["seo-brief"],
  brand: ["brand-extract"],
  // design-explore and design-system reach every session (BUNDLED_SKILLS).
  design: [],
  social: ["social-post"],
  outreach: ["outreach-message"],
};

const filesUnder = (root: string, dir = root): SkillFile[] =>
  readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return filesUnder(root, path);
      }
      return entry.isFile()
        ? [
            {
              path: relative(root, path).split("\\").join("/"),
              contentBase64: readFileSync(path).toString("base64"),
              executable: false,
            },
          ]
        : [];
    });

/**
 * Files a skill carries that are written when it is read, not kept in git:
 * the decision-page kit's tokens, generated from the dashboard's theme.css
 * (the one file the token values are written in), which its `mockup.mjs`
 * reads beside it on every machine the skill is synced to; and the
 * choosing-preview-libraries kit, the house look (tokens and libraries.css)
 * and the house code theme a design folder's page copies in.
 */
const generatedFiles = (name: string): SkillFile[] => {
  const file = (path: string, text: string): SkillFile => ({
    path,
    contentBase64: Buffer.from(text).toString("base64"),
    executable: false,
  });
  switch (name) {
    case "decision-page":
      return [file("kit/tokens.css", themeVariablesCss())];
    case "choosing-preview-libraries":
      return [
        file("kit/house.css", houseCss()),
        file("kit/code-theme.json", `${JSON.stringify(codeTheme, null, 2)}\n`),
      ];
    default:
      return [];
  }
};

/** Read once per process: the files change only with a new CawCo. */
const loaded = new Map<string, FleetSkillPayload>();

const skillNamed = (name: string): FleetSkillPayload => {
  let skill = loaded.get(name);
  if (!skill) {
    const root = standalone
      ? runtimeTree(`skills/${name}`)
      : fileURLToPath(new URL(`../skills/${name}`, import.meta.url));
    const files = [...filesUnder(root), ...generatedFiles(name)];
    skill = { name, hash: hashFiles(files), files };
    loaded.set(name, skill);
  }
  return skill;
};

/** A skill CawCo ships, its SKILL.md as words (template-types.ts reads which types it files). */
export const skillText = (name: string): string => {
  const file = skillNamed(name).files?.find((each) => each.path === "SKILL.md");
  return file ? Buffer.from(file.contentBase64, "base64").toString("utf8") : "";
};

/** The skills every machine gets. */
export const bundledSkills = (): FleetSkillPayload[] =>
  BUNDLED_SKILLS.map(skillNamed);

/** Each project's template starter skills, bound to that project. */
export const starterSkills = (
  projects: readonly { id: string; template: StagesTemplate | null }[]
): FleetSkillPayload[] =>
  projects.flatMap(({ id, template }) =>
    template
      ? TEMPLATE_SKILLS[template].map((name) => ({
          ...skillNamed(name),
          projectId: id,
          scope: "project" as const,
        }))
      : []
  );
