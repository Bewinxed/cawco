/**
 * Knowledge packs (Projects spec §5.1): operational presets for knowledge
 * work, each one delegate type a project takes into its `delegates/`
 * folder (hub knowledge-packs.ts). A pack is what its sessions load and
 * reach: the skills that steer the work (Office files through Paper's
 * packages, and the knowledge-verification gate), the connections it
 * calls by name, and the starter prompts the person sends it. There is no
 * persona text: the type's brief says what the work is and how it is
 * proven, never who the agent is.
 *
 * The words the person reads (each pack's name, line and starters) are in
 * words/knowledge-packs.ts.
 */

const KNOWLEDGE_PACK_IDS = ["pe", "legal", "close", "research"] as const;

export type KnowledgePackId = (typeof KNOWLEDGE_PACK_IDS)[number];

export interface KnowledgePack {
  /** The type's brief: what its sessions do and how the work is proven, routed on by a calling model. */
  brief: string;
  /** The connections its sessions may call, by name (a type file's `mcp:`); one the hub has no row for is passed over. */
  connectors: readonly string[];
  id: KnowledgePackId;
  /** The skills its sessions load before their brief. */
  skills: readonly string[];
  /** The delegate type it writes, `delegates/<typeName>.md`, named apart from any fleet type so it shadows none. */
  typeName: string;
}

/** Every pack's skills: Office files through Paper's packages, and the gate on every deliverable. */
const KNOWLEDGE_SKILLS = ["office-files", "knowledge-verification"] as const;

export const KNOWLEDGE_PACKS: readonly KnowledgePack[] = [
  {
    id: "pe",
    typeName: "knowledge-pe",
    skills: KNOWLEDGE_SKILLS,
    connectors: ["google-drive", "outlook", "slack", "granola"],
    brief:
      "Private equity deal and portfolio work: read data rooms, CIMs and management accounts; build deal screens, operating and LBO models in Excel, investment committee memos in Word and decks in PowerPoint. Cite every figure to its source file, page or cell, tie the model out with code, and run knowledge-verification before handing in.",
  },
  {
    id: "legal",
    typeName: "knowledge-legal",
    skills: KNOWLEDGE_SKILLS,
    connectors: ["google-drive", "gmail", "slack", "notion"],
    brief:
      "In-house legal work: redline agreements as tracked changes, review contracts against the playbook, keep contract registers in Excel and write matter summaries. Cite every point to its document and clause number, and run knowledge-verification before handing in.",
  },
  {
    id: "close",
    typeName: "knowledge-close",
    skills: KNOWLEDGE_SKILLS,
    connectors: ["quickbooks", "google-drive", "gmail", "slack"],
    brief:
      "Accounting and month-end close: bank and balance sheet reconciliations, flux analysis, accrual schedules and statement tie-outs in Excel. Tie every balance to the ledger with code, list every unreconciled item first, and run knowledge-verification before handing in.",
  },
  {
    id: "research",
    typeName: "knowledge-research",
    skills: KNOWLEDGE_SKILLS,
    connectors: ["google-drive", "notion", "slack", "granola"],
    brief:
      "Strategy and research work: market sizing, competitor profiles, interview synthesis, and strategy memos and decks. Cite every claim to its source page or file, tie every number to its workbook with code, and run knowledge-verification before handing in.",
  },
];

/** The pack `id` names; undefined for any other string. */
export const knowledgePackNamed = (id: string): KnowledgePack | undefined =>
  KNOWLEDGE_PACKS.find((pack) => pack.id === id);
