/**
 * What knowledge packs say (core knowledge-packs.ts, hub knowledge-packs.ts):
 * each pack's name, line and starter prompts, and the refusals of its
 * routes; and the refusals of repeating a finished session (hub routines.ts
 * `fromSession`). For the dashboard and the native app alike.
 *
 * Prose here is set with true apostrophes, en dashes for ranges and the
 * ellipsis character; file names, paths and identifiers stay as typed.
 */
import type { KnowledgePackId } from "../knowledge-packs";

/** One pack as the person reads it. */
export interface KnowledgePackWords {
  /** What it is for, in one line. */
  line: string;
  name: string;
  /** Asks the person can send as they are, each one real piece of work. */
  starters: readonly string[];
}

export const knowledgePacksWords = {
  packs: {
    pe: {
      name: "Private equity",
      line: "Deal screens, models, investment memos and portfolio reporting, every figure tied to its source.",
      starters: [
        "Read the CIM in the data room and write a one-page deal screen: the business, its market, three years of financials, and the five questions for management.",
        "Build an LBO model in Excel from the management case: sources and uses, the debt schedule, and returns at 4.5–6.5× exit multiples.",
        "Draft the investment committee memo from the model and the diligence notes, citing the source of every figure.",
        "Tie this month’s portfolio company reporting pack to its management accounts and list every difference over 1%.",
      ],
    },
    legal: {
      name: "In-house counsel",
      line: "Redlines, playbook reviews, contract registers and matter summaries, every point tied to its clause.",
      starters: [
        "Redline the counterparty’s NDA against our standard positions as tracked changes, with a cover note listing each deviation.",
        "Review the vendor MSA against our playbook and list each clause that departs from it, with the clause number and our fallback.",
        "Build a contract register in Excel from the signed agreements in the shared drive: parties, term, renewal date, notice period and governing law.",
        "Summarize the open litigation matters for the board: status, exposure range and the next dates.",
      ],
    },
    close: {
      name: "Accounting and close",
      line: "Reconciliations, flux analysis, accruals and statement tie-outs, every balance tied to the ledger.",
      starters: [
        "Reconcile each bank account to the general ledger for the month and list every unreconciled item.",
        "Build the month-end flux analysis: each P&L line that moved over 10% against last month or budget, with its driver.",
        "Prepare the accruals schedule from open purchase orders and unbilled invoices.",
        "Tie the trial balance to the draft financial statements and flag every difference.",
      ],
    },
    research: {
      name: "Strategy and research",
      line: "Market sizing, competitor profiles, interview synthesis and strategy decks, every claim tied to its source.",
      starters: [
        "Size the market for … from public sources, top-down and bottom-up, and reconcile the two.",
        "Profile the five closest competitors: offer, pricing, customers and funding, with a source for each claim.",
        "Turn the customer interview notes into themes, each with the quotes behind it.",
        "Build a 10–12 slide strategy deck from the research, its numbers tied to the workbook.",
      ],
    },
  } satisfies Record<KnowledgePackId, KnowledgePackWords>,

  /** A pack id the hub has no pack for. */
  noPack: (id: string): string => `There’s no knowledge pack “${id}”.`,
  /** A project the hub keeps no record of. */
  noProject: (id: string): string => `There’s no project ${id}.`,
  /** The commit that writes a pack’s delegate type into a project’s folder. */
  applied: (name: string): string => `Add the ${name} knowledge pack`,

  // Repeating a finished session: run it again, or make it a routine.
  /** Neither a schedule nor a run now was asked for. */
  repeatAsksNothing: "Give a schedule, ask for a run now, or both.",
  /** A schedule came without its time zone. */
  repeatNeedsZone: "A schedule needs its time zone.",
  /** No session has that id. */
  repeatNoSession: (id: string): string => `There’s no session ${id}.`,
  /** The session’s work belongs to another project. */
  repeatOtherProject: (title: string): string =>
    `“${title}” isn’t one of this project’s sessions.`,
  /** Nothing the session was asked could be read back. */
  repeatNoAsk: (title: string): string =>
    `Couldn’t read the first ask of “${title}”. Its machine may be offline; try again once it’s back.`,
  /** The session was a run of a routine, which a schedule change sets. */
  repeatIsRoutine: (name: string): string =>
    `This session was a run of the routine “${name}”. Change its schedule there.`,
} as const;
