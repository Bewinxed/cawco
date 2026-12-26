import type { PictureCut, PictureTaken } from "@cawco/core/artifact-picture";
import type { CardQuestion } from "@cawco/core/ask-card";
import type { AskedQuestion } from "@cawco/core/asks";
import type { Member } from "@cawco/core/decides";
import type { DecisionCard } from "@cawco/core/decisions";
import type { AskedElement, ElementsFound } from "@cawco/core/element-asks";
import type { KeptStep } from "@cawco/core/plan";
import type { PreviewUnavailable } from "@cawco/core/preview/protocol";
import type { PreviewAddress } from "@cawco/core/preview/routes";
import type { AgentRow, InstanceRow } from "@cawco/core/protocol";
import type {
  DesignMap,
  DesignMoved,
  DesignOpened,
  DesignQuery,
  ServedPicture,
  ServeSpec,
  SheetWrite,
  StageOpened,
  StageRendered,
  StageState,
  StageWarm,
  StageWritten,
} from "@cawco/core/stage";
import type { BuiltSheets, MediaBuild } from "@cawco/core/stage-build";
import type { TuneAsk, TuneTraced } from "@cawco/core/stage-tune";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import type { problem } from "elysia";
import type {
  ArtifactRow,
  ArtifactsDb,
  SessionArtifact,
} from "../db/artifacts";
import type { PersonSaid, SaidRef } from "../db/sends";
import type { DecisionLinks, DecisionProblem } from "../decision-problems";
import type { ArtifactNamed } from "../decision-program";
import type { HubLifetimeShape } from "../lifetime";
import type { AwayProblem, SilentProblem } from "../machine-answers";
import type { StageRef } from "../machine-stages";
import type { PageBuilt, PageFolderProblem } from "../page-problems";
import type { Places } from "../places";
import type { Plans } from "../plans";
import type {
  ListenerProblem,
  OpenPassed,
  OpenStop,
  PreviewUnloaded,
} from "../preview-stops";
import type { Reach } from "../reach";
import type { ProblemsOf } from "../refusal";
import type {
  CardsRouted,
  CardWithdrawal,
  PageCards,
  Settler,
} from "../settling-answers";
import type { createSetupPicksApply, SentPage } from "../setup";
import type { BuildStanding, BuildView } from "../stage-builds";
import type { UnlandedOnFiles } from "../unlanded-work";
import type { StateAsk } from "./component";
import type { MachineFiles } from "./design-files";
import type { ArtifactDocs } from "./docs";
import type { NotesSaid } from "./notes-said";
import type {
  Browsed,
  CanvasScreen,
  DesignAsk,
  HandedReceiver,
  MarksDelivery,
  MarksOutcome,
  PageFrom,
  PageHearer,
  SendHeard,
  StageAt,
} from "./shapes";

/** A machine call of the hub's own wiring that no machine answered: away, or not in time. */
type Unanswered = AwayProblem | SilentProblem;

/** A stage's refusal (artifact-events.ts `onStage`): its workspace gone or on no machine, its machine away or late, or the stage's own no. */
type StageRefused =
  | ReturnType<
      typeof problem<409, { code: "stage-workspace-gone"; detail: string }>
    >
  | ReturnType<
      typeof problem<409, { code: "stage-workspace-unplaced"; detail: string }>
    >
  | Unanswered
  | ReturnType<typeof problem<502, { code: "stage-said-no"; detail: string }>>;

/** Why an artifact has no origin a browser of the session's own opens (preview-browse.ts `browsedOrigin`): no session holds it, no machine serves it, or its listener does not open. */
type OriginRefused =
  | ReturnType<typeof problem<404, { code: "browse-unheld"; detail: string }>>
  | ReturnType<typeof problem<409, { code: "browse-unserved"; detail: string }>>
  | ListenerProblem;

/** Why session `instance`'s own browser opens no artifact (preview-browse.ts `browseAt`): its origin refused, or no pass named. */
export type BrowseProblem =
  | OriginRefused
  | ReturnType<typeof problem<503, { code: "browse-unnamed"; detail: string }>>;

/**
 * One file of an artifact handed to another session (hub handed-inputs.ts):
 * its bytes, or, for a preview's pass, the bytes made for the session it is
 * handed to once that session stands, in the workspace it reads them in, or
 * why that session's browser opens nothing ({@link ArtifactServiceDeps.browse}).
 */
export interface HandedArtifactFile {
  bytes:
    Buffer | ((receiver: HandedReceiver) => Promise<Buffer | BrowseProblem>);
  name: string;
}

/** A question an artifact puts to the person, by its artifact and key (questions.ts), with its link. */
export interface ArtifactQuestion {
  artifactId: string;
  key: string;
  link: string;
}

/** What the artifacts read and say of the questions off the person's list while what they ask about is changed (changing.ts). */
interface ArtifactChanging {
  /** Puts artifact `id`'s questions off the list back on it, saying `since` first; false when none was off. */
  again: (id: string, since: string) => boolean;
  /**
   * The person's comments on artifact `id` reached session `by`: the
   * questions they are work on, its own (`own`) and `by`'s line's asks about
   * it, leave his list. `at`: when, ms epoch, no later than their stamps.
   */
  commented: (
    id: string,
    by: string,
    own: readonly ArtifactQuestion[],
    at: number
  ) => void;
  /** The keys of artifact `id`'s own questions off the list now. */
  keysOn: (id: string) => ReadonlySet<string>;
  /** Something a question off the list may end with moved: looked at soon. */
  moved: () => void;
  /** What session `to` is told, with the person's comments on artifact `id`, of the questions that leave his list as it has them; undefined when none does. */
  told: (
    id: string,
    to: string,
    own: readonly ArtifactQuestion[]
  ) => string | undefined;
}

export interface ArtifactServiceDeps {
  /** The notice ids the person acknowledged (hub notices.ts): Not now's among them. */
  acknowledged: () => readonly string[];
  /**
   * What decision page `name` drawn with `cards` does to its project's
   * links (decisions.ts `linksOf`): its `after`s naming no decision, and
   * its decisions other pages come after. Said to its writer. A project
   * the hub does not keep is refused.
   */
  afterLinks: (
    projectId: string,
    name: string,
    cards: DecisionCard[]
  ) => Promise<DecisionLinks>;
  /**
   * Who hears the person on `artifact`, which `writer` made: the one his
   * marks and the hub's own send of his answers go to (artifacts/taker.ts),
   * its writer while it takes input, else a trigger on it in its project
   * (triggers.ts); `nobody` when no one can, with why.
   */
  answersTo: (
    writer: InstanceRow | undefined,
    artifact: ArtifactRow
  ) => PageHearer | { nobody: string };
  /**
   * The session `maker`'s artifacts go to, unopened (artifact-events.ts
   * `artifactsTo`): the session it reports to; undefined when it keeps
   * its own.
   */
  artifactsTo: (maker: InstanceRow) => InstanceRow | undefined;
  /**
   * Where session `instance`'s own browser opens artifact `row`, which it
   * may read (`artifact_browse`, preview-browse.ts `browseAt`): its address, behind
   * a one-time entry and a pass of the session's own in host mode. `handed`:
   * a file of the session's inputs, which it opens whatever else it reads.
   */
  browse: (
    instance: InstanceRow,
    row: ArtifactRow,
    handed?: boolean
  ) => Browsed | BrowseProblem;
  /** Whether design graph `id`'s build held does for `view` as it is (stage-builds.ts `shows`); true for anything the hub builds nothing of. */
  buildShows: (id: string, view: BuildView) => boolean;
  /** How design graph `id` stands for `view` from its build, once that is known (stage-builds.ts `standing`): at once where the build held does, else after a build of it, and a read of the stories the view shows where it needs one. */
  buildStanding: (
    id: string,
    why: string,
    view?: BuildView
  ) => Promise<BuildStanding>;
  /** Design graph `id`'s first build made for an open of it to come, its workspace brought back for it (server.ts `builtForOpen`): settled once it is built or can't be. */
  builtForOpen: (id: string) => Promise<void>;
  /** What a decision page's media says of design graph `id`'s build (stage-builds.ts `media`); none for anything the hub builds nothing of. */
  builtMedia: (id: string) => MediaBuild | undefined;
  /** What the stylesheets of design graph `id`'s build do to one another's drawings (stage-builds.ts `sheets`); none where no build that says it is held. */
  builtSheets: (id: string) => BuiltSheets | undefined;
  /** The questions off the person's list while what they ask about is changed. */
  changing: ArtifactChanging;
  /** Closes session `instanceId`'s panel: it shows nothing, and every view of it hears so. */
  close: (instanceId: string) => void;
  /**
   * Whether a session is cold now: no turn under way and its prompt cache
   * expired, the test by which `handoff` refuses to hand it work without
   * asking (keep-alive.ts `provenCold`). What it left in its project is
   * then its project's to take up (`leftFor` below).
   */
  cold: (instance: InstanceRow) => boolean;
  db: ArtifactsDb;
  /**
   * Decision rules (settling.ts): each card a session just wrote, sent to its
   * member by the project's table and said back as a line after its link;
   * the member a session settles a card for, and how it signs, refused in
   * words when it may not; and a settled card's ledger stamp and push.
   */
  decides: {
    /** `page`: the cards just written among all the page's, with its picks and the agent's closes by card id. */
    routed: (
      asker: InstanceRow,
      row: ArtifactRow,
      page: Omit<PageCards, "row">
    ) => Promise<CardsRouted>;
    settled: (
      row: ArtifactRow,
      card: DecisionCard,
      member: Member,
      answer: { label: string; why: string }
    ) => void;
    /** `reading`: the page is its maker's own reading (`meta.reading`), whose cards are its writer's. */
    settler: (
      settler: InstanceRow,
      row: ArtifactRow,
      card: DecisionCard,
      reading: boolean
    ) => Promise<Settler>;
    /** A pick recorded on `card` from the person's own words: his, so the member it went to has it no more (settling.ts `personWrote`). */
    cited: (row: ArtifactRow, card: DecisionCard) => void;
    /** Card `card` of `artifactId` withdrawn: the member it went to has it no more and stops (settling.ts `withdrawn`). */
    withdrawn: (
      artifactId: string,
      card: string,
      withdrawal: CardWithdrawal
    ) => void;
    /** Page `page` was deleted, by session `by` when one did it: every card a member still held is withdrawn (settling.ts `pageDeleted`). */
    pageDeleted: (page: PageCards, by: string | null) => void;
    /** The pages whose cards the hub routed and that are deleted since, by id. */
    gonePages: () => string[];
    /** The cards of page `artifactId` the hub sent to a member other than the person (the ledger's, settling.ts): theirs to settle, never parked in the person's composer. */
    routedOff: (artifactId: string) => ReadonlySet<string>;
  };
  /** The person deleted a comment of artifact `id` while it waited for `instanceId`'s machine: taken back; the comments that waited beside it and stand, owed again (away-sends.ts `deleted`). */
  deletedWaiting: (
    instanceId: string,
    id: string,
    standing: ReadonlySet<string>
  ) => string[];
  /**
   * Delivers the person's marks on `artifact` to `instance`, the session
   * that holds it, waking it as their own words do; a trigger on the
   * artifact (triggers.ts) when that session takes no input any more, or
   * the hub keeps it no more (`instance` undefined)
   * (server.ts `deliverMarks`). A sheet's compile errors alone go to the
   * session that made it, else to `instance` told whose sheet it is
   * (artifact-events.ts `stageErrors`).
   */
  deliverMarks: (
    instance: InstanceRow | undefined,
    artifact: ArtifactRow,
    delivery: MarksDelivery
  ) => Promise<MarksOutcome>;
  /**
   * Design tree `tree`'s stage on the hub's machine (agent stage.ts
   * `ensureDesign`), over its folder under the artifacts root, started or
   * woken there, its pages `files` compiled on it and waited on: its port,
   * root and state with the machine; refused saying why it can't run.
   */
  design: (
    tree: string,
    files: string[],
    /** What the write before it moved, told the stage's Vite (core `DesignMoved`). */
    moved?: DesignMoved
  ) => Promise<{ machineId: string; opened: DesignOpened } | StageRefused>;
  docs: ArtifactDocs;
  /**
   * Design tree `tree` let go on the hub's machine (agent stage.ts
   * `unpin`): its stage and boundary stopped, its records there dropped.
   * Sent and not waited on: its folder goes with its artifact.
   */
  dropDesign: (tree: string) => void;
  /**
   * Page `name`'s source taken out of project `projectId`'s folder
   * (hub kept-blocks.ts `pageSourcePaths`: `decisions/<name>/page.oui` or its
   * built `index.html`, or a block's `artifacts/<name>/page.oui`) in one commit by
   * `instance`: a project's page lives as long as it. Why not, when the
   * folder refuses.
   */
  dropPage: (
    instance: InstanceRow,
    projectId: string,
    name: string
  ) => Promise<PageFolderProblem | undefined>;
  /**
   * Records an agent's questions on elements of an artifact's screen
   * (`artifact_ask`, the question's `on`) as its session's question for
   * the person alone (hub asks.ts `question`): its id, and what the agent
   * reads of it. Throws, in a sentence, when it can't be asked.
   */
  elementQuestion: (
    asker: InstanceRow,
    asked: AskedQuestion
  ) => { id: string; words: string };
  /** Whether a session has ended or takes no input now (artifacts/taker.ts `takesNoInput`), so its marks are a trigger on the artifact. */
  ended: (instance: InstanceRow) => boolean;
  /**
   * Design graph `id`'s build for the views that only show it made current
   * (stage-builds.ts `ensure`), let go: asked of its machine, its files
   * pulled, the pages showing it told once it moved.
   */
  ensureBuild: (id: string, why: string) => void;
  /**
   * Each of `elements` looked for on preview or page `artifact` as the
   * person's panel draws it, for `artifact_ask` (server.ts, agent
   * artifact-picture.ts `findInArtifact`): where each stands, or the
   * elements whose words read its text where it is not found. Null when
   * the artifact's current page can't answer (no daemon on the hub's
   * machine, the page didn't open): the question is asked unchecked.
   */
  findOn: (
    instance: InstanceRow,
    artifact: ArtifactRow,
    elements: AskedElement[],
    signal: AbortSignal
  ) => Promise<ElementsFound | null>;
  /**
   * Whether a session's asks are over for good (Needs you's rule 4): it
   * finished, its workspace was archived or moved on, its conversation is
   * gone, or nothing can give it a turn again. A machine away is not.
   */
  finished: (instance: InstanceRow) => boolean;
  /**
   * Every file of folder `dir` as `reader` reads it (design-files.ts
   * `FolderReader`), admitted as a delegate's inputs are (agent inputs.ts:
   * a workspace's session hands only what it reads, never what every
   * boundary hides) and read whole within its limits, each by its path from
   * `dir`; refused in the machine's words.
   */
  folderFiles: MachineFiles["folder"];
  /** Whether a dashboard (or the app) follows the session's stream now: one shows it. */
  followed: (instanceId: string) => boolean;
  /**
   * Tells `parent` once that its delegate `maker` handed it `artifact`, not
   * opened, or changed it while its panel shows it, the change held as
   * `next` (core `artifactHandedNotice`), on the channel the person's picks
   * take (artifact-events.ts `handArtifactUp`).
   */
  handedUp: (
    parent: InstanceRow,
    maker: InstanceRow,
    artifact: ArtifactRow,
    next?: ArtifactRow
  ) => void;
  /** The machine the hub runs on; undefined before it is read. */
  hubMachine: () => string | undefined;
  instance: (id: string) => InstanceRow | undefined;
  /** The rows of `ids` the hub holds, in one read. */
  instances: (ids: string[]) => InstanceRow[];
  /**
   * Whether the session's work item ended (done, failed or cancelled),
   * whatever its workspace's state: the sessions up its delegation tree may
   * then delete what it wrote ({@link Artifacts.remove}). False for a session
   * with no item, and while its item is live (a reopened one included).
   */
  itemEnded: (instance: InstanceRow) => boolean;
  /**
   * Whether the session runs a work item that is live: its own asks rest
   * on the person until answered or the item ends, so a turn's end never
   * moves it on from them (needs.ts rule 2, work-items.ts `onAnswer`).
   */
  itemLive: (instance: InstanceRow) => boolean;
  /**
   * Page `name`'s source kept in `instance`'s project folder (a decision
   * page's at `decisions/<name>/`, a block's at `artifacts/<name>/`): once
   * every design it shows is built, a held next version's once its parent
   * opens it. Why not, when the folder refuses.
   */
  keepPage: (
    instance: InstanceRow,
    name: string,
    page: { html: string; program?: string }
  ) => Promise<PageFolderProblem | undefined>;
  /**
   * Picture `png` (base64) kept at `path` in session `instance`'s workspace
   * (`artifact_read`'s `save`), written by its machine (core
   * `CONTROL_WORKSPACE_SAVE`). The path written, or the refusal saying why
   * it wasn't.
   */
  keepPicture: (
    instance: InstanceRow,
    path: string,
    png: string
  ) => Promise<
    | string
    | ReturnType<
        typeof problem<
          409,
          { code: "picture-save-no-workspace"; detail: string }
        >
      >
    | AwayProblem
    | SilentProblem
    | ReturnType<
        typeof problem<502, { code: "picture-save-failed"; detail: string }>
      >
    | ReturnType<
        typeof problem<400, { code: "picture-save-refused"; detail: string }>
      >
  >;
  /** Machine `machineId` told the pins whose files the hub has yet to move in (folder-move.ts): it lets go of every other one (agent stage.ts `keepPins`). Never throws. */
  keepPins: (machineId: string, pins: string[]) => void;
  /**
   * The projects session `instance` reads every page of: the conversation
   * of (their Caw), and those it is a fresh session in (triggers.ts), which
   * answers an ended writer's marks in their pins' threads (Projects spec
   * §5.8, decisions.ts).
   */
  ledProjects: (instance: InstanceRow) => string[];
  /** The hub's lifetime: the marks' delivery and the shown acks' keep run on it. */
  lifetime: HubLifetimeShape;
  /**
   * `instance`'s line (delegation-tree.ts `lineSessions`): itself, the
   * sessions above it and those under it. Each reads and writes the
   * others' artifacts of its project, their own readings aside (access.ts
   * `sharesWith`).
   */
  line: (instance: InstanceRow) => Set<string>;
  /**
   * The session's panel is listed: the browser it uses gets its artifact
   * there, made the first time (browsers.ts `listed`).
   */
  listing: (instance: InstanceRow) => void;
  /** What design graph `id`'s media say of its build now, made current behind it (stage-builds.ts `looked`): a reply's block looks at it as an open page is looked at. */
  lookBuild: (id: string, why: string) => MediaBuild | undefined;
  /** The person looked at artifact `id` (a view's word that it had it on screen): its push is over. */
  looked: (id: string) => void;
  /** Machine `machineId`'s home folder, as its daemon reported at register; null until one that says so has. */
  machineHome: (machineId: string) => string | null;
  /** The machines the hub knows. */
  machines: () => Pick<AgentRow, "machineId" | "hostname">[];
  /**
   * Something an artifact's Needs-you item is read from moved (its row, its
   * ask, the person's look): the lane is read again and every screen told.
   */
  needsMoved: () => void;
  /**
   * Publishes `artifact` to session `panel`'s panel (its own session's
   * unless named: another session of its delegation tree shows it in its
   * own) at a fresh revision (the open frame every view of that session
   * hears); why not, when its server could not be started. Whether a view
   * put it on screen is that view's word ({@link Artifacts.shown}). With
   * `again`, an update's re-show of what the panel shows: the same show at
   * a new revision, so a tab that closed it stays closed.
   */
  open: (
    artifact: ArtifactRow,
    panel?: string | null,
    again?: boolean
  ) => Promise<
    | { ok: true; revision: string }
    | { error: string; ok: false; stop: OpenPassed | OpenStop }
  >;
  /** The workspace a session runs in, by id; undefined outside one. */
  ownWorkspace: (instance: InstanceRow) => string | undefined;
  /**
   * A page's HTML built as the decision-page skill builds one: from inline
   * `html`, from `dir`'s page.html on the session's machine, or (neither) from
   * `decisions/<name>/page.html` in the session's project folder. Nothing is
   * written: {@link ArtifactServiceDeps.keepPage} keeps it there.
   */
  page: (
    instance: InstanceRow,
    name: string,
    from: PageFrom,
    /** The artifact a program's Canvas or Preview names, whole (`whole`). */
    artifact: ArtifactNamed
  ) => Promise<PageBuilt>;
  /** The messages the person sent that a ref may name, likeliest first (db sends.ts `personSaidBy`). */
  personSaidBy: (ref: SaidRef) => PersonSaid[];
  /**
   * Preview or page `artifact` drawn as the person's panel draws it, for
   * session `instance`'s `artifact_read` with `png` (server.ts, agent
   * artifact-picture.ts): on its own preview origin in the Chromium of the
   * hub's machine, `width` CSS px wide, at its state's `link` when one is
   * named, a sleeping server woken first. Its picture, base64 PNG, with how much
   * of it was drawn when the page ran past the limit, or the refusal saying why it can't be drawn.
   */
  picture: (
    instance: InstanceRow,
    artifact: ArtifactRow,
    drawn: {
      link?: string;
      /** The host's theme it is greeted in and the scheme the browser prefers; light when absent. */
      scheme?: "light" | "dark";
      /** Its first screen alone, as a thumbnail shows it. */
      screen?: boolean;
      width: number;
    },
    /** Its asker's: the draw is let go where it runs once it aborts. */
    signal: AbortSignal
  ) => Promise<
    | { png: string; cut?: PictureCut }
    | OriginRefused
    | AwayProblem
    | SilentProblem
    | ReturnType<typeof problem<502, { code: "picture-none"; detail: string }>>
  >;
  /**
   * The thread of a pin whose agent's reply carries question `askId` moved:
   * the person's reply after it answers it in his words, his resolve
   * dismisses it, the agent's resolve withdraws it (hub asks.ts
   * `pinAnswered`). Nothing for a question no longer open.
   */
  pinAnswered: (
    askId: string,
    by: { reply: string } | { resolved: "person" | "agent" }
  ) => void;
  /**
   * Records the question an agent's reply on a pin carries
   * (`comment_reply`'s `question`) as its session's question for the person
   * (hub asks.ts `question`), standing on that pin: its id, and what the
   * agent reads of it. Throws, in a sentence, when it can't be asked.
   */
  pinQuestion: (
    asker: InstanceRow,
    asked: AskedQuestion
  ) => { id: string; words: string };
  /**
   * The place a port preview of session `instance`, in no workspace, is
   * staged from, and its server's folder in it: from `folder`, the app's
   * folder on its machine (artifact-events.ts `placeFor`).
   */
  placeFor: (
    instance: InstanceRow,
    folder: string | undefined
  ) => Promise<
    | { cwd: string; place: WorkspaceRef }
    | Unanswered
    | ReturnType<
        typeof problem<400, { code: "artifact-preview-folder"; detail: string }>
      >
  >;
  /**
   * The tree a create's `at` names (places.ts): a place's stage, its
   * server's folder and its files' folder are found from it, when the
   * caller reaches it; and a session's own, which a view's marks are said
   * against.
   */
  places: Pick<Places, "reachedPlace" | "sessionPlace">;
  /**
   * The folder tree `at` stands for now, with its machine, a retired
   * workspace brought back first (artifact-events.ts `placeWhere`): where a
   * read of its files goes, inside a clone's boundary when `bound`.
   */
  placeWhere: (
    at: StageAt
  ) => Promise<
    { bound: boolean; machineId: string; root: WorkspaceRef } | StageRefused
  >;
  /**
   * Session `instanceId`'s preview origin (preview.ts `address`), its listener started
   * when it has none; refused when every port is taken.
   */
  previewAddress: (instanceId: string) => PreviewAddress | ListenerProblem;
  /** Whether artifacts `ids` can be shown moved (their files kept or lost): every surface showing them is told again (server.ts `previewsMoved`). */
  previewsMoved: (ids: readonly string[]) => void;
  /**
   * A session closed one of artifact `artifactId`'s questions to the person
   * (taken or withdrawn): every screen listing a session's questions reads
   * them again (core `QuestionsMovedFrame`).
   */
  questionsMoved: (artifactId: string) => void;
  /** Why what `questions` show can't be read, in a sentence their asker reads (ask-shown.ts `unread`); undefined when they may be asked. */
  questionUnread: (
    asker: InstanceRow,
    questions: readonly CardQuestion[]
  ) => Promise<string | undefined>;
  /** Who may reach what another session works on (reach.ts). */
  reach: Pick<Reach, "above" | "grantedTo" | "left" | "reaches">;
  /**
   * A preview no panel shows, loaded once on its own origin as a pane's
   * load would be (its machine's listener started for what its row names
   * now: hub preview-service.ts): null when nothing stands in its way (a
   * page its server is still making among that), else the hop that failed
   * and the machine's words for it, or `error` and the page's status and
   * first error line when it answered an error status (4xx, 5xx). A
   * preview handed to a parent is checked
   * so before it reaches them.
   */
  reachable: (row: ArtifactRow) => Promise<PreviewUnloaded | null>;
  /**
   * Every view of session `instanceId`'s panel hears its artifacts again on
   * the frame it follows (the panel's open frame, unchanged otherwise); none
   * when the panel shows nothing.
   */
  relist: (instanceId: string) => void;
  /** Design graph `row`'s build let go as it is deleted (stage-builds.ts `remove`): on the hub at once, on its machine once that answers. */
  removeBuild: (row: ArtifactRow) => void;
  /** An artifact is gone: every tab following it closes as gone, whether or not a session's panel showed it (artifact-session.ts). */
  removed: () => void;
  /** Where artifacts' files are kept: a page's `<root>/<id>/index.html`, a canvas's `<root>/<id>/picture.png`. */
  root: string;
  /**
   * Canvas `artifact`'s host page opened in the Chromium of the hub's own
   * machine (agent canvas-screen.ts), told it is that canvas, its doc at
   * `sync`, where it joins the doc as a screen: what holds it on through a
   * write, and what lets it go; refused saying why when none can open.
   */
  screen: (
    artifact: SessionArtifact,
    sync: string
  ) => Promise<
    | CanvasScreen
    | AwayProblem
    | SilentProblem
    | ReturnType<
        typeof problem<
          502,
          { code: "artifact-screen-unopened"; detail: string }
        >
      >
    | ListenerProblem
  >;
  /**
   * What a send applies before the session hears it: a project's decision
   * page decided (decisions.ts `decide`), or a setup page's picks applied
   * (setup.ts `createSetupPicksApply`) from the page as it stands
   * ({@link SentPage}); the problem of a record that cannot be written or a
   * pick that cannot be applied is answered and nothing is sent.
   */
  sending: (
    to: PageHearer,
    artifact: ArtifactRow,
    page: SentPage
  ) => Promise<
    | DecisionProblem
    | ProblemsOf<ReturnType<ReturnType<typeof createSetupPicksApply>>>
    | undefined
  >;
  /**
   * A preview's server (agent stage.ts `ensureServed`), started or woken in
   * the workspace or place `at` names, on its machine (artifact-events.ts
   * `onStage`), and waited on until its port answers: its state, or the
   * refusal saying why it didn't start. A decision page's Previews of it
   * wake it as the page goes out, unwaited (`warmPreviews`).
   */
  serve: (at: StageAt, serve: ServeSpec) => Promise<StageState | StageRefused>;
  /**
   * A served preview's page as its author has it now, for its author's
   * `artifact_read` with `png`: the server its row names, started by
   * CawCo as `artifact_create` starts it, drawn in that machine's own
   * Chromium (agent stage.ts `drawServed`). Refused saying why it can't.
   */
  servedPicture: (
    at: StageAt,
    ask: ServedPicture,
    /** Its asker's: the draw is let go where it runs once it aborts. */
    signal: AbortSignal
  ) => Promise<PictureTaken | StageRefused>;
  /** Whether project `projectId` is set up (tasks.ts `isSetUp`): where its setup page lands (core `setupLanding`). */
  setUp: (projectId: string) => boolean;
  /** The artifact a session's panel shows now, if any. */
  showing: (instanceId: string) => string | undefined;
  /**
   * Tells `to` the person sent their picks on `artifact`: its session,
   * which reads them from `since` with `artifact_read` (core
   * `artifactResponsesNotice`), one it has not read yet for the same
   * artifact superseded, not added to, so it hears once, from the earliest
   * `since` it was not told of, with what they wrote on it since then
   * (`notes`); or a trigger on the page (triggers.ts), in
   * `to`'s words. Answers the session that heard it, or why its project
   * holds it; the problem of one no session took.
   */
  signal: (
    to: PageHearer,
    artifact: ArtifactRow,
    responses: { notes: (since: number) => NotesSaid; since: number }
  ) => Promise<
    | SendHeard
    | ReturnType<typeof problem<409, { code: "page-unheard"; detail: string }>>
  >;
  /**
   * The stage story file `file` runs on in a workspace (agent stage.ts
   * `ensureStage`), started or woken there and waited on: its port, root and
   * state, the sheet's stories, with the workspace and its machine; refused
   * saying why it can't run, and, `opening` a
   * canvas, naming a states file that isn't written. A decision page's
   * Previews of sheets start or wake theirs as the page goes out, unwaited
   * ({@link ArtifactServiceDeps.warmStage}).
   */
  stage: (
    at: StageAt,
    file: string,
    files?: string[],
    opening?: boolean
  ) => Promise<
    { machineId: string; opened: StageOpened; workspace: string } | StageRefused
  >;
  /** The design map of session `instance`'s workspace (agent stage.ts `stageComponents`): its components, paged, or one's card. */
  stageComponents: (
    at: StageAt,
    ask: DesignQuery
  ) => Promise<DesignMap | StageRefused>;
  /** Whether its machine holds stage `ref`, whatever it is doing (machine-stages.ts): one it doesn't is over. */
  stageHeld: (ref: StageRef) => boolean;
  /**
   * Whether stage `ref` serves now, as its machine last said
   * (machine-stages.ts): what the hub keeps up, and nothing asleep
   * (preview.ts `waitingStages`).
   */
  stageLive: (ref: StageRef) => boolean;
  /** A canvas read by its workspace's daemon in the machine's Chromium (agent stage-render.ts): what its page drew and what it did not, waited on while its page shows life and let go where it runs once `signal`, its asker's, aborts. */
  stageRender: (
    at: StageAt,
    ask: { files: string[]; parts?: boolean; png?: boolean; state?: StateAsk },
    signal: AbortSignal
  ) => Promise<StageRendered | StageRefused>;
  /**
   * One clicked element traced for Tune by the stage whose toolchain root
   * holds `dir` (from the clone's root) in its workspace (agent stage.ts
   * `traceTune`): where each of its values is set, its steps, and what each
   * scope writes and moves. Refused saying why it can't.
   */
  stageTune: (
    at: StageAt,
    dir: string,
    ask: TuneAsk
  ) => Promise<TuneTraced | StageRefused>;
  /**
   * A write to a sheet's story file in its workspace, made by its stage
   * (agent stage.ts `writeSheet`): the lines it changed and the sheet after.
   * Refused saying why it can't.
   */
  stageWrite: (
    at: StageAt,
    write: SheetWrite
  ) => Promise<StageWritten | StageRefused>;
  /** The step of a session's plan an artifact it made, or put to the person, stands on (plans.ts `stepAt`), `kept` the one it stands on now. */
  stepAt: Plans["stepAt"];
  /** The session's plan's steps: an open one naming a card or pin of an artifact holds its ask (needs.ts `planHolds`). */
  steps: (instanceId: string) => readonly KeptStep[];
  /**
   * A preview's server on machine `machineId`, on `port` of the workspace or
   * place it runs in, stopped: no artifact is served from it any more
   * (agent stage.ts `stopServed`). Whether one ran; undefined when the
   * machine did not answer. Never throws.
   */
  stopServed: (
    machineId: string,
    server: { port: number; workspace: string }
  ) => Promise<boolean | undefined>;
  /**
   * Whether a session can no longer act, ever: no one, its parent and the
   * person included, can give it a turn again. Its item ended and its
   * workspace was discarded or retired past cutting again, or a newer item
   * holds that workspace, or the session itself ended for good (continued
   * into another, its conversation gone). What it wrote is then deleted by
   * the sessions up its delegation tree ({@link Artifacts.remove}), as it is
   * once its work item ended ({@link ArtifactServiceDeps.itemEnded}).
   */
  stranded: (instance: InstanceRow) => boolean;
  /** The same as a turn of its session ended, let go: built only where that moved one of its files, or it has none (stage-builds.ts `turned`). */
  turnedBuild: (id: string, wanted: boolean) => void;
  /** Why the hub knows artifact `row` can't be shown now (preview-unavailable.ts); null while nothing stands in the way. */
  unavailable: (row: ArtifactRow | undefined) => PreviewUnavailable | null;
  /**
   * `instance` and every session under it (delegation-tree.ts
   * `sessionsUnder`): its delegation tree, whose questions to the person
   * its screen and its `open_items` list (service.ts `askedBy`).
   */
  under: (instance: InstanceRow) => Set<string>;
  /** `then` once the last dashboard (or app) following the session's stream lets it go; the returned call stops listening. */
  unfollowed: (instanceId: string, then: () => void) => () => void;
  /** Who else holds unlanded work on some files of a place (unlanded-work.ts). */
  unlandedOn: UnlandedOnFiles;
  /**
   * A design graph drawn by its workspace's daemon in the machine's own
   * Chromium (agent stage.ts `renderStage`): the stage's report once every
   * section drew, and a picture when asked.
   */
  /**
   * A design system round asked of a design graph in a chat (hub
   * design-verify.ts `ask`): its verdict goes to `requester`. Answers what
   * the ask did, one sentence.
   */
  verify: DesignAsk;
  /**
   * One stage warmed for a design graph waiting on the person, or as they
   * come to something that opens it (agent stage.ts `warmStage`): started or woken there and every canvas of `warm` compiled
   * as its Preview's page loads it. Settles once the machine took it, before
   * the warm-up runs; refused when it can't be reached.
   */
  warmStage: (
    at: StageAt,
    warm: StageWarm
  ) => Promise<StageRefused | undefined>;
  /**
   * Why a browser in a workspace on machine `machineId` cannot open `url`,
   * or null when it can (server.ts, core boundary-reach.ts
   * `workspaceReach`): a Linux workspace's boundary reaches public hosts
   * only; a Mac's dials as its host does.
   */
  workspaceReach: (url: string, machineId: string) => Promise<string | null>;
  /** The workspaces an id or its prefix names, each with the machine it is on. */
  workspaces: (
    needle: string
  ) => { id: string; machineId: string; state: string }[];
  /**
   * The hub wrote `file` into tree `tree` for `by`: told to the workspace's
   * session with its next message unless it is theirs (work-items.ts
   * `writtenFor`).
   */
  writtenFor: (
    tree: string,
    file: string,
    by: InstanceRow | "person",
    holder: InstanceRow | undefined
  ) => void;
}
