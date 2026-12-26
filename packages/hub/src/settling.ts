import { commentAbroad } from "@cawco/core/words-with-files";
import { ElysiaStatus, problem } from "elysia";
import { PICKED_TAKEN_BACK, WITHDRAWN_RELEASED } from "./db/migration-names";
import { answered } from "./mcp-tool";
import type { AnyProblem } from "./refusal";
/**
 * Decision rules, at the hub (PRD §5.8, core decides.ts): each card a session
 * writes goes to the member the project's table names for its kind
 * (decides-file.ts), and the session hears where, one line per card
 * (`routed`).
 *
 * - **You**: the card waits on the person.
 * - **The agent** (`asker`): the writer settles it itself.
 * - **Caw**: a `decision` trigger on the page's cards (triggers.ts): the
 *   session already on them, else a fresh one, settles it; never the
 *   project's conversation.
 * - **An agent member** (the Advisor, Common practice, one he added): its
 *   cards in one project settle in one session. A live session of it for
 *   the project whose cache is warm is handed the new cards (the handoff
 *   path, delegation-actions.ts); otherwise one run of its delegate type
 *   starts under the writer (work-items.ts `start`, `lands: none`) with
 *   every card waiting on it there.
 * - **A member that can't be reached** (a person or channel before a
 *   connection carries the question, an agent whose harness is on no online
 *   machine, Caw while he isn't leading the project): the card comes to the
 *   person, its ledger row signed with the reason, and the writer is told.
 *
 * Every card the hub sends somewhere has its row in `card_settlings`, the
 * ledger the decision surface reads. Who may `settle` a card (`settler`):
 * the writer for the asker, the session the trigger reached for Caw, the
 * member's session in the ledger for an agent member; no one for the
 * person. The pick itself is written by artifacts/service.ts `settle`.
 *
 * His own pick takes a card back from its member (`personWrote`): one the
 * member settled that he picked otherwise, and one still waiting on it that
 * he picked first. Its row leaves the member's open cards, and its record
 * counts as decided only what the member settled itself.
 *
 * A card withdrawn (`question_close`) asks no one: its member's row is let
 * go of, and the member stops (`withdrawn`): its run ends when no other
 * card waits on it, else it is told to leave that one. A pick that comes
 * after is refused (artifacts/service.ts `withdrawnRefusal`). A page
 * deleted withdraws every card on it the same way (`pageDeleted`), one
 * whose hand-off was still on its way as it was deleted included.
 */

import type { ChoiceEntry } from "@cawco/core/choices";
import {
  type AgentMember,
  BUILT_IN,
  type FleetDecides,
  kindName,
  kindOf,
  type Member,
  memberOf,
  type RouteState,
} from "@cawco/core/decides";
import { type DecisionCard, pickMade } from "@cawco/core/decisions";
import type { DelegateType } from "@cawco/core/delegate-types";
import type { InstanceRow } from "@cawco/core/protocol";
import { decisionLink, sessionLink } from "@cawco/core/references";
import { unhandled } from "@cawco/core/unhandled";
import { decidesWords } from "@cawco/core/words/decides";
import { routeLine } from "@cawco/core/words/decides-lines";
import { noticeWords } from "@cawco/core/words/notices";
import type { ArtifactRow } from "./db/artifacts";
import { type CardSettlingRow, type DecidesDb, holds } from "./db/decides";
import { decidesTable } from "./decides-file";
import type { HandoffActions } from "./delegation-actions";
import { sessionLabel } from "./labels";
import type {
  CardsRouted,
  CardWithdrawal,
  Decided,
  PageCards,
  Settler,
  Signing,
} from "./settling-answers";
import { isPlaceCard } from "./setup";
import type { TriggerEvent } from "./trigger-event";
import type { Routed as TriggerRouted } from "./triggers";

import type { WorkItemRequest, WorkItems } from "./work-items";

/** What settling reads and starts through. */
export interface SettlingDeps {
  readonly db: DecidesDb;
  /** The fleet delegate type `name`. */
  readonly delegateType: (name: string) => DelegateType | undefined;
  /** Hands `message` to session `to` as `from` would: the one handoff path (delegation-actions.ts `handoff`), its words or why it did not go. */
  readonly handoff: (
    from: InstanceRow,
    to: string,
    message: string
  ) => ReturnType<HandoffActions["handoff"]>;
  /** A harness's name: "Claude Code". */
  readonly harnessName: (harness: string) => string;
  /** Whether a start of `harness` can run on a machine that is online now: installed there, and signed in where each account signs it in itself. */
  readonly harnessOnline: (harness: string) => boolean;
  /** A member answered with `hear: "each"`: one push (push.ts). */
  readonly heard: (decided: Decided) => void;
  readonly instance: (id: string) => InstanceRow | undefined;
  /** Whether work item `id` is still starting or running, or is about to run again: a message is on its way to its session. */
  readonly live: (workItemId: string) => boolean;
  /** A model's name on a harness: "Opus 5.5"; the id itself when no report names it. */
  readonly modelName: (harness: string, model: string) => string;
  /** Says `text` to session `id` as the hub's quiet note: its running or next turn reads it, and it starts none. `line` is what the person reads of it. */
  readonly note: (id: string, text: string, line: string) => void;
  /** The open cards of page `artifactId` among `cards`, as a brief reads them; undefined when the page is gone. */
  readonly pageCards: (
    artifactId: string,
    cards: readonly string[]
  ) => PageCards | undefined;
  /** Project `id`'s name, Caw's switch and runs-on. */
  readonly project: (id: string) =>
    | {
        /** The area it sits in; null: none. */
        areaId: string | null;
        cawHarness: string;
        cawModel: string | null;
        conversationInstanceId: string | null;
        eventsOn: boolean;
        name: string;
      }
    | undefined;
  /** He wrote on card `card` of `artifactId`, which a member settled: its push is over (push.ts `decidedSeen`). */
  readonly seen: (artifactId: string, card: string) => void;
  /** Files and spawns a work item (work-items.ts `start`): what dispatch starts an attempt through. */
  readonly start: (request: WorkItemRequest) => ReturnType<WorkItems["start"]>;
  /** Stops a member's run, session `id`, for `why`, as the hub (tree-stops.ts). */
  readonly stop: (id: string, why: string) => void;
  /** A trigger on the cards Caw settles, to the router (triggers.ts `route`): the session that took it, or why none did. */
  readonly trigger: (
    projectId: string,
    event: TriggerEvent
  ) => Promise<TriggerRouted>;
  /** Whether session `id` is live and its prompt cache warm (keep-alive.ts `provenCold`). */
  readonly warm: (id: string) => boolean;
}

/** Where a card's member stands, or why it can't be reached. */
/** Where a reached member's cards go: Caw's conversation on the page's project, or an agent's run. */
type Send =
  { projectId: string; to: "caw" } | { member: AgentMember; to: "agent" };

/** Whether a member can be reached, and if not why; `send` is where its cards go, null when they wait on the person or the asker. */
type Reach = { ok: true; send: Send | null } | { ok: false; reason: string };

/** A card routed: its member, and where its table came from. */
interface Routed {
  member: Member;
  where: "project" | "fleet";
}

/** A card with its route. */
interface CardRouted {
  card: DecisionCard;
  route: Routed;
}

/** One option of a card, as the member reads it. */
const optionLines = (card: DecisionCard): string[] =>
  card.options.map((option) =>
    [
      `- \`${option.id}\` ${option.label}${option.recommended ? " (recommended by the writer)" : ""}`,
      option.next && `Next: ${option.next}`,
      option.irreversible && "Can't be undone",
    ]
      .filter(Boolean)
      .join(". ")
  );

/** One card as a brief gives it: question, how to settle it, its kind, why, options. */
const cardLines = (
  fleet: FleetDecides,
  row: ArtifactRow,
  card: DecisionCard
): string => {
  const kind = kindOf(fleet, card.kind);
  return [
    `## ${card.question}`,
    `Settle with card: "${row.id}#${card.id}"`,
    kind ? `Kind: ${kind.name} (${kind.example}).` : "",
    card.why ? `The writer's why: ${card.why}` : "",
    "Options:",
    ...optionLines(card),
  ]
    .filter(Boolean)
    .join("\n");
};

/** A card's answer as a settler reads it: his pick, his own words on Other, or open. */
const pickWords = (card: DecisionCard, entry: ChoiceEntry | undefined) => {
  if (!(entry && pickMade(card, entry))) {
    return "open";
  }
  return entry.ownWords
    ? `answered in his own words: ${JSON.stringify(commentAbroad(entry.note ?? ""))}`
    : `picked ${entry.options.join(", ")}`;
};

/** A page's other cards, for context. */
const otherLines = (page: PageCards): string[] => {
  const others = page.all.filter((card) => !page.cards.includes(card));
  return others.length > 0
    ? [
        `## The page “${page.row.name}”'s other cards, for context\n${others
          .map(
            (card) =>
              `- ${card.question}: ${page.closes[card.id]?.as === "withdrawn" ? "withdrawn by its writer" : pickWords(card, page.state[card.id])}`
          )
          .join("\n")}`,
      ]
    : [];
};

/** How a member settles: its standing instructions, Common practice's web rule. */
const howLines = (member: Member, instructions: string | null): string =>
  [
    "## How",
    instructions ? `Your standing instructions: ${instructions}` : "",
    member.id === "practice"
      ? "Find what well-run projects and the tools' own docs do for each question, from current sources on the web, and pick the option that matches it."
      : "Read what each question needs (the code, the docs, the brief's facts) and pick the option that best serves the person's product.",
    `Call settle once per card: { card, option, why, sources }. why is one sentence naming the fact that decides it. sources are the links or repository paths it rests on${member.id === "practice" ? "; common practice names at least one https link" : ""}.`,
  ]
    .filter(Boolean)
    .join("\n");

/**
 * The brief a member settles from: who it is, the cards it settles on each
 * page (question, why, options with Gets, Costs and Builds), the pages'
 * other cards for context, and how it settles each.
 */
const briefOf = (
  fleet: FleetDecides,
  member: Member,
  instructions: string | null,
  asker: InstanceRow,
  pages: PageCards[],
  run: boolean
): string => {
  const count = pages.reduce((sum, page) => sum + page.cards.length, 0);
  const kinds = [
    ...new Set(
      pages.flatMap((page) =>
        page.cards.map((card) => kindName(fleet, card.kind))
      )
    ),
  ];
  return [
    `You are ${member.name} in Decision rules: you settle ${count === 1 ? "a decision card" : `${count} decision cards`} that ${sessionLink(asker.id, sessionLabel(asker).name)} and the project's other sessions wrote. Decision rules send ${kinds.join(" and ")} to you: you pick for the person, who can pick again later.`,
    ...pages.flatMap((page) => [
      ...page.cards.map((card) => cardLines(fleet, page.row, card)),
      ...otherLines(page),
    ]),
    [
      howLines(member, instructions),
      run
        ? "Change no file: your work lands nothing. Then call finish_item with each card's pick and why."
        : "Change no file. Then finish as you did before, with each card's pick and why.",
    ].join("\n"),
  ].join("\n\n");
};

/**
 * Whether the person's entry on `kept`'s card takes it from its member: on
 * a card the member settled, an entry no longer carrying its `settled` (he
 * picked otherwise, or cleared it); on a card still waiting on the member,
 * a pick of his own (core decisions.ts `pickMade`, no `settled`). A card
 * taken back already stays so.
 */
const takenBy = (kept: CardSettlingRow, page: PageCards): boolean => {
  if (kept.takenBackAt) {
    return false;
  }
  const entry = page.state[kept.card];
  if (entry?.settled) {
    return false;
  }
  return (
    kept.settledAt !== null ||
    pickMade(
      page.all.find((card) => card.id === kept.card),
      entry
    )
  );
};

/** Whether a ledger row stands for a member still on its card. */
const onIt = (deps: SettlingDeps, kept: CardSettlingRow | undefined) =>
  !!kept &&
  holds(kept) &&
  kept.instanceId !== null &&
  (kept.workItemId === null
    ? deps.warm(kept.instanceId)
    : deps.live(kept.workItemId));

export const createSettling = (deps: SettlingDeps) => {
  /** Card `card`'s member on page `row`, by the project's table, and the table's problems; the folder's refusal when the table does not read off it. */
  const routeOf = async (
    fleet: FleetDecides,
    row: ArtifactRow,
    card: DecisionCard
  ) => {
    const table = await decidesTable(
      {
        projectId: row.projectId,
        areaId: row.projectId
          ? (deps.project(row.projectId)?.areaId ?? null)
          : null,
      },
      fleet
    );
    if (table instanceof ElysiaStatus) {
      return table;
    }
    // Where a project's work runs is the person's, whatever kind it is filed under.
    const id =
      card.kind && !isPlaceCard(row, card.id)
        ? table.routes[card.kind]
        : undefined;
    const routed: Routed & { problems: string[] } = {
      member: (id && memberOf(fleet, id)) || BUILT_IN.you,
      where: row.projectId ? "project" : "fleet",
      problems: table.problems,
    };
    return routed;
  };

  /** Whether Caw can be reached for a card on project `projectId`'s page (null: none): only while he leads it. */
  const cawReach = (projectId: string | null): Reach => {
    if (!projectId) {
      return { ok: false, reason: decidesWords.noProject };
    }
    const project = deps.project(projectId);
    return project?.eventsOn
      ? { ok: true, send: { to: "caw", projectId } }
      : {
          ok: false,
          reason: decidesWords.notLeading(project?.name ?? projectId),
        };
  };

  /** Whether an agent member can run: its delegate type's harness is on a machine that is online. */
  const agentReach = (member: AgentMember): Reach => {
    const type = deps.delegateType(member.delegateType);
    if (!type) {
      return {
        ok: false,
        reason: decidesWords.cantRun(member.name, member.delegateType),
      };
    }
    return deps.harnessOnline(type.harness)
      ? { ok: true, send: { to: "agent", member } }
      : {
          ok: false,
          reason: decidesWords.cantRun(
            member.name,
            deps.harnessName(type.harness)
          ),
        };
  };

  /** Whether `member` can be reached for a card on project `projectId`'s page (null: none), and if not why. */
  const reach = (member: Member, projectId: string | null): Reach => {
    switch (member.type) {
      case "you":
      case "asker":
        return { ok: true, send: null };
      case "caw":
        return cawReach(projectId);
      case "person":
      case "channel":
        return { ok: false, reason: decidesWords.unreachable(member.name) };
      case "advisor":
      case "practice":
      case "agent":
        return member.delegateType === null
          ? { ok: false, reason: decidesWords.memberUnread(member.name) }
          : agentReach(member);
      default:
        return unhandled("member type", member);
    }
  };

  /** What a member runs on, as its signature says it. */
  const runsOf = (
    member: Member,
    settler: InstanceRow,
    projectId: string | null
  ): string | null => {
    if (member.type === "caw") {
      const project = projectId ? deps.project(projectId) : undefined;
      if (!project) {
        return null;
      }
      const runs = `${deps.harnessName(project.cawHarness)}${project.cawModel ? ` · ${deps.modelName(project.cawHarness, project.cawModel)}` : ""}`;
      return decidesWords.leads(runs, project.name);
    }
    if (member.type === "asker") {
      return `${deps.harnessName(settler.harness)}${settler.model ? ` · ${deps.modelName(settler.harness, settler.model)}` : ""}`;
    }
    const type = member.delegateType
      ? deps.delegateType(member.delegateType)
      : undefined;
    return type
      ? `${deps.harnessName(type.harness)} · ${deps.modelName(type.harness, type.model)}`
      : null;
  };

  /** The ledger row of `card` on `row` for `member`. */
  const rowOf = (
    row: ArtifactRow,
    card: DecisionCard,
    asker: InstanceRow,
    member: string,
    on: Pick<CardSettlingRow, "instanceId" | "workItemId" | "signed">
  ): CardSettlingRow => ({
    artifactId: row.id,
    card: card.id,
    route: member,
    askedBy: asker.id,
    createdAt: new Date(),
    kind: card.kind,
    settledAt: null,
    takenBackAt: null,
    withdrawnAt: null,
    ...on,
  });

  /**
   * The member that held `kept`'s card stops at its withdrawal: its live run
   * ends when no open card is left with it; one with other cards, or Caw's
   * session, is told to leave this one. Nothing for the session that
   * withdrew it itself, nor for a run that is over.
   */
  const stopMember = (
    kept: CardSettlingRow,
    withdrawal: Omit<CardWithdrawal, "at" | "by"> & { by: string | null }
  ): void => {
    const { instanceId, workItemId } = kept;
    if (
      instanceId === null ||
      instanceId === withdrawal.by ||
      kept.route === BUILT_IN.asker.id ||
      (workItemId !== null && !deps.live(workItemId))
    ) {
      return;
    }
    const others = deps.db
      .open()
      .some(
        (one) =>
          one.instanceId === instanceId &&
          (deps.pageCards(one.artifactId, [one.card])?.cards.length ?? 0) > 0
      );
    if (workItemId === null || others) {
      deps.note(
        instanceId,
        decidesWords.withdrawnLeave(withdrawal.question, withdrawal.why),
        noticeWords.askTold.withdrawn
      );
      return;
    }
    console.log(
      `[settling] ${kept.artifactId}#${kept.card} was withdrawn: ${kept.route}'s run ${workItemId} stops`
    );
    deps.stop(
      instanceId,
      decidesWords.withdrawnStop(withdrawal.question, withdrawal.why)
    );
  };

  /** Rows `kept` of page `title`, which is gone: no member has their cards any more, and each stops ({@link stopMember}). */
  const letGo = (
    kept: readonly CardSettlingRow[],
    title: string,
    by: string | null,
    questionOf: (card: string) => string
  ): void => {
    const held = kept.filter(holds);
    const at = new Date();
    for (const one of held) {
      deps.db.markWithdrawn(one.artifactId, one.card, at);
    }
    const told = new Set<string | null>();
    for (const one of held) {
      // One word to a session, however many of the page's cards it held.
      if (!told.has(one.instanceId)) {
        told.add(one.instanceId);
        stopMember(one, {
          by,
          question: held
            .filter((other) => other.instanceId === one.instanceId)
            .map((other) => questionOf(other.card))
            .join("”, “"),
          why: decidesWords.pageDeleted(title),
        });
      }
    }
  };

  /**
   * The ledger rows of cards of `pages` a member was just sent. A card
   * withdrawn, or a page deleted, while its member was being started had no
   * row yet to let go of, so each row's page is read again as it is written.
   */
  const putSent = (pages: PageCards[], rows: CardSettlingRow[]): void => {
    deps.db.putSettlings(rows);
    for (const sent of pages) {
      if (!deps.pageCards(sent.row.id, [])) {
        letGo(
          rows.filter((row) => row.artifactId === sent.row.id),
          sent.row.title,
          null,
          (card) => sent.all.find((one) => one.id === card)?.question ?? card
        );
      }
    }
    for (const row of rows) {
      const page = deps.pageCards(row.artifactId, []);
      const close = page?.closes[row.card];
      if (close?.as === "withdrawn") {
        deps.db.markWithdrawn(row.artifactId, row.card, new Date(close.at));
        stopMember(row, {
          by: close.by,
          question:
            page?.all.find((card) => card.id === row.card)?.question ??
            row.card,
          why: close.why,
        });
      }
    }
  };

  /** Caw's cards: one `decision` trigger on the page's cards (triggers.ts), for the session on them or a fresh one. */
  const toCaw = async (
    fleet: FleetDecides,
    asker: InstanceRow,
    page: PageCards,
    projectId: string
  ): Promise<RouteState> => {
    const link = decisionLink(
      page.row.id,
      page.cards[0]?.id ?? "",
      page.row.title
    );
    const told = await deps.trigger(projectId, {
      kind: "decision",
      thing: { kind: "card", id: page.row.id, name: `the cards of ${link}` },
      what: decidesWords.decisionTrigger(link),
      delta: briefOf(fleet, BUILT_IN.caw, null, asker, [page], false),
      who: sessionLink(asker.id, asker.title ?? asker.derivedTitle ?? asker.id),
    });
    if (told.to === "held" || told.to === "kept" || told.to === "lost") {
      return { state: "failed", why: told.why };
    }
    putSent(
      [page],
      page.cards.map((card) =>
        rowOf(page.row, card, asker, "caw", {
          instanceId: told.instanceId,
          workItemId: null,
          signed: null,
        })
      )
    );
    return { state: "running" };
  };

  /** The member's own session for `page`'s project: the newest in the ledger, while it is live and its cache warm. */
  const warmSession = (kept: CardSettlingRow[]): InstanceRow | undefined => {
    const session = kept[0]?.instanceId
      ? deps.instance(kept[0].instanceId)
      : undefined;
    return session && deps.warm(session.id) ? session : undefined;
  };

  /** `page`'s cards handed to `session`, the member's warm session, by its parent: the handoff path. */
  const handTo = async (
    fleet: FleetDecides,
    member: AgentMember,
    session: InstanceRow,
    asker: InstanceRow,
    page: PageCards
  ): Promise<RouteState | AnyProblem> => {
    const from =
      (session.parentInstanceId
        ? deps.instance(session.parentInstanceId)
        : undefined) ?? asker;
    const type = deps.delegateType(member.delegateType);
    const handed = await deps.handoff(
      from,
      session.id,
      briefOf(fleet, member, type?.description ?? null, asker, [page], false)
    );
    if (handed instanceof ElysiaStatus) {
      return handed;
    }
    putSent(
      [page],
      page.cards.map((card) =>
        rowOf(page.row, card, asker, member.id, {
          instanceId: session.id,
          workItemId: session.workItemId ?? null,
          signed: null,
        })
      )
    );
    console.log(
      `[settling] ${page.row.name}: ${page.cards.map((card) => card.id).join(", ")} handed to ${member.id}'s session ${session.id}`
    );
    return { state: "running" };
  };

  /** The other pages of the project whose cards still wait on the member, their run gone. */
  const stranded = (page: PageCards, kept: CardSettlingRow[]): PageCards[] => {
    const cards = new Map<string, string[]>();
    for (const one of kept) {
      if (one.artifactId !== page.row.id && holds(one) && !onIt(deps, one)) {
        cards.set(one.artifactId, [
          ...(cards.get(one.artifactId) ?? []),
          one.card,
        ]);
      }
    }
    return [...cards].flatMap(([artifactId, ids]) => {
      const read = deps.pageCards(artifactId, ids);
      return read && read.cards.length > 0 ? [read] : [];
    });
  };

  /** One run of the member's delegate type under `asker`, with every card of `page` and of `others`. */
  const startRun = async (
    fleet: FleetDecides,
    member: AgentMember,
    asker: InstanceRow,
    page: PageCards,
    others: PageCards[]
  ) => {
    const pages = [page, ...others];
    const type = deps.delegateType(member.delegateType);
    const title = `Settle: ${page.cards[0]?.question ?? page.row.title}`;
    const started = await deps.start({
      parentInstanceId: asker.id,
      prompt: briefOf(
        fleet,
        member,
        type?.description ?? null,
        asker,
        pages,
        true
      ),
      title,
      type: member.delegateType,
      lands: "none",
      settlesCards: true,
    });
    if (started instanceof ElysiaStatus) {
      return started;
    }
    const { instanceId } = started.item;
    if (!instanceId) {
      const unstarted: RouteState = {
        state: "failed",
        why: "the hub started no session for it.",
      };
      return unstarted;
    }
    putSent(
      pages,
      pages.flatMap((one) =>
        one.cards.map((card) =>
          rowOf(one.row, card, asker, member.id, {
            instanceId,
            workItemId: started.item.id,
            signed: null,
          })
        )
      )
    );
    console.log(
      `[settling] ${pages.map((one) => `${one.row.name}: ${one.cards.map((card) => card.id).join(", ")}`).join("; ")} to ${member.id} (${started.item.type ?? "default"}), item ${started.item.id} under ${asker.id}`
    );
    const running: RouteState = { state: "running" };
    return running;
  };

  /**
   * An agent member's cards: handed to its warm session for the project
   * when it has one, else one run of its type with every card waiting on
   * it there.
   */
  const toAgent = async (
    fleet: FleetDecides,
    member: AgentMember,
    asker: InstanceRow,
    page: PageCards
  ): Promise<RouteState> => {
    const kept = deps.db.onProject(member.id, page.row.projectId);
    const session = warmSession(kept);
    /** The member's cards went nowhere: the route fails in the words it got. */
    const notStarted = (said: string): RouteState => {
      console.warn(
        `[settling] ${page.row.name}: ${member.id} did not start: ${said}`
      );
      return { state: "failed", why: said.endsWith(".") ? said : `${said}.` };
    };
    try {
      const routed = session
        ? await handTo(fleet, member, session, asker, page)
        : await startRun(fleet, member, asker, page, stranded(page, kept));
      return answered(routed) ? routed : notStarted(routed.response.detail);
    } catch (error) {
      return notStarted(error instanceof Error ? error.message : String(error));
    }
  };

  /** `page`'s cards sent where `send` says; to no one once the page was deleted, as while its other cards were being sent. */
  const toMember = async (
    fleet: FleetDecides,
    send: Send,
    asker: InstanceRow,
    page: PageCards
  ): Promise<RouteState> => {
    if (!deps.pageCards(page.row.id, [])) {
      return {
        state: "failed",
        why: `${decidesWords.pageDeleted(page.row.title)}.`,
      };
    }
    return send.to === "caw"
      ? await toCaw(fleet, asker, page, send.projectId)
      : await toAgent(fleet, send.member, asker, page);
  };

  /**
   * Where card `card` goes now: settled here (`state`: the person's, the
   * writer's, a member already on it, or unreachable), with the ledger row
   * that records it when it changed; or `send`: where it goes to be settled.
   */
  const sort = (
    asker: InstanceRow,
    row: ArtifactRow,
    card: DecisionCard,
    member: Member
  ): { ledger?: CardSettlingRow; state: RouteState } | { send: Send } => {
    const reached = reach(member, row.projectId);
    const kept = deps.db.settling(row.id, card.id);
    if (!reached.ok) {
      return {
        state: { state: "unreachable", reason: reached.reason },
        ...(kept?.signed === reached.reason
          ? {}
          : {
              ledger: rowOf(row, card, asker, "you", {
                instanceId: null,
                workItemId: null,
                signed: reached.reason,
              }),
            }),
      };
    }
    if (reached.send === null) {
      // The person's card, or the asker's.
      if (member.type === "you") {
        return { state: { state: "you" } };
      }
      return {
        state: { state: "asker" },
        ...(kept?.route === "asker"
          ? {}
          : {
              ledger: rowOf(row, card, asker, "asker", {
                instanceId: asker.id,
                workItemId: null,
                signed: null,
              }),
            }),
      };
    }
    return kept?.route === member.id && onIt(deps, kept)
      ? { state: { state: "running" } }
      : { send: reached.send };
  };

  /** The refusal of `settler` unless it wrote the card: the asker's cards are its writer's. */
  const writerOnly = (settler: InstanceRow, row: ArtifactRow, name: string) => {
    if (settler.id === row.instanceId || settler.id === row.madeBy) {
      return;
    }
    const writerId = row.madeBy ?? row.instanceId;
    const writer = writerId ? deps.instance(writerId) : undefined;
    return problem(403, {
      code: "settle-asker-writer-only",
      detail: decidesWords.settleAsker(
        name,
        writer ? sessionLink(writer.id, sessionLabel(writer).name) : ""
      ),
    });
  };

  /** Whether `settler` is `member`'s session for the card: the ledger's, or Caw's conversation. */
  const mayRun = (
    settler: InstanceRow,
    row: ArtifactRow,
    member: Member,
    kept: CardSettlingRow | undefined
  ): boolean => {
    if (kept?.instanceId === settler.id && kept.route === member.id) {
      return true;
    }
    return (
      member.type === "caw" &&
      !!row.projectId &&
      deps.project(row.projectId)?.conversationInstanceId === settler.id
    );
  };

  /**
   * Each open card of `page` sorted ({@link sort}), each with its route in
   * `routes`, the ledger rows that changed written: the cards settled where
   * they stand, by id, and those to send, by member.
   */
  const sortAll = (
    asker: InstanceRow,
    page: PageCards,
    routes: CardRouted[]
  ): {
    sent: Map<string, { cards: DecisionCard[]; send: Send }>;
    states: Map<string, RouteState>;
  } => {
    const states = new Map<string, RouteState>();
    const sent = new Map<string, { cards: DecisionCard[]; send: Send }>();
    const ledger: CardSettlingRow[] = [];
    for (const {
      card,
      route: { member },
    } of routes) {
      // Picked, or taken or withdrawn by its writer: no one's to settle.
      if (page.closes[card.id] || pickMade(card, page.state[card.id])) {
        continue;
      }
      const sorted = sort(asker, page.row, card, member);
      if ("send" in sorted) {
        const going = sent.get(member.id);
        if (going) {
          going.cards.push(card);
        } else {
          sent.set(member.id, { send: sorted.send, cards: [card] });
        }
        continue;
      }
      if (sorted.ledger) {
        ledger.push(sorted.ledger);
      }
      states.set(card.id, sorted.state);
    }
    if (ledger.length > 0) {
      deps.db.putSettlings(ledger);
    }
    return { states, sent };
  };

  return {
    /**
     * The member of each of `cards` (those `asker` just wrote on page
     * `row`), by card id, as a line after its link; nothing when no card on
     * the page carries a kind. A card whose member can be reached and isn't
     * on it yet is sent to it; one whose member can't comes to the person,
     * signed with why.
     */
    routed: async (
      asker: InstanceRow,
      row: ArtifactRow,
      written: Omit<PageCards, "row">
    ): Promise<CardsRouted> => {
      const { all, cards } = written;
      const lines: Record<string, string> = {};
      if (!all.some((card) => card.kind !== null) || cards.length === 0) {
        return lines;
      }
      const fleet = deps.db.fleet();
      const routes: CardRouted[] = [];
      let problems: string[] = [];
      for (const card of cards) {
        const read = await routeOf(fleet, row, card);
        if (read instanceof ElysiaStatus) {
          return read;
        }
        routes.push({ card, route: read });
        ({ problems } = read);
      }
      const page = { ...written, row };
      const { states, sent } = sortAll(asker, page, routes);
      for (const { send, cards: handed } of sent.values()) {
        const one = { ...page, cards: handed };
        const went = await toMember(fleet, send, asker, one);
        for (const card of handed) {
          states.set(card.id, went);
        }
      }
      const said =
        problems.length > 0
          ? ` ${decidesWords.fileProblems(problems.join(" "))}`
          : "";
      return Object.fromEntries(
        routes.map(({ card, route: { member, where } }) => {
          const link = decisionLink(row.id, card.id, card.question);
          const now = states.get(card.id);
          return [
            card.id,
            now
              ? `${link}: ${routeLine(kindName(fleet, card.kind), member.name, where, now)}${said}`
              : `${link}: decided already.`,
          ];
        })
      );
    },

    /**
     * The member `settler` settles card `card` of page `row` for, and how
     * it signs; its 403 refusal, in one sentence, when it may not: a card
     * the person decides is his alone; the asker's is its writer's; Caw's
     * is the conversation's; an agent member's, its session's in the
     * ledger. A reading's card (`reading`, `meta.reading`) routed to no one
     * is its writer's, as the asker's is. The folder's refusal when the
     * table does not read off it.
     */
    settler: async (
      settler: InstanceRow,
      row: ArtifactRow,
      card: DecisionCard,
      reading: boolean
    ): Promise<Settler> => {
      const fleet = deps.db.fleet();
      const routed = await routeOf(fleet, row, card);
      if (routed instanceof ElysiaStatus) {
        return routed;
      }
      const { where } = routed;
      const member = reading ? BUILT_IN.asker : routed.member;
      const name = kindName(fleet, card.kind);
      const kept = deps.db.settling(row.id, card.id);
      const signed: Signing = {
        member,
        by: member.id,
        name: member.name,
        runs: runsOf(member, settler, row.projectId),
      };
      if (member.type === "you" || kept?.route === "you") {
        return problem(403, {
          code: "settle-yours-only",
          detail: decidesWords.settleYours(
            name,
            decidesWords.here(where === "project")
          ),
        });
      }
      if (member.type === "asker") {
        return writerOnly(settler, row, name) ?? signed;
      }
      if (mayRun(settler, row, member, kept)) {
        return signed;
      }
      return problem(403, {
        code: "settle-member-only",
        detail: decidesWords.settleMember(name, member.name),
      });
    },

    /** Card `card` of `row` was settled by `member`: the ledger stamps it, and he hears of it as the member says. */
    settled: (
      row: ArtifactRow,
      card: DecisionCard,
      member: Member,
      answer: { label: string; why: string }
    ): void => {
      deps.db.markSettled(row.id, card.id, new Date());
      if (member.hear === "each") {
        deps.heard({
          artifactId: row.id,
          card: card.id,
          member: member.name,
          page: row.name,
          projectId: row.projectId,
          question: card.question,
          label: answer.label,
          why: answer.why,
        });
      }
    },

    /** Card `card` of `artifactId` was withdrawn: its member has it no more, for good, and stops ({@link stopMember}). */
    withdrawn: (
      artifactId: string,
      card: string,
      { at, ...withdrawal }: CardWithdrawal
    ): void => {
      const kept = deps.db.settling(artifactId, card);
      deps.db.markWithdrawn(artifactId, card, at);
      if (kept && holds(kept)) {
        stopMember(kept, withdrawal);
      }
    },

    /** Page `page` was deleted, by session `by` (null: by no session): every card a member still held asks no one now ({@link letGo}). */
    pageDeleted: (page: PageCards, by: string | null): void =>
      letGo(
        deps.db.settlings(page.row.id),
        page.row.title,
        by,
        (card) => page.all.find((one) => one.id === card)?.question ?? card
      ),

    /**
     * The person wrote cards `keys` of page `artifactId`: the one way his
     * pick reaches the hub, every view's socket (the dashboard's, the phone
     * app's page) and a Send's carried writes alike (docs.ts `changed` by
     * `person`, artifacts/sync.ts `takeUpdate`). Each card a member holds
     * in the ledger is taken back from it ({@link takenBy}); a card it
     * settled, his write ends its push.
     */
    personWrote: (artifactId: string, keys: readonly string[]): void => {
      let page: PageCards | undefined;
      for (const key of keys) {
        const kept = deps.db.settling(artifactId, key);
        if (!kept || kept.route === BUILT_IN.you.id) {
          continue;
        }
        if (kept.settledAt) {
          deps.seen(artifactId, key);
        }
        page ??= deps.pageCards(artifactId, []);
        if (page && takenBy(kept, page)) {
          deps.db.markTakenBack(artifactId, key, new Date());
        }
      }
    },

    /**
     * Once, as the hub starts: each card a member still holds that he had
     * picked himself before {@link personWrote} took such picks back, read
     * from its page's state and taken back at his pick's time. Answers how
     * many, or null when it had run.
     */
    takeBackPickedOnce: (migrated: {
      dataMigrated: (name: string) => boolean;
      markDataMigrated: (name: string) => void;
    }): number | null => {
      if (migrated.dataMigrated(PICKED_TAKEN_BACK)) {
        return null;
      }
      const pages = new Map<string, PageCards | undefined>();
      let taken = 0;
      for (const kept of deps.db.open()) {
        if (!pages.has(kept.artifactId)) {
          pages.set(kept.artifactId, deps.pageCards(kept.artifactId, []));
        }
        const page = pages.get(kept.artifactId);
        const picked = page?.state[kept.card];
        if (page && picked && takenBy(kept, page)) {
          deps.db.markTakenBack(
            kept.artifactId,
            kept.card,
            new Date(picked.at)
          );
          taken += 1;
        }
      }
      migrated.markDataMigrated(PICKED_TAKEN_BACK);
      return taken;
    },

    /**
     * Once, as the hub starts: each card a member still holds that its
     * writer had withdrawn (`question_close`) before a withdrawal released
     * it, read from its page's closes and stamped at the withdrawal's time,
     * said with how many.
     */
    releaseWithdrawnOnce: (migrated: {
      dataMigrated: (name: string) => boolean;
      markDataMigrated: (name: string) => void;
    }): void => {
      if (migrated.dataMigrated(WITHDRAWN_RELEASED)) {
        return;
      }
      const pages = new Map<string, PageCards | undefined>();
      let released = 0;
      for (const kept of deps.db.open()) {
        if (!pages.has(kept.artifactId)) {
          pages.set(kept.artifactId, deps.pageCards(kept.artifactId, []));
        }
        const close = pages.get(kept.artifactId)?.closes[kept.card];
        if (close?.as === "withdrawn") {
          deps.db.markWithdrawn(kept.artifactId, kept.card, new Date(close.at));
          released += 1;
        }
      }
      migrated.markDataMigrated(WITHDRAWN_RELEASED);
      console.info(
        `[settling] ${released} withdrawn card(s) released from their member`
      );
    },
  };
};
