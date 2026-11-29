/**
 * Knowledge packs (core knowledge-packs.ts) as the hub serves and applies
 * them. A pack applied to a project is one delegate type file written into
 * its folder's `delegates/` (project-delegate-types.ts reads it), one
 * commit by you; a project that already has a file of that name keeps its
 * own. Its connectors are named in the file whether or not the hub holds a
 * connection by that name yet: a type's session reaches only those that
 * exist (connections.ts), and each answer says which do.
 */
import {
  KNOWLEDGE_PACKS,
  type KnowledgePack,
  type KnowledgePackId,
  knowledgePackNamed,
} from "@cawco/core/knowledge-packs";
import {
  type KnowledgePackWords,
  knowledgePacksWords,
} from "@cawco/core/words/knowledge-packs";
import { Elysia, ElysiaStatus, problem } from "elysia";
import { BUNDLED_SKILLS } from "./bundled-skills";
import { typeFileProblem } from "./project-delegate-types";
import { changeFolderFiles, folderFileNames } from "./project-folder";

/**
 * A pack's type file, as `delegates/<typeName>.md` holds it: a preset and
 * its brief, no persona. `mcp` names the connections its sessions call:
 * the hub's own for each connector, or the connector's name where it has
 * none yet.
 */
const packTypeFile = (
  pack: KnowledgePack,
  mcp: readonly string[] = pack.connectors
): string => `---
harness: claude
model: claude-opus-5-5
effort: high
lands: none
skills: [${pack.skills.join(", ")}]
mcp: [${mcp.join(", ")}]
deny: [mcp__claude-in-chrome__*]
---
${pack.brief}
`;

const packPath = (pack: KnowledgePack): string =>
  `delegates/${pack.typeName}.md`;

// Every pack's file makes a type whole, and every skill it loads ships with
// CawCo, or the hub does not start.
for (const pack of KNOWLEDGE_PACKS) {
  const misfit = typeFileProblem(packPath(pack), packTypeFile(pack));
  if (misfit) {
    throw new Error(
      `knowledge-packs.ts: the ${pack.id} pack's type file does not read: ${misfit}`
    );
  }
  const unshipped = pack.skills.filter(
    (skill) => !(BUNDLED_SKILLS as readonly string[]).includes(skill)
  );
  if (unshipped.length > 0) {
    throw new Error(
      `knowledge-packs.ts: the ${pack.id} pack loads ${unshipped.join(", ")}, which CawCo does not ship (bundled-skills.ts).`
    );
  }
}

export interface KnowledgePackDeps {
  readonly projectExists: (id: string) => boolean;
  /**
   * The hub's connections a pack's connector names, by their names: each
   * whose name or service is the connector (`gmail-work`, service `gmail`),
   * each once, in a fixed order; none when the hub has none yet.
   */
  readonly resolveConnector: (connector: string) => string[];
}

/** A pack as the routes answer it: its words, what it loads, and which of its connectors exist. */
export interface KnowledgePackView {
  connectors: { connected: boolean; name: string }[];
  id: KnowledgePackId;
  line: string;
  name: string;
  skills: string[];
  starters: string[];
  /** The delegate type it writes. */
  type: string;
}

/** What applying a pack did: its file written, or the project's own kept. */
export interface KnowledgePackApplied {
  pack: KnowledgePackView;
  /** The type file, in the project's folder. */
  path: string;
  /** False: the project has a file of that name, kept as it is. */
  written: boolean;
}

const packView = (
  pack: KnowledgePack,
  resolveConnector: (connector: string) => string[]
): KnowledgePackView => {
  const words: KnowledgePackWords = knowledgePacksWords.packs[pack.id];
  return {
    id: pack.id,
    name: words.name,
    line: words.line,
    starters: [...words.starters],
    type: pack.typeName,
    skills: [...pack.skills],
    connectors: pack.connectors.map((name) => ({
      name,
      connected: resolveConnector(name).length > 0,
    })),
  };
};

/**
 * The connections `pack`'s type names: for each connector, the hub's own it
 * resolves to, else the connector's name until one is made; each once.
 */
const connectionsOf = (
  pack: KnowledgePack,
  deps: KnowledgePackDeps
): string[] => [
  ...new Set(
    pack.connectors.flatMap((connector) => {
      const resolved = deps.resolveConnector(connector);
      return resolved.length > 0 ? resolved : [connector];
    })
  ),
];

/**
 * Writes `pack`'s type into project `projectId`'s folder, unless a file of
 * its name is there: `written` says which.
 */
const applyPack = async (
  projectId: string,
  pack: KnowledgePack,
  deps: KnowledgePackDeps
) => {
  const path = packPath(pack);
  const answer = (written: boolean): KnowledgePackApplied => ({
    pack: packView(pack, deps.resolveConnector),
    path,
    written,
  });
  const names = await folderFileNames(projectId, "delegates");
  if (names instanceof ElysiaStatus) {
    return names;
  }
  if (names.includes(`${pack.typeName}.md`)) {
    return answer(false);
  }
  const committed = await changeFolderFiles(
    projectId,
    {
      writes: [
        { path, content: packTypeFile(pack, connectionsOf(pack, deps)) },
      ],
      deletes: [],
    },
    {
      message: knowledgePacksWords.applied(
        knowledgePacksWords.packs[pack.id].name
      ),
      // A file of its name placed meanwhile refuses the write: a project's own stays.
      exclusive: (name) => name === `${pack.typeName}.md`,
    }
  );
  if (committed instanceof ElysiaStatus) {
    return committed;
  }
  return answer(true);
};

/** `GET /api/knowledge-packs`, and applying one to a project. */
export const knowledgePackRoutes = (deps: KnowledgePackDeps) =>
  new Elysia()
    .get("/api/knowledge-packs", () => ({
      packs: KNOWLEDGE_PACKS.map((pack) =>
        packView(pack, deps.resolveConnector)
      ),
    }))
    .post("/api/projects/:id/knowledge-packs/:packId", ({ params }) => {
      if (!deps.projectExists(params.id)) {
        return problem(404, {
          code: "no-project",
          detail: knowledgePacksWords.noProject(params.id),
        });
      }
      const pack = knowledgePackNamed(params.packId);
      if (!pack) {
        return problem(404, {
          code: "no-knowledge-pack",
          detail: knowledgePacksWords.noPack(params.packId),
        });
      }
      return applyPack(params.id, pack, deps);
    });
