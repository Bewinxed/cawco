import type { PageFault } from "../page-faults";
import { artifactLink } from "../references";
import { shortId } from "../short-id";
import { storyRefOf } from "../stage";
import { cutShort } from "./helpers";

/** What a sentence ends on. */
const ENDED = /[.!?…]$/u;
/** `why`, another's words, as a sentence of its own. */
const stopped = (why: string): string => {
  const said = why.trim();
  return ENDED.test(said) ? said : `${said}.`;
};

/**
 * What the hub's artifact tools answer a session (artifact_create,
 * artifact_update, artifact_show, artifact_delete, comment_read): a hand-off
 * to the parent, a change held as the next version, an artifact or a pin the
 * session doesn't hold, a preview whose server isn't there. The hub says
 * them from here.
 */
export const artifactToolWords = {
  /** A page create named `at` with no `dir`: `at` says only where a page's work folder is read. */
  pageAtAlone:
    "at names where a page's dir is read: give dir with it, or leave at out.",
  /**
   * Each hop of a design folder's create or update (hub component.ts
   * `designMissed`), as the clause its refusal names it by: its `dir` read
   * off the maker's machine, its folder found on the hub's machine, that
   * machine's daemon asked for its stage, the stage itself (its boundary,
   * its install, its start and the look at its pages, each in the daemon's
   * own words), and the panel it is shown in.
   */
  designHops: {
    files: "reading its files",
    folder: "finding its folder",
    daemon: "asking the machine's daemon for its stage",
    stage: "opening its stage",
    show: "showing it in the panel",
  },
  /** A design folder's create or update that failed at a hop: the agent's refusal, `at` the address the hop reached, `why` what it met there. */
  designMissed: (made: boolean, hop: string, at: string, why: string) =>
    `The design was not ${made ? "made" : "changed"}: ${hop} (${at}) failed. ${why}`,
  /** The same, as the hub's journal says it: one line naming the design, the hop, the address and the error. */
  designMissedLine: (
    name: string,
    tree: string,
    hop: string,
    at: string,
    why: string
  ) =>
    `[artifacts] design ${name} (${shortId(tree)}): ${hop} (${at}) failed: ${why}`,
  /** `artifact_read` of a design folder with story, state, render or verify, which read a states file's stories: the reads that serve its pages. */
  designFolderRead: (name: string) =>
    `${name} is a design folder: story, state, render and verify read a states file's stories, and its pages have none. artifact_read({ id: "${name}", png: true }) draws its first page, and artifact_browse({ id: "${name}" }) opens each page in your browser tool.`,
  /** The head of `artifact_read`'s faults: what a browser met as it drew the page at this revision (core page-faults.ts). */
  faultsHead: (revision: number) =>
    `What a browser met drawing revision ${revision} (each once, the first 20):`,
  /** After an error the stage tells, that a browser drawing the design met it too, in the previews of `stories` (`file:Story`). */
  metToo: (stories: readonly string[]) =>
    stories.length > 0
      ? `, met too in the preview of ${stories.map((ref) => storyRefOf(ref).story).join(", ")}`
      : ", met too in a browser",
  /** The line after the faults when more came than are kept. */
  faultsDropped: (count: number) =>
    `${count} more ${count === 1 ? "fault" : "faults"} came after these and ${count === 1 ? "was" : "were"} not kept.`,
  /** One fault a page met, in words. */
  pageFault: (fault: PageFault): string => {
    if (fault.kind === "dial") {
      return `- Dial ${fault.path} of cawcoDials("${fault.panel}") is ${fault.control}, a control the panel doesn't draw: it is not drawn.`;
    }
    if (fault.kind === "asset") {
      return `- A ${fault.element} failed to load ${fault.url}.`;
    }
    let place = "";
    if (fault.line !== null) {
      place = ` at line ${fault.line}${fault.column === null ? "" : `, column ${fault.column}`} of ${fault.file ?? "the page as served"}`;
    } else if (fault.file) {
      place = ` in ${fault.file}`;
    }
    const drawn = fault.stories?.length
      ? ` in the preview of ${fault.stories.map((ref) => storyRefOf(ref).story).join(", ")}`
      : "";
    return `- Uncaught error${drawn}${place}: ${fault.message}${fault.source ? `\n  The line: ${fault.source}` : ""}`;
  },
  /** A session's read of an artifact asked by the person, a machine or anyone but that session (hub hub-auth.ts `sessionReadOf`), at `path`. */
  sessionReadRefused: (path: string, session: string) =>
    `GET ${path} is session ${session}'s own read of its artifact (artifact_read): it counts as that session hearing the person's answers, so only that session makes it. The person's view of the artifact is GET ${path}/view.`,
  /** The same asked by another session, with its own credential. */
  sessionReadOthers: (path: string, session: string) =>
    `GET ${path} is session ${session}'s own read of its artifact (artifact_read): a session reads its own artifacts, as itself.`,
  /** The person's Ask again, its section's last line: an update changed what the comment stands on and it got no answer. */
  askedAgain:
    "- The person asks again: your update changed what this comment stands on, and you didn't answer it. Answer it with comment_reply.",
  /** An Ask again on a comment gone from the page. */
  askAgainGone: "This comment is gone from the page, so it wasn't asked again.",
  /** A create by a session that reports to another (hub artifacts/service.ts `ownerFor`) opened nothing: that session opens it. */
  handedToParent:
    "Handed to the session you report to, not opened: the person sees it only once that session calls artifact_show. Say in your report what of it needs the person.",
  /** A create for its maker's own reading (`reading`, hub artifacts/versions.ts `handOver`) opened nothing: it is the maker's to read. */
  keptForReading:
    "Kept in your own panel for your reading, not opened: read it with artifact_read. The person and the session you report to never get it, and it is deleted when your work item ends.",
  /** A create for a reply's block (`inline`, hub artifacts/versions.ts `ownShown`) opened nothing: a block's Preview shows it. */
  keptInline: (name: string) =>
    `Made for your reply, not opened: the person's panel stays as it was. Show it in a block of your reply with Preview("${name}") (the inline-block skill); one press on the block opens it in their panel.`,
  /** A create of a quick pick (hub artifacts/versions.ts `ownShown`): it waits in the person's composer, and the panel stays as it was. */
  inComposer:
    "Waiting on the person in their composer, where a quick pick is made; their panel stays as it was.",
  /** A design whose build failed, so nothing put it before anyone (hub artifacts/unbuilt.ts): `why` in its stage's words. */
  unbuilt: (why: string) =>
    `its build failed, so its stories can't be drawn, and nobody has been shown it. ${stopped(why)} Fix that, then call artifact_show: it opens once its build is done.`,
  /** A design whose build failed with its machine not saying its code is why (core stage-build.ts `StageBuildAnswer` `inCode`): it is tried again by itself. */
  unstarted: (why: string) =>
    `its build didn't finish, so nobody has been shown it. ${stopped(why)} CawCo tries again by itself, and it opens once its build is done. If that reason is in its code, fix it there.`,
  /** The same as `unbuilt`, told to its session when no call of its waited on the build (hub artifacts/marks.ts `errorsOwed`). */
  unbuiltTold: (why: string) =>
    `Its build failed, so it hasn't been shown to anyone. ${stopped(why)} It opens by itself once a build of it succeeds: fix that, then read it with artifact_read.`,
  /** A design shown already whose code no longer builds, or whose stories throw in its newest build (hub artifacts/marks.ts `errorsOwed`): `why` in its stage's words. */
  unbuildableTold: (why: string) =>
    `It can't be drawn as its code is now, so the person still sees the last version that could. ${stopped(why)} Fix that; it builds again as your turn ends.`,
  /** A page, a block or an ask refused for a design it shows with no build: `what` it is (hub access.ts `named`), `why` in its stage's words. */
  mediaUnbuilt: (what: string, why: string) =>
    `There is no finished build to draw ${what} from: ${stopped(why)}`,
  /** `artifact_ask` on a screen `name` that can't be shown yet, refused with nothing asked: `why` it can't. */
  askUnbuilt: (name: string, why: string) =>
    `Nothing was asked, since ${name} can't be shown to the person yet: ${stopped(why)}`,
  /** Why a design has no build: its machine's CawCo is older than builds of a project like its (core stage-build.ts `StageBuildAnswer`). */
  machineTooOld:
    "The CawCo on its machine is too old to build this project. Update it there, and the design builds by itself.",
  /** Why a build that was made doesn't do: the stories asked of it that it holds none of. */
  buildLacks: (stories: readonly string[]) =>
    `its states files export no ${new Intl.ListFormat("en", { type: "disjunction" }).format(stories.map((ref) => storyRefOf(ref).story))}.`,
  /** A create into the panel of the session its maker reports to, refused: `what` there (core `named`) is the maker of another delegation tree, still at work, `by` its link (hub artifacts/service.ts `nameTaken`). */
  nameTaken: (what: string, by: string) =>
    `The panel this goes to already holds ${what}, made by ${by}, which is outside your line and still at work: create yours under another name.`,
  /** A create into the panel of the session its maker reports to, refused: `what` there (core `named`) is that session's own reading, `by` its link (hub artifacts/service.ts `nameTaken`). */
  nameReading: (what: string, by: string) =>
    `The panel this goes to already holds ${what}, ${by}'s own reading: create yours under another name.`,
  /** A read of an artifact another session of the reader's tree wrote after the reader's last write (hub artifacts/service.ts `movedSince`): `by` its link, `at` when. */
  movedBy: (by: string, at: string) =>
    `${by} wrote it at ${at}, after your last write: what you read is that version. Build on it; your next write replaces it.`,
  /**
   * The section a report to the session it went to ends on (hub
   * ask-routing.ts `reportTo`, routines.ts `surfaceRun`): each artifact the
   * reporting session handed it that it has not opened, with what it asks.
   * Nothing when there are none.
   */
  handedInReport: (
    handed: readonly { ask: string; does: string; id: string; title: string }[]
  ): string =>
    handed.length === 0
      ? ""
      : `\n\n## Handed to you, not opened\n\nThe person sees none of these until you call artifact_show on it. Show what needs them; leave the rest.\n${handed
          .map(
            (one) =>
              `- ${artifactLink(one.id, one.title)}: ${one.does === "draw" ? "a working canvas" : `${one.does}, "${one.ask}"`}`
          )
          .join("\n")}`,
  /** Why a hand-up notice was kept in its holder's transcript unsent (hub artifact-events.ts `wokenBy`): the maker's work does not report to it now. */
  handedUnwoken:
    "Filed in this panel without waking this session: the work that made it does not report here now.",
  /** A setup page shown or made while its project is not set up (hub artifacts/service.ts `landingOf`): the project's board draws it, and no panel opens it. */
  onBoard:
    "Drawn as the project's board, on its page, where the person reads and changes it as you write it; a setup page never opens in a panel.",
  /** A setup page shown or made once its project is set up (hub artifacts/service.ts `landingOf`): its Decisions tab draws it, and no panel opens it. */
  onDecisions:
    "Drawn in the project's Decisions tab, where the person reads and answers it, and a card you name as a chip opens at that card; a setup page never opens in a panel.",
  /** A maker's change while the parent has it open. */
  heldAsNext:
    "The session you report to opened it, so this change waits as its next version: its panel keeps the version they opened until they call artifact_show, and decision pages, artifact_read and artifact_browse have this one now.",
  /** A revision that went to an artifact's next version its panel hasn't opened, `next` that version's id. */
  revisedNext: (next: string) =>
    `This change is in its next version, artifact ${next}: decision pages draw it now, and the panel keeps the version it opened until artifact_show opens this one.`,
  /** An `artifact_read` of an artifact with a next version its panel hasn't opened, `next` that version's id. */
  readsNext: (next: string) =>
    `This read shows its next version, artifact ${next}: decision pages draw it, and the panel keeps the opened version, where the person's picks are, until artifact_show opens it.`,
  /** A preview that never loaded, so nothing went to the parent. */
  notHanded: "It wasn't handed to your parent.",
  /**
   * A hand-up's check loaded `subject`'s page and it answered an error
   * status (core `PreviewDown` `error`, hub preview.ts `loadedOnce`): the
   * refusal goes on with the status and the error's first line in brackets,
   * then {@link artifactToolWords.notHanded}.
   */
  pageErrored: (subject: string) =>
    `${subject} answered its page with an error.`,
  /** A view loaded `subject`'s page, and a script of it threw before its load and it showed nothing (core `PreviewDown` `crashed`). */
  pageCrashed: (subject: string) =>
    `${subject} answered a page that threw before it loaded and showed nothing.`,
  /** A view couldn't load `subject` as its workspace is gone (core `PreviewDown` `gone`): a show's or a hand-up check's refusal. */
  workspaceGone: (subject: string) =>
    `${subject} is gone with its workspace, so this version can't be shown again. Make it again from a workspace that runs and hand that up; showing this one again changes nothing.`,
  /** An artifact another session in the tree made: `what` ("The page …"), `session` its short id. */
  othersArtifact: (what: string, session: string) =>
    `${what} is session ${session}'s: your line sees it, and only that session changes it.`,
  noArtifact: (id: string) => `This session has no artifact ${id}.`,
  /** The person's show of `name` from a session that doesn't hold it (hub artifacts/service.ts `show`): the answer's address takes them to the session that does. */
  inItsSession: (name: string) =>
    `${name} is in its own session's panel, which opens beside this one.`,
  /** A show of `name` whose panel went on to a newer show while its machine was reached (hub artifact-pages.ts `openPreview`). */
  showPassed: (name: string) =>
    `${name} was not shown: the panel was shown something else after it.`,
  /** A preview of a port CawCo itself serves (the dashboard's, the hub's): the dashboard would act on a preview's calls as the owner. */
  previewOfOwnPort:
    'That port is CawCo\'s own dashboard. A preview carries no CawCo sign-in, so the dashboard has no access through it. To look at a CawCo screen, draw its component: kind "component" with its states file (design-graph skill).',
  /** A port preview's `serve.cwd` (`asked`) that its machine read no folder at, in the machine's words (`why`). */
  serveFolderRefused: (asked: string, why: string) =>
    `serve.cwd ${asked} names no folder CawCo can serve from: ${why} Name the app's folder on your machine, absolute or from your folder.`,
  /** An `artifact_list` cursor that no page of it gave. */
  notListCursor: (cursor: string) =>
    `"${cursor}" is not a cursor artifact_list gave. Pass a page's next_cursor for the page after it, or none for the newest page.`,
  /** Where a stage or a served preview runs, `dir` from its clone's root ("." the root itself): "Its server at the repo's root: live." */
  stageAt: (runs: "serve" | "sheet", dir: string, status: string) =>
    `Its ${runs === "serve" ? "server" : "stage"} ${dir === "." ? "at the repo's root" : `in ${dir}`}: ${status}`,
  /** A page's picture, cut at the picture's height limit: the agent saw its top only. */
  pictureCut: (drawn: number, of: number) =>
    `Its picture is drawn to ${drawn.toLocaleString("en-US")} of ${of.toLocaleString("en-US")} px, from the page's top; what lies below is not in it.`,
  /** Where `artifact_read`'s `save` kept the picture, as the session named it. */
  pictureSaved: (path: string) => `Its picture is saved at ${path}.`,
  /** A decision page's Canvas or Preview (`component`) naming `id`, which is neither its panel's, its delegation tree's nor a page of its project. */
  noMediaArtifact: (component: string, id: string) =>
    `${component}("${id}"): no artifact ${id} is this page's session's, its line's or a page of its project.`,
  /** `artifact_update`'s patch on a decision page: its state is the person's picks, settle's and record_pick's alone. */
  patchDecisionPage: (name: string) =>
    `${name} is a decision page: its cards' picks are the person's, settle's by the project's decision rules, or record_pick's from his own words, and no patch writes its state. Nothing was changed.`,
  /** A program whose new card names a key an agent wrote: it would open as that agent's pick. */
  cardsHoldAgentPicks: (cards: readonly string[]) =>
    `${cards.join(", ")} already ${cards.length === 1 ? "holds a pick" : "hold picks"} an agent wrote outside settle and record_pick, so ${cards.length === 1 ? "that card" : "those cards"} would open decided. Give ${cards.length === 1 ? "the card" : "each card"} another id. Nothing was changed.`,
  /** record_pick on a card the person picked himself. */
  citePickedByHim: (question: string) =>
    `${question} holds the person's own pick, and it stands: only he picks again. Nothing was changed.`,
  /** record_pick naming both sources or neither. */
  citeOneSource:
    "Name where his words are: pin (his comment on this page) or message (a message he typed), one of them.",
  /** record_pick's options on a card that takes one. */
  citeOneOption: (card: string) => `${card} takes one option: name one.`,
  /** record_pick naming an option twice. */
  citeOptionTwice: "Name each option once.",
  /** record_pick's pin, on no pin of the page. */
  citeNoPin: (pin: string, page: string) =>
    `${page} holds no pin ${pin}: cite a pin on the card's own page. comment_read with the page lists its pins with their ids.`,
  /** record_pick's message, on nothing the person typed. */
  citeNoMessage: (message: string) =>
    `${message} names no message the person sent through CawCo: pass the ref find (by: "person") gives one, or its id. What an agent wrote, a handoff, a hub notice or a line typed in a terminal records no answer.`,
  /** record_pick's message, typed to a session of another project. */
  citeOtherProject: (message: string) =>
    `${message} was typed to a session outside this page's project: cite his words from this project.`,
  /** record_pick's quote, not in the cited words. */
  citeQuoteMissing: (where: "pin" | "message") =>
    `The quote is not in his ${where === "pin" ? "comment" : "message"}: copy the words that answer the card as he wrote them. Nothing was changed.`,
  /** A pin on no artifact the session reads: its own, its delegation tree's, its project's pages, what its project's cold sessions left. */
  noPin: (pin: string) =>
    `No artifact this session reads holds pin ${pin}: not its own, its line's, its project's pages or what its project's cold sessions left. comment_read with the artifact lists its pins with their ids.`,
  /** A pin's link or `<artifact>/<number>` whose artifact, `name`, holds no such pin. */
  pinNotOn: (pin: string, name: string) =>
    `${name} holds no pin ${pin}. comment_read with the artifact lists its pins, resolved ones with filter "all".`,
  /** A delete asked up the tree of an artifact whose maker's work item is still live: `whose` names it and its maker. */
  makerDeletes: (whose: string) =>
    `${whose}, and its work item is still live: that session deletes it now (a handoff asks it to). Once its item ends (done, failed or cancelled), you, above it, can delete it.`,
  /** A delete asked by a session outside the maker's delegation tree while its holder, its maker or a session up their tree is warm: `whose` names it and its holder. */
  notInTree: (whose: string) =>
    `${whose}, and a session that made it, or one above it, is warm, so it is still theirs. Once its item ends, the sessions above it can delete it; once that whole line is cold, any session of its project can, its pins resolved first. The person can from the dashboard.`,
  /** A delete, by a session of its project, of what a cold session left, its pins not all resolved: `whose` names it and its maker. */
  pinsOpenFirst: (whose: string, open: number) =>
    `${whose}, which is cold, and ${open === 1 ? "1 of its pins is" : `${open} of its pins are`} still open. Answer each and resolve it (comment_read with the artifact lists them, comment_resolve resolves one), then delete it.`,
  /** `discard_workspace`'s answer on what its delegates left, their work items all ended. */
  leftoverEnded:
    "Their work items ended, so artifact_delete removes them from here.",
  /** The same, while one's item is still live. */
  leftoverLive:
    "Their work items are still live: a handoff to each asks it to delete what it left.",
  /** A preview's server, and the port nothing listens on. */
  serverOnPort: (port: number | string, where: string) =>
    `The server on port ${port} ${where}`,
  /** A view follows the session and none said it put the artifact on screen while its frame took it in (artifacts service `shownBy`). */
  notPutOnScreen:
    "A dashboard is showing this session, but none put the artifact on screen. It stays in the session's panel.",
  notListening: (subject: string) =>
    `${subject} did not answer: nothing is listening on that port.`,
  /**
   * How an agent judges where the person makes a pick it opens (core
   * `ARTIFACT_PICKS`): the one place it is said, in artifact_create's
   * `pick`.
   */
  pickJudged:
    "Judge it at the composer's width in the room the presence line names (390px, a phone's, when it names none). quick, made in the composer: every card, with each option's picture or preview, reads whole at that width (a few short plain questions, a value seen in a small real component). enlarged, opened in the panel: an option needs more room (a whole screen, a layout, a flow, a wide picture, a difference too fine to see small).",
  /** When an agent's directions are no pick (core `ARTIFACT_PICKS_ASKED`), said after {@link pickJudged}. */
  pickCompared:
    "none: directions only to compare, like Before and New, where your ask is to look and pin.",
  /** `pick: "none"` on a decision page. */
  pickNonePage:
    'pick: "none" is for a design graph\'s directions that are there to compare. A decision page is its cards, which ask: leave pick out, or name quick or enlarged. Nothing was changed.',
  /** A create asked with a quick pick between directions that draw whole screens, made enlarged: `screen` the first drawn, "Home at 1440px". */
  pickEnlarged: (screen: string) =>
    `Its pick is made in the panel (enlarged), not the composer: it draws whole screens (${screen}), which don't read at the composer's width.`,
  /** A pick named on an artifact that opens none: a preview or a canvas. */
  pickNoPick: (name: string, kind: string) =>
    `${name} is a ${kind}, which puts no pick to the person: pick is for a design graph's directions or a decision page's cards. Nothing was changed.`,
  /** A preview's start path that breaks one of its rules: the tool's refusal, naming the rule. */
  previewPath: (path: string, fault: "slash" | "double" | "space") =>
    ({
      slash: `path ${JSON.stringify(path)} must start with one /, like /settings.`,
      double: `path ${JSON.stringify(path)} starts with //, which names another host: start it with one /, like /settings.`,
      space: `path ${JSON.stringify(path)} holds whitespace: write a space as %20.`,
    })[fault],
  /** A dial named with a space or a symbol: the schema's refusal. */
  dialName:
    "A dial's name is one word (letters, digits, hyphens or underscores), like radius; its words go in label.",
  /** A create with no title, or an empty one: the tool's refusal and the hub's. */
  titleMissing:
    'title is required: a few plain words, sentence case, that name it to the person, like "Title bars close". The panel head, the artifacts menu, Needs you and every chip show it.',
  /** A title written as a slug, `name` the artifact's own slug. */
  titleSlug: (name: string) =>
    `The title is the person's name for it: plain words with spaces, sentence case, like "Title bars close". "${name}" is its name, which stays for tools and URLs.`,
  /** A title with a file, a path or a word the person never uses. */
  titleInTheirWords:
    "The title is in the person's words: no file, path or id in it, and none of tap or poke. Name the thing as they call it.",
  /** The ask a decision page or a canvas carries is the person's. */
  askInTheirWords:
    "The ask is in the person's words: no file, path or id in it. Name the thing as they call it.",
  /** A canvas read with nothing drawn on it. */
  canvasEmpty:
    "The canvas is empty. Draw on it with artifact_update (elements or mermaid), or wait for the person to draw.",
  /**
   * A skeleton element with no `x` or `y` that replaces nothing on the
   * canvas: Excalidraw places every element but a frame at the `x` and `y`
   * it carries (core canvas-skeleton.ts).
   */
  skeletonUnplaced: (element: string) =>
    `Element ${element} needs its x and y. Only a frame goes to 0, 0 without them, and only an element whose id names one on the canvas takes them from that one.`,
  /** A skeleton element not in the shape Excalidraw draws (core canvas-skeleton.ts), with what broke it. */
  skeletonUnread: (element: string, why: string) =>
    `Element ${element} isn't an element Excalidraw draws: ${why}.`,
  /** The hub's log: marks the person made that no session took. */
  marksOwed: (id: string, reason: string) =>
    `[artifacts] ${id}: the person's marks reached no one, and stay owed: ${reason}`,
  /** The hub's log, once after a start: of the artifacts that owed their sessions marks, how many were delivered and how many stay owed. */
  marksResumed: (owed: number, delivered: number) =>
    `[artifacts] marks owed at the start: ${owed}, delivered ${delivered}, left ${owed - delivered}`,
  /** The hub's log: the hub's own send of a page's answers, which no session took, and when it tries again (null: it gave up, and the page tells the person). */
  answersUntaken: (id: string, why: string, againMs: number | null) =>
    `[artifacts] ${id}: no session took the person's answers (${why}); ${againMs === null ? "no more tries, the page says so" : `trying again in ${Math.round(againMs / 1000)} s`}`,
  /** The hub's log: a delivery of the person's marks someone took, what it carried and for which session. */
  marksDelivered: (
    id: string,
    carried: string,
    session: string | null,
    retry: boolean
  ) =>
    `[artifacts] ${id}: ${carried} delivered${retry ? " on the person's Try again" : ""}, for ${session ? `session ${session}` : "no session"}`,
  /**
   * The hub's log: one page Send, the control its sender named and the
   * route that took it, then what it carried or why it was refused (the
   * owner: "make every page send log one line naming its route and
   * control").
   */
  pageSent: (id: string, control: string, route: string, outcome: string) =>
    `[artifacts] ${id}: Send by ${control} through ${route}: ${outcome}`,
  /** A page Send's control, when its sender named none. */
  sendUnnamed: "a control it didn't name",
  /** What a page Send carried, in its log line. */
  sendCarried: (changes: number, note: boolean) =>
    `${changes} choice change(s) since the last Send${note ? ", with a note" : ""}`,
  /** artifact_read: a page not sent yet. */
  readNotSent: "The person has not pressed Send yet.",
  /** artifact_read: the person's own Send, `ago` before the read, with the words the page sent with it. */
  readSentByPerson: (ago: string, text: string | null) =>
    `The person pressed Send ${ago}${text ? `, the page sending ${text}` : ""}.`,
  /** artifact_read: the hub's send once every question had his answer, `ago` before the read; no act of his, who may be nowhere near the page. */
  readSentByHub: (ago: string) =>
    `Every question had his answer, so the hub sent the page ${ago}; he did not press Send.`,
  /** artifact_read: when his newest pick, note or value came. */
  readLastAnswer: (ago: string) => `His last answer came ${ago}.`,
  /** artifact_list: sent since the session's last change, by him or by the hub. */
  listSentByPerson: "Send pressed since your last change",
  listSentByHub:
    "sent by the hub since your last change, every question answered (he did not press Send)",
  /** The hub's own Send of a page whose answers its writer had all read: settled, and nothing told to the session. */
  sendSettled:
    "settled without telling its session, which had read every answer",
  /** A page Send refused, in its log line. */
  sendRefused: (why: string) => `refused, ${why}`,
  /** The hub's log: one step of a show (open, reach, publish, shown wait) that took longer than it should, for which panel. */
  showStepSlow: (id: string, step: string, ms: number, panel: string | null) =>
    `[artifacts] ${id}: its show's ${step} took ${ms} ms, ${panel ? `for session ${panel}'s panel` : "with no session holding it"}`,
  /** The hub's log: the send that carried the person's marks to a session, as which message and where it stands. */
  marksWent: (id: string, session: string, message: string, state: string) =>
    `[artifacts] ${id}: the person's marks went to session ${session} as message ${message} (${state})`,
  /**
   * One answer of the person's as an agent's refused change names it: its
   * choice id and what he left there (his dismissal, his picks, his own
   * words in place of a pick, his note, his value).
   */
  answerSaid: (
    id: string,
    entry: {
      dismissed?: true;
      note: string | null;
      options: string[];
      ownWords?: true;
      value: unknown;
    }
  ) => {
    const parts = [
      entry.dismissed && "dismissed it",
      entry.options.length > 0 && `picked ${entry.options.join(", ")}`,
      entry.note?.trim() &&
        `${entry.ownWords ? "answered in his own words" : "noted"} ${JSON.stringify(cutShort(entry.note.trim(), 200))}`,
      entry.value !== null &&
        entry.value !== undefined &&
        `set to ${cutShort(JSON.stringify(entry.value), 200)}`,
    ].filter(Boolean);
    return `${id} (${parts.length > 0 ? parts.join("; ") : "cleared"})`;
  },
  /**
   * An agent's change refused for replacing answers of the person's it had
   * not had (hub artifacts/overwrite.ts `answersReplaced`), `answers` each
   * {@link artifactToolWords.answerSaid}. `how` the agent may still replace
   * them: `read`, its owner, whose read counts; `test`, a session whose read
   * the page doesn't keep, by a test op on the entry; `held`, a next version
   * held for its parent, where his answer is on the version they opened.
   */
  answersStand: (answers: readonly string[], how: "held" | "read" | "test") => {
    const named = `The person answered ${answers.join(" and ")}`;
    const then = {
      held: "on the version your parent opened, after this version was made, so nothing was changed: his answer stands.",
      read: "since you last had this page, so nothing was changed. Read it with artifact_read and decide; to replace his answer, send the patch again.",
      test: "which you haven't had, so nothing was changed. Read it with artifact_read and decide; to replace his answer, start the patch with a test op on its entry holding his answer as it stands.",
    }[how];
    return how === "test" ? `${named}, ${then}` : `${named} ${then}`;
  },
  /** The hub's log: a held next version's merge left the person's answers since its fork as he wrote them. */
  answersKeptAtMerge: (id: string, keys: readonly string[]) =>
    `[artifacts] ${id}: its next version's merge kept the person's answers on ${keys.join(", ")}, written after the version was made`,
  /** The hub's log: the person's marks were a trigger on the artifact, their writer taking no input. */
  marksRouted: (id: string, project: string, to: string, why: string) =>
    `[artifacts] ${id}: the person's marks went to the trigger router in project ${project} (${to}): its session takes no input now (${why})`,
};
