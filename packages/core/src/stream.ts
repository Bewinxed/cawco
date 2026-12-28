/**
 * The Ledger Protocol: one canonical, ordered event stream per session, and
 * every operator action an acknowledged transaction.
 *
 * WHY (JOURNEY.md, cross-cutting error state): "an empty surface must assert
 * that the connection is live before it is allowed to claim zero" — and its
 * generalisation: a client must never render a guess as truth. The dashboard's
 * historical failure class (fabricated echoes, invented timestamps, banners on
 * healthy connects, sent messages paired with their echoes by text) all follow
 * from state being duplicated or inferred client-side.
 * This protocol removes the inference: the hub assigns each session a monotonic
 * sequence, clients follow it gap-free or resynchronise explicitly, and
 * commands carry ids the hub acknowledges stage by stage. It is the only way
 * a session's frames reach a dashboard: the hub and the dashboard ship
 * together, so there is no older dialect to negotiate.
 */

import { isRecord } from "./is-record";
import type { PlanDelta, PlanFollow, PlanResync, PlanSnapshot } from "./plan";
import type { HubPreviewOrigins } from "./preview/hub-previews";
import type { DeliveryMark, IngestMark } from "./protocol";
import type { CarrySessionRequest } from "./session/controls";
import type { TailnetServing } from "./tailnet-https";

/**
 * The dashboard wire's version, raised only when the wire breaks: when a
 * client built for the version before would misread what the hub now sends.
 * A tab outlives the deploy that loaded it, so the hub names this on the
 * board frame every dashboard socket receives first, and a page built for an
 * older version reloads itself (the dashboard's `reload.svelte.ts`).
 *
 * 2: a session's stream carries the hub's transcript events (3721295c).
 * 3: raised on the live fleet to show a tab built for 2 reload itself with
 *    its drafts; what the wire carries is 2's.
 * 4: board deltas carry changed machines and optional metadata, with pulse
 *    snapshots only on connect. Older tabs must reload before reading deltas.
 * 5: a page names the protocol it was built for when it opens its socket
 *    (`/ws/dashboard?protocol=5`), and reads the snapshot's `protocol` before
 *    it applies anything. The hub sends a page on an older wire the snapshot
 *    alone, never a delta. Pages built for 3 and 4 name nothing, took the
 *    first change-only delta as `state.machines = undefined`, and from then
 *    on threw on every board frame before reaching the reload at its end.
 * 6: `thread.upsert` and `thread.message` frames (gone since 40) carry
 *    conversations that name no session. A page built for 5 reads any frame it does not
 *    know as a session's and files a blank session under no id, so it
 *    reloads first. The app logs a frame it cannot decode and goes on.
 * 7: a workspace's held work (`GET /api/workspaces/:id/held`) names no files
 *    git ignores (`ignored`, `ignoredBytes`): they go with the clone, and
 *    only a held workspace has held work to read.
 * 8: a sheet's create and read answer `sheet` (its stories with their args,
 *    its meta, each component's props) in place of `stories` (live
 *    components, slice 2). Nothing but an agent reads them; a page built for
 *    7 reloads into the inspector that reads the sheet from its page.
 * 9: a starter's outcome (`POST /api/projects/:id/starters/outcome`) names
 *    the place it stood in (`place`: board, routines or decisions), each
 *    place its own set; a page built for 8 sends none, so it reloads first.
 * 10: a component's prop says no `tokens` role: a prop typed with the design
 *    system's `TokenColor`, `TokenSize` or `TokenFont` is its own kind
 *    (`token-color`, `token-size`, `token-font`), its names its `options`,
 *    and the sheet's page carries no project-wide token names. A page built
 *    for 9 reloads into the inspector that reads the kinds.
 * 11: an artifact notice's row (`ui.system_note` `artifact_responses`) says
 *    the words before the artifact's name (`artifactLead`: "Comments on",
 *    "Changes saved to", "Fix tray handed you") in place of `artifactSaid`,
 *    one per notice kind (core `ARTIFACT_NOTICES`). A page built for 10 would
 *    draw every notice as "Responses on", so it reloads first.
 * 12: the choice on writes to other people's repositories has three
 *    answers, `off`, `ask` and `on`, where it had a boolean, in the fleet's
 *    choices, a project's own answer and the frame that carried the fleet's
 *    (all gone since 44). A page built for 11 sends a boolean the hub
 *    refuses, so it reloads first.
 * 13: an archived workspace's row (`POST /api/workspaces/:id/archive`) says
 *    `head`, the commit its clone's HEAD was on when it retired and the
 *    branch of `origin` that held it, where it is cut again, in place of
 *    `landed`, the commit its last landing recorded. No page reads it; a
 *    page built for 12 reloads first all the same.
 * 14: a machine's `container-runtime` capability says `media`, what the
 *    runtime forwards to a browser's media port (`udp+tcp`, `tcp` or
 *    `none`), in place of `udp`. No page reads it; a page built for 13
 *    reloads first all the same.
 * 15: the stream relay listens on one port, 443: its frame's `ports` says
 *    `udp443`, `tcp443` and `tls`, where it said `udp3478`, `tcp3478`,
 *    `tcp443` and `tls`, and its health chips are `udp 443`, `tcp 443` and
 *    `tls`. A page built for 14 would draw the 3478 chips, so it reloads
 *    first.
 * 16: a browser's row (`BrowserFrame`) says no `ports.gate`: the machine has
 *    one DevTools gate port for every browser, and a browser reserved for a
 *    session's browser tool has no `ports` until it first starts. No page
 *    reads them; a page built for 15 reloads first all the same.
 * 17: `GET /api/stream-relay` answers the stream relay's journey
 *    (`RelayAnswer`: `journey` and the page's `domain`), no longer the
 *    machines that could run it and the relay (`candidates`, `relay`); its
 *    changes are POST `/api/stream-relay/act`. A page built for 16 would draw
 *    Settings › Browsers from fields that are gone, so it reloads first.
 * 18: the stream relay runs on every platform: the journey's machine step no
 *    longer names machines that can't run it (`notLinux`), and its runtime
 *    step carries how the relay meets the network (`network`) and the
 *    setting to change (`need`: a rootless Linux engine's low ports, a VM's
 *    forwarder, a VM's rootless Podman). A page built for 17 would read the
 *    runtime step's words from `lowest` alone, so it reloads first.
 * 19: a workspace's archive answers its cut (`WorkspaceCut`) with no
 *    `installed`: a workspace cut again installs nothing (ab4953b28,
 *    reverted), and its session is told the folder is new instead. No page
 *    reads it; a page built for 18 reloads first all the same.
 * 20: a workspace's row says `movedUntold` (core injected.ts
 *    `CheckoutMove`: cut again, or rebased as it landed) where it said
 *    `recutUntold`, the move its session's next message names. No page
 *    reads it; a page built for 19 reloads first all the same.
 * 21: a plan step's wait (`PlanWait`) may leave out `card`: the hub sets a
 *    wait on the whole artifact a session's create or update asks the
 *    person on (Needs you, core artifact-needs.ts). No page reads it; a
 *    page built for 20 reloads first all the same.
 * 22: the hub's `.local` name (`GET /api/local-name`) is `held` with its
 *    `url` (the name with the dashboard's port) or `absent`: no `needs` state,
 *    no `command`, and no `local.name` frame, since the hub binds no port of
 *    its own for the name. A page built for 21 reloads first.
 * 23: an install's problem may be `penalized` (core install.ts
 *    `InstallProblem`): the machine's sshd turns the hub away for now. A
 *    page built for 22 has no words for it, so it reloads first.
 * 24: the stream relay listens on TURN's own ports, 3478 and 5349, and its
 *    certificate comes only by DNS at Cloudflare: its frame's `ports` says
 *    `udp`, `tcp` and `tls`; its chips are `udp 3478`, `tcp 3478` and
 *    `tls 5349`; the runtime step carries no `lowest` nor `network` and its
 *    need no `kind`; the router step no `http`; the certificate step may be
 *    `needs` with `tokenWhy`, answered by the `token` act. A page built for
 *    23 would draw the 443 chips and the low ports, so it reloads first.
 * 25: an account line's wait at a limit names every other account and why
 *    it didn't take the session, or that it could (`AccountMove` waiting
 *    `accounts`, core `HeldReason`), where it named the one with room
 *    admission kept it off (`room`); a wait may be `free` (its cache
 *    outlasts the reset); a move line may say what it ended (`ended`). A
 *    page built for 24 would read the reason from `room`, gone, so it
 *    reloads first.
 * 26: a machine's row says its fleet as `fleetSync` (the last delta's
 *    answer: sent, acked, nacked in the machine's words, unacked) and
 *    `fleetItems` (each item's converge), where it said `fleetSyncFault`.
 *    A page built for 25 reloads first.
 * 27: a Retry of failed fleet items sends them together
 *    (`/api/fleet/items/retry` takes `ids`, where it took one `id`): the
 *    machines panel retries a cause's whole group at once. A page built for
 *    26 reloads first.
 * 28: the multi-step run engine is gone: a session row names no run nor
 *    step, a transcript block's metadata no run event, and no run frame is
 *    sent. A note carries a made routine or a design offer in its `event`. A page built for 27 reloads first.
 * 29: the stream relay's router step is the forwards to make: two states,
 *    `needs` and `done`, and no `how`; the act that asked the router
 *    (`open-ports`) is gone; a journey view carries the hub's `revision`,
 *    and a page keeps none older than the one it holds. A page built for 28
 *    would offer a press the hub no longer takes, so it reloads first.
 * 30: task links are one blocking edge: a task carries `waitsOn`, `partOf`
 *    and its settled `waits`, `unblocks`, `parts` and `ready`, where it
 *    carried `after`, `parent`, `related` and `blockedBy`; a plan step's
 *    `waitsOn` is a wait as a task keeps it (a string), and the hub's own
 *    wait on a page whole is `waitsOnPage`. A page built for 29 would read
 *    links the hub no longer sends, so it reloads first.
 * 31: a project conversation of the old kind (gone since 40) is addressed
 *    as a session: its page is the
 *    transcript of its session id (the thread's id after a `thread` prefix),
 *    its stream is followed under that id, and a send to it is a `send`
 *    command to that id.
 *    No `thread.message` frame is sent, a thread's row says no `hearing`,
 *    and the thread routes that took and read its messages are gone. A
 *    page built for 30 would read a thread no hub serves, so it reloads
 *    first.
 * 32: a work item's summary and a task no longer name the decision pages
 *    they build from: work that depends on a decision waits on its card
 *    before it starts (a task's `waitsOn`), and nothing is held at its
 *    landing. A page built for 31 reads a field the hub no longer sends, so
 *    it reloads first.
 * 33: a machine's fleet sync goes by generation, not rev (core fleet.ts
 *    `FLEET_DELTA`): its row's last delta and its converge and report
 *    frames name the generation. A page built for 32 reads a `rev` the hub
 *    no longer sends, so it reloads first.
 * 34: a task's external items are data (core external-items.ts): its view
 *    names them in `links` (record first) and no longer sends `issue`, and
 *    a comment carried from GitHub or Linear names its source in `via`. A
 *    page built for 33 reads an `issue` the hub no longer sends, so it
 *    reloads first.
 * 35: a page a session asked the person on is its plan's wait, not a
 *    step's: a plan carries `needs` (the pages no open step names) and
 *    `orphanedComments`, and a step no longer carries `waitsOnPage`. A page
 *    built for 34 reads a `waitsOnPage` the hub no longer sends, so it
 *    reloads first.
 * 36: a project's gate no longer carries `cawEdits`: Caw edits under the
 *    person's permission mode and his turn's provenance, as every session
 *    does (one-session design slice 3). A page built for 35 reads a
 *    `cawEdits` the hub no longer sends, so it reloads first.
 * 37: a permission's presentation no longer carries `askedBecause`: a
 *    session's calls run under its harness's permission mode alone, and
 *    CawCo puts none to the person on a rule of its own. A page built for
 *    36 reads an `askedBecause` the hub no longer sends, so it reloads
 *    first.
 * 38: no session has a role of its own for the project, and its origin is `project` where it
 *    was `caw`: the session a project's events reach is a worker like any
 *    other, scoped to its project. A page built for 37 finds that session
 *    by a role the hub no longer sends, so it reloads first.
 * 39: events are sends: a project's Caw view no longer carries `answering`
 *    and carries the `mode` its conversation starts in, and a routine's run
 *    names its session as `instanceId` and no thread. A page built for 38
 *    reads an `answering` and a run's thread the hub no longer sends, so
 *    it reloads first.
 * 40: conversations are sessions: no thread is sent or served. The
 *    `thread.upsert` frame, the thread routes and the `threads` a project
 *    listed are gone; a project names its conversation as `conversationInstanceId`,
 *    its Caw view is the `ProjectConversationView` of that session, and the
 *    hub's notes for a project are lines in its conversation's transcript.
 *    A page built for 39 draws threads the hub no longer sends, so it
 *    reloads first.
 * 41: turning a project's Caw off names which of what it started stop
 *    (`initiated: { stop: [...] }`, none to let them all finish); the
 *    whole-set `"finish"` or `"stop"` is gone, and each running row names
 *    its task's title (`taskTitle`). A page built for 40 sends a choice the
 *    hub refuses, so it reloads first.
 * 42: Decision rules are members and kinds: `GET /api/decides` answers the
 *    fleet's members, kinds and routes by member id, and a project's table
 *    names no advisor. A page built for 41 reads an `advisor` and the six
 *    fixed kinds the hub no longer sends, so it reloads first.
 * 43: what a session or a delegate type may start is a list of type names,
 *    `mayStart` (`["any"]` every type), where a `canDelegate` yes or no
 *    stood. A page built for 42 reads a `canDelegate` the hub no longer
 *    sends, so it reloads first.
 * 44: no choice holds a session's writes to any repository: the fleet
 *    choices route (since removed) carried no `upstream`, a project carries no answer
 *    of its own, and the `fleet.upstream` frame is gone. A page built for 43
 *    sends a choice the hub refuses, so it reloads first.
 * 45: a provider's at-limit policy carries how a moving session is compacted
 *    (`AtLimit.compaction`) and no `prepareAtPct`, and a transcript's account
 *    line may announce a move whole (`moving`) or say a compaction ran before
 *    its move. A page built for 44 reads a `prepareAtPct` the hub no longer
 *    sends and draws lines it does not know, so it reloads first.
 * 46: a provider's compaction policy files a session's open items within a
 *    room of its harness's own compaction point (`Compaction.fileRoom`, in
 *    tokens), where a share of its window stood (`fileAtPct`). A page built
 *    for 45 reads a `fileAtPct` the hub no longer sends, so it reloads first.
 * 47: a tool's update switches name the engine that resolves its settings
 *    and where its managed policies are kept (`ToolUpdateSwitches.engine`,
 *    `places`), where its settings folder, files and policies to read stood
 *    (`configDir`, `settings`, `policies`). A page built for 46 reads fields
 *    the hub no longer sends, so it reloads first.
 * 48: a generated image names its `provider`, `model` and `format` (and the
 *    `asked` path when its format's extension replaced the asked one), where
 *    `billing: "chatgpt_subscription"` stood. A page built for 47 reads a
 *    `billing` the hub no longer sends, so it reloads first.
 * 49: the person's show of a project's setup page answers where it lands
 *    (`href`: its board while the project is not set up, its Decisions tab
 *    at the page, at the card the show names, once it is), where the
 *    project whose board draws it (`board`) stood. A page built for 48
 *    reads a `board` the hub no longer sends, so it reloads first.
 * 50: an artifact waits on the person for its questions not answered
 *    (`ArtifactReason` `answers`: answered of asked, a pick, a note or a
 *    pin the agent answered and resolved each answering one), where its
 *    cards not picked (`picks`) and its writes not sent (`unsent`) stood.
 *    A page built for 49 reads reasons the hub no longer sends, so it
 *    reloads first.
 * 51: an artifact is named to the person by the title its agent wrote:
 *    Needs you's artifact items and notices and a workspace's waiting
 *    artifacts carry `title`, and an artifact notice's transcript line
 *    `artifactTitle`, where its slug `name` (`artifactName`) stood. A page
 *    built for 50 reads a `name` the hub no longer sends, so it reloads
 *    first.
 * 52: a session's delegate tray holds only what it made: a work item no
 *    longer carries `conversationInstanceId`, its project's conversation
 *    as a co-parent whose tray listed it. A page built for 51 reads a
 *    `conversationInstanceId` the hub no longer sends, so it reloads first.
 * 53: a provider's routing no longer carries `atLimit.delegateWork`, and a
 *    delegate type no longer carries `cawcoTodos`: both were sent only for
 *    TestFlight builds the hub no longer serves. A page built for 52 reads
 *    a `delegateWork` the hub no longer sends, so it reloads first.
 * 54: a task's attempt result no longer carries `verdict`: the reviewer
 *    whose per-line verdict moved the task is gone. A page built for 53
 *    reads a `verdict` the hub no longer sends, so it reloads first.
 * 55: find in a conversation's places (`GET /api/find/places`) say how the
 *    machine took the read (`machine.heard`: answered, silent, or outdated,
 *    its agent too old for it) in place of `machine.answered`, and a place
 *    no longer carries `tool`: a match in a tool's output is named by its
 *    result's own record. A page built for 54 reads an `answered` the hub
 *    no longer sends, so it reloads first.
 * 57: the artifact panel's component map is gone: its route
 *    (`GET …/artifacts/:id/map`) and the design map's thumbnails it alone
 *    asked for (`DesignCard.thumb`, a link's own counts). A page built for
 *    56 offers a Map that reads a route the hub no longer serves, so it
 *    reloads first.
 * 58: an ask's presentation draws a change to a starting set as its
 *    `setTables` (what joins the set, what leaves it) in place of
 *    `unlisted`, which drew only what leaves. A page built for 57 reads an
 *    `unlisted` the hub no longer sends, so it reloads first.
 * 59: a fleet MCP server's secrets are said as set and never read back: its
 *    `config.env` and `config.headers` carry `{ secret: "set" }` for each
 *    value, and a URL's key is cut from `config.url` and said as
 *    `config.urlSecret` (`GET /api/fleet`, the `fleet_mcp` frame, a
 *    machine's inspection). A page built for 58 reads a value that is no
 *    longer a string, so it reloads first.
 * 60: unchanged on the wire, the hub's routes say what they send: a
 *    trash restore answers its row typed by its kind, a session's,
 *    project's and workspace's times that may be null are strings or
 *    null, and a subagent's delete answers its 404 as a refusal. A page
 *    built for 59 reads the same values, and reloads first.
 * 61: unchanged on the wire, the artifact send route says what it sends: its
 *    404 and 422 answers name the codes the service always sent beside
 *    `no-such-artifact`, `unknown-fields` and `validation`. A page built for
 *    60 reads the same bytes, and reloads first.
 * 62: a delegation's inputs are refused for their size only when the disk
 *    they land on has no room (`work-item-inputs-no-room`), and the 64 MiB
 *    refusal (`work-item-inputs-held-limit`) is gone. A page built for 61
 *    does not know the new code, so it reloads first.
 * 63: the targets a connection reaches (`GET /api/connections/:name/targets`)
 *    take a `search` and answer `more` beside `targets`, the connection
 *    reaching repositories past the first pages. A page built for 62 sends
 *    no `search` and reads the same bytes, and reloads first.
 * 64: the routines page's `more` on the actions list and an ingress view's
 *    `eventsMore` count the older actions and events (numbers, where 63 sent
 *    booleans), and each list takes a `skip` to read them. A page built for
 *    63 reads a number as a flag, so it reloads first.
 * 65: a delegation's or handoff's inputs to or from a machine whose agent
 *    is older than the hub's contract (core runtime.ts `protocolRange`) are
 *    refused (`work-item-inputs-older-build`) until it installs the hub's
 *    build. A page built for 64 does not know the new code, so it reloads
 *    first.
 * 66: a permission ask's `suggestions` and a model's `defaultEffort` and
 *    `supportedEffortLevels` are the provider's own values, passed through
 *    and not enumerated (any JSON values, and plain strings). A page built
 *    for 65 reads them as closed sets the hub may now send values outside,
 *    so it reloads first.
 * 67: a machine that is away is answered 503 `machine-away`, its headers
 *    naming it, where the fleet pushes and sync, an account's sign-out
 *    and a spawn answered 404 or 409 with their own codes, and a
 *    machine's media and a session's image 503 with theirs;
 *    the project's conversation that does not start answers the spawn's own
 *    problem where it answered 502 `caw-failed`, and an attempt whose clone's
 *    design/ is unread 502 `design-clone-unread` where it answered 500. A
 *    page built for 66 reads those answers closed, so it reloads first.
 * 68: three fields nothing read are gone: a session's `keepAlive`
 *    `lastPingUsage`, a Decision rules member's `reach`, and an archived
 *    workspace's `ports`. A page built for 67 may hold them as required,
 *    so it reloads first.
 * 69: every answer about a machine says its cause: away is 503
 *    `machine-away`, naming its machine in the body and the headers, where
 *    a browser's, the stream relay's, a stage's, a page's, a preview's and
 *    a credential move's calls answered their own codes; silent is 504
 *    `machine-silent`, where those and a session's PATCH, generate_image
 *    and agent update answered theirs; a machine's failure is 502, where a
 *    spawn's start answered 422 and a placement 503. A page built for 68
 *    reads those codes and members closed, so it reloads first.
 * 70: a start whose project's starting-set.md does not read is refused
 *    409 `starting-set-unread`, where its session started with everything
 *    installed: a project's requests, an attempt and its retry, a view's
 *    requests and asks may answer it. A page built for 69 does not know the
 *    new code, so it reloads first.
 * 71: the rest of the machine-status rule: a preview's create and show
 *    and a decision page's Make tasks answer a machine away 503, silent
 *    504, its failure 502, and the hub's own causes (a paused machine, a
 *    closed preview, Caw's send not taken, the folder's write) at their own
 *    4xx, where each answered 503 at its own code; an artifact's read
 *    (a stage's failure), a skill's adoption and refetch (a skill the
 *    machine does not have), Caw's turn-off and a continuation's start (no
 *    transcript, no clone) answer new 502, 404, 400 and 409 bodies. A page
 *    built for 70 reads those statuses' bodies closed, so it reloads first.
 * 72: an attempt whose task file's budget line does not read is refused
 *    409 `dispatch-budget-unread`, where it started with no task limit: a
 *    project's requests, an attempt and its retry may answer it. A page
 *    built for 71 does not know the new code, so it reloads first.
 * 73: a provider's routing gains `atLimitUnread` while its saved at-limit
 *    policy can't be read (the fields that don't, short), its `atLimit`
 *    then the restrictive policy. A page built for 72 would show those
 *    values with no reason, so it reloads first.
 * 74: a hook's save takes its `scope` only as one of `user`, `project` or
 *    `local`, where any text was taken and stored. A page built for 73 may
 *    send another, so it reloads first.
 * 75: an attempt whose task file's `outputs:`, `owns:`, `checks:`,
 *    `accounts:` or `waits_on:` line does not read whole (a `waits_on`
 *    entry that names no target included) is refused 409
 *    `dispatch-list-unread`, where it started on what of the line read
 *    (no outputs, fewer owned globs, checks, waits, any account): a
 *    project's requests, an attempt and its retry may answer it. A task
 *    gains `listsUnread`. A start, and the placement preview, on a task
 *    whose `accounts:` line does not read whole are refused 409
 *    `spawn-task-accounts-unread`, where they were placed on any account.
 *    A page built for 74 does not know the new codes, so it reloads first.
 * 76: an artifact goes to the session its maker reports to, and a create
 *    that would land on another maker's of that kind and name, still at
 *    work, is refused 409 `artifact-name-taken`; `to` and its refusal
 *    `artifact-no-parent` are gone. A page built for 75 does not know the
 *    new code, so it reloads first.
 * 77: a page's `patch` takes each RFC 6902 operation as its op's shape:
 *    `from` on a move or copy, `value` on an add, replace or test, neither
 *    on a remove. An op without what it needs is refused 422, where it was
 *    taken and failed as the patch applied. A page built for 76 may send
 *    one, so it reloads first.
 * 78: a Decision rules member is one of three shapes by what it runs as:
 *    an agent (advisor, practice, agent) with its `delegateType`, a member
 *    that runs as none (`delegateType: null`), or one he added whose stored
 *    row doesn't read, with `unread` saying why; editing a member that runs
 *    as nothing is refused 403 `decides-member-runs-nothing`, and one whose
 *    row doesn't read 409 `decides-member-unread`. A page built for 77 reads
 *    a member as one shape and does not know the codes, so it reloads first.
 * 80: a sheet, a served preview and a folder preview are served to the
 *    person from the version their author handed up (`PreviewSource.pin`),
 *    cut as it is handed up; a create or a show that hands one up is
 *    refused when its machine can't cut it (502 `artifact-pin-uncut`, or
 *    the stage's own refusal). A page built for 79 does not know these
 *    refusals, so it reloads first.
 * 81: a session's frames are typed as their harness sends them: a user
 *    frame's role may be `assistant` or `system`, its content any of
 *    Claude's blocks (`HARNESS_BLOCK_TYPES`, an image by a file id), and its
 *    origin any kind Claude Code stamps (`channel`, `task-notification`,
 *    `unclassified`, …); a `peer` origin always names its `from`; a send's
 *    pictures are of a type a provider takes (core `IMAGE_MEDIA_TYPES`),
 *    and an MCP tool hook names its `server` and `tool`. A page built for 80
 *    reads those closed, so it reloads first.
 * 82: a held move names an account a provider refused the session's model
 *    (`HeldReason` `credit`: out of credit for its provider, `access`: the
 *    model not enabled for it). A page built for 81 reads the held reasons
 *    closed, so it reloads first.
 * 83: the hub runs no check of a project's around a landing: a project's
 *    gate (`GET /api/projects/:id/gate`) is no longer served, a work item's
 *    `landed` carries no `gate`, and `finish_item` takes no `ship`. A page
 *    built for 82 asks for a gate the hub no longer serves, so it reloads
 *    first.
 * 84: a ChatGPT session moves to no other ChatGPT plan (core
 *    `isOnePlan`): a held move names another plan as one it can't take
 *    (`HeldReason` `plan`), a routing save that asks ChatGPT for any
 *    strategy but Pinned is refused (400 `chatgpt-pinned-only`), a stall
 *    carries the offer it makes (`StallOffer`), and a continuation's target
 *    may name its account. A page built for 83 reads the held reasons and
 *    the refusal's codes closed, so it reloads first.
 * 85: the board travels as keyed collections with a version: a session's
 *    row, a machine's facts, its live status and its inventory, each by key,
 *    on a `board` frame that names only what moved (`instances_delta` is
 *    gone), and the first frame (`instances`) whole or, for a page that
 *    named the board it holds, only what moved since. A machine carries no
 *    `lastSeenAt` but on its status, and a session's keep-alive no `state`,
 *    only its facts and `nextAt`. A page built for 84 reads none of it, so
 *    it reloads first.
 * 86: a machine's `catalog_moved` carries each moved transcript's facts
 *    (`moved`) and the ones removed (`removed`), no longer their ids alone
 *    (`sessions`). A page drops it either way; the wire's own record names
 *    it, so a page built for 85 reloads first.
 * 87: find in a conversation is read in windows: `GET /api/find/places`
 *    answers how many places there are of each whose (`counts`), one
 *    window of them from `offset` (the newest when none is asked), and how
 *    far the machine's index reaches (`through`), no longer every place
 *    with `more`. A page built for 86 reads `more` and the places whole, so
 *    it reloads first.
 * 88: a states file's weight (`SheetWeight`) is a measurement alone: it no
 *    longer carries `budget`, `over` or `cut`. A page built for 87 reads
 *    `budget` and `over` as required, so it reloads first.
 * 89: a project's delete is refused before anything goes when a machine
 *    would not remove one of its folders (`delete-folder-refused`, 409) or
 *    did not say (`delete-folder-unasked`, 502). A page built for 88 reads
 *    neither code, so it reloads first.
 * 90: a routine may carry a condition that tasks wait on (`routine:<id>`),
 *    and a routine's write and a task's wait are refused under new codes
 *    (`routine-condition-target`, `routine-deadline-unfit`,
 *    `wait-routine-unknown`, `wait-routine-no-condition`,
 *    `wait-routine-no-project`). A page built for 89 reads none of them, so
 *    it reloads first.
 * 91: a task may wait on a date (a wait of kind `time`), and a date written
 *    that the hub does not read is refused as `wait-time-unread`. A page
 *    built for 90 reads neither, so it reloads first.
 * 92: a routine's target may be `command`, a shell command whose exit code
 *    answers its condition, and a routine's write and a workspace's
 *    continue are refused under new codes (`routine-command-no-condition`,
 *    `routine-approved-unread`, `workspace-continue-routine-run`). A page
 *    built for 91 reads none of them, so it reloads first.
 * 93: a machine's refusal of a control may be of kind `commit-gone` (a
 *    workspace's cut again found origin no longer holds its commit, core
 *    workspace/controls.ts `CutCommitGone`). A page built for 92 reads no
 *    such kind, so it reloads first.
 * 94: a design folder (core stage.ts `designOf`) is a component served on
 *    its stage's port, and a page source names no `path` again; a design's
 *    create and update refuse under new codes (`artifact-design-unfit`,
 *    `artifact-design-unread`, `artifact-update-component`). A page built
 *    for 93 opens a design at its page's place, so it reloads first.
 * 95: an artifact's read and create answer its stage without `errors`: a
 *    design graph's compile errors are the answer's own `errors`, said once
 *    (hub component.ts `stageSaid`). A page built for 94 reads a stage
 *    with `errors`, so it reloads first.
 * 96: routines are tasks (Projects spec §5.5): a wait has no kind
 *    `routine` (a wait on a routine is its task's, `tsk-N`, with its stop's
 *    `condition`), a task's list row and read carry its `routine`, a
 *    condition's state may be `asked`, a run's verdict is keep, stop or ask,
 *    and a task's move, wait and tools refuse under new codes
 *    (`task-routine-done-not-run`, `wait-routine-never-ends`,
 *    `task-trigger-not-yours`, `dispatch-routine`). A page built for 95
 *    reads a wait of kind `routine`, so it reloads first.
 * 97: a port preview's create refuses a `serve.cwd` that names no folder
 *    on the session's machine under a new code (`artifact-preview-folder`).
 *    A page built for 96 does not read that refusal, so it reloads first.
 * 98: a port preview's source names no `pin`: it is served live from the
 *    server its workspace or place runs (hub served.ts `servedOf`). A page
 *    built for 97 holds a port source's `pin` to a string, so it reloads
 *    first.
 * 99: a folder preview's source names no `pin`: the hub keeps its files and
 *    serves them itself (hub artifacts/preview-folder.ts); `artifact_update`
 *    takes a folder preview's `dir`, and a preview's create and update
 *    refuse under new codes (`artifact-folder-unfit`,
 *    `artifact-update-not-folder`, `artifact-folder-unread`). A page built
 *    for 98 holds a folder source's `pin` to a string, so it reloads first.
 * 100: a routine's target is never `command`: a check (`check:` and
 *    `check_on:`) gates a routine's runs instead, and a routine's view and
 *    a task's `routine` carry its `check` (core routine-kinds.ts
 *    `RoutineCheckView`). A page built for 99 reads neither, so it reloads
 *    first.
 * 101: a browser's row carries no `originUnread`: a machine no longer gives
 *    up reading a live browser's page, it brings the browser back or calls
 *    it not live (agent front-origin.ts, browsers.ts `reviveBrowser`). A
 *    page built for 100 may read it, so it reloads first.
 * 102: a project carries no `review` (who marks its tasks done is its Who
 *    decides' `done` kind, core decides.ts), a GitHub Project binding no
 *    `map` (each stage takes the Status option named as it, hub
 *    providers github/writes.ts `board.columns`), and binding a tracker
 *    can refuse with `tracker-github-statuses`. A page built for 101 reads
 *    them, so it reloads first.
 * 103: a decision page's writer carries no `heardBy`, and a page's Send,
 *    its note and its Make tasks may answer a 409 of their own: what the
 *    person does on a page whose session ended is a trigger on it (hub
 *    triggers.ts), never the session that delegated it. A page built for
 *    102 may read either, so it reloads first.
 * 104: a project note's line carries no `routineMade`, `designOffer` or
 *    Git LFS offer: what the hub says of a routine or a task's wait is on that
 *    thing's thread, and its offers stand in Needs you (hub
 *    offers-waiting.ts, an `offers.waiting` frame). A page built for 103
 *    draws those offers under the notes, so it reloads first.
 * 105: a session's plan carries no `spec`, `awayUnseen` or `unread`, and
 *    each step names a task or a to-do (`task`, `todo`), its words read
 *    from that record; the person's added step names its record, and
 *    "Create project" files no plan items (`AcceptResult` has no `tasks`
 *    or `unfiled`). A page built for 104 draws a spec and a ring mark
 *    that are gone, so it reloads first.
 * 106: a project carries `cawChangesSettings` in place of
 *    `cawProposesDecides`, and Caw's view `changesSettings` in place of
 *    `proposesDecides`: Caw's settings' one switch lets his sessions change
 *    what his chat and each kind of trigger run as, and Decision rules are the
 *    person's alone. A page built for 105 reads the old fields, so it
 *    reloads first.
 * 107: every route that writes the project folder may answer a 409
 *    `folder-rebase-conflict`: a write made on the files as an older commit
 *    held them is rebased onto HEAD and refused when another commit changed
 *    the same lines (hub project-folder.ts `rebased`). A page built for 106
 *    reads each route's 409 codes closed, so it reloads first.
 * 108: no route answers `folder-rebase-conflict` any more (a memory write
 *    is decided and committed in one turn of the folder's commit queue,
 *    hub project-folder.ts `changeFolderInTurn`); a folder file's read
 *    carries its `sha256`, and the folder editor's write
 *    (`PUT /api/projects/:id/folder/file`, and an area's) names the file
 *    as it read it (`read`: that sha256, or null for none) and answers 409
 *    `folder-file-changed` when it changed since, never writing over it. A
 *    page built for 107 sends no `read`, so it reloads first.
 * 109: an artifact's create and a decision page's statements may answer a
 *    400 `artifact-pick-unsaid`: a pick waiting on the person (a design
 *    graph's directions, a decision page's cards) names where it is made,
 *    `pick` quick or enlarged. No hub answers it any more: a pick with none
 *    named is made in the panel (hub artifacts/service.ts `pickOpened`). A
 *    page built for 108 reads each route's 400 codes closed, so it reloads
 *    first.
 * 110: an `offers.waiting` frame may carry an offer of kind `outsider`, an
 *    outside service's unvouched author's words held on an item no task
 *    links (hub outsiders.ts). A page built for 109 reads the offers'
 *    kinds closed, so it reloads first.
 * 111: an agent's pin reply carries the question it asks as `ask` (an
 *    ask's id, core comments/model.ts) in place of the `asks` flag, an
 *    artifact need's reason is only `answers`, and a session question's
 *    kind is a card or a design graph's pick (core artifact-needs.ts,
 *    session-questions.ts). A page built for 110 reads them closed, so it
 *    reloads first.
 * 112: a member's identity mark (`hue` of `POST /api/decides/members`,
 *    `PUT /api/decides/members/:id` and its picture) is one of the eight
 *    marks (core decides.ts `MARK_HUES`), not any whole number. A page built
 *    for 111 reads it as a number, so it reloads first.
 * 113: a harness may be `agy` (Antigravity, tsk-340), in a trigger's
 *    source and every other value that names a harness. A page built for
 *    112 reads the harnesses closed, so it reloads first.
 * 114: `GET /api/needs-rows` answers only the tasks waiting on the person
 *    by themselves, each `{ key, task, at }`; a session's questions and an
 *    artifact's picks are gathered by the page under their conversation
 *    (core needs-rows.ts). A page built for 113 reads each row's asks, so
 *    it reloads first.
 * 116: the `stored` frame carries Recent's stored list by key (`rows` and
 *    `transcripts`, each upserts and removals), whole only as the socket
 *    opens and after only what moved (core frames.ts `StoredFrame`). A
 *    page built for 115 reads a `stored` list whole, so it reloads first.
 * 117: a parked delegate type proposal names itself `typeProposal`, no
 *    longer `memoryProposal`, and no session runs in the `curator` role
 *    (hub memory.ts, the cut of 2026-11-26). A page built for 116 reads the
 *    old name, so it reloads first.
 * 118: an artifact's create takes `at` (the place its files are read from,
 *    hub places.ts) where it took `workspace` and `machine`, and a create
 *    or a design map may refuse with a place's codes (`place-unreached`,
 *    `place-unnamed`, `place-none`). A page built for 117 reads those
 *    refusals closed, so it reloads first.
 * 119: a task call given another project's task link refuses with its own
 *    code (`task-of-another-project`) where it reused `task-id-unfit`; a
 *    workspace chip reads where it opens from `/api/workspaces/:id/opens`,
 *    which answers for every workspace, where `/item` answered a work item
 *    alone; a page's create reads its `dir` at `at`, and refuses `at`
 *    without `dir` (`artifact-page-at-alone`); a delegate's reach ask is
 *    answered by the person at `/api/delegate-asks/:requestId/answer`. A
 *    page built for 118 reads the new codes closed and asks the gone
 *    route, so it reloads first.
 * 120: an Antigravity session on a Google sign-in runs on its one plan
 *    as a ChatGPT session does (core `isOnePlan`, `routesOnePlan`): a
 *    routing save that asks either for any strategy but Pinned is refused
 *    with `one-plan-pinned-only`, where ChatGPT's was
 *    `chatgpt-pinned-only`. A page built for 119 reads the new code closed,
 *    so it reloads first.
 * 121: a presence beat's reading room says two widths a reply has in each
 *    chat, `measurePx` (its column) and `fullPx` (the turn's whole width),
 *    where it said one, `transcriptPx`. A page built for 120 sends the one
 *    the hub no longer reads, so it reloads first.
 * 122: a task's read lists the sessions a trigger on it started in its
 *    `attempts`, each attempt saying `by` (attempt or trigger), where it
 *    sent them apart as `triggerRuns`; a session row no longer carries
 *    `aboutInstanceId`. A page built for 121 reads `triggerRuns`, so it
 *    reloads first.
 * 123: a canvas's dial sets a story arg alone (`target: { arg }`): the
 *    CSS-variable dial (`target: { cssVar }`) is gone, its values the
 *    person's to tune with Tune (core stage-tune.ts), which a sheet's
 *    write now carries (`tune`) beside a word to the session
 *    (`/tune-told`). A page built for 122 sends and reads the old target,
 *    so it reloads first.
 * 124: a work item's summary drops `dismissedAt`, `dismissReason` and
 *    `replacedBy`: every ended item (done, cancelled, failed) leaves the
 *    tray after its hold, and a queued delegate that leaves the queue
 *    without starting is said `cancelled` with its `endedAt`. A page built
 *    for 123 keeps a withdrawn queued chip, so it reloads first.
 * 125: an acceptance criterion's `met`, as a work item's statement of it
 *    carries it, may be "not shown yet" (only the landed work can show
 *    it) beside true and false. A page built for 124 reads a boolean, so
 *    it reloads first.
 * 126: a project's suggestions (`suggestions.changed`, a stages read's
 *    `suggestions`) are one set from its folder's suggestions.md, and one
 *    sent goes (`POST /api/projects/:id/suggestions/sent`); the starters
 *    (`starters.changed`, `POST …/starters/outcome`) are gone. A page built
 *    for 125 reads starters, so it reloads first.
 * 127: a story no longer carries `judgeAt`: the design graph switches to
 *    every story's own width as he steps to it. A page built for 126
 *    reads it, so it reloads first.
 * 129: a found conversation's `children` drops `needsYou`: what a
 *    delegate puts to the person marks the conversation at the top of its
 *    chain alone (core activity.ts `shownNeedingYou`). A page built for
 *    128 reads the count, so it reloads first.
 * 130: a project's row drops `newestTask`: a project's Caw is named by its
 *    own title as every session is. A page built for 129 reads it, so it
 *    reloads first.
 * 131: a return's recap stands over its session's composer until the person
 *    puts it away (frames `return_recap` and `return_recaps`), and its
 *    transcript line carries the recap whole (`recap`) where it named the
 *    line its button woke the session by (`recapLine`, `recapWoke`). A page
 *    built for 130 draws that button on the line, so it reloads first.
 * 132: an `offers.waiting` frame may carry an offer of kind `place`, where
 *    a project's work runs, asked while some of it waits for a folder (hub
 *    place-question.ts); an attempt and a routine's run carry the folder
 *    picked for them and why (`place`, core work-place.ts). A page built
 *    for 131 reads the offers' kinds closed, so it reloads first.
 * 133: the card over a session's composer on the person's return is the
 *    note its session wrote (core away-note.ts), told by frames
 *    `away_note` and `away_notes`, in place of the hub's recap (frames
 *    `return_recap` and `return_recaps`), and a transcript carries no recap
 *    line. A page built for 132 reads the recap frames, so it reloads
 *    first.
 * 134: a work item carries no `heldAsleepAt` any more: a delegate asleep
 *    past a day is woken as any other is (hub work-items.ts `wakeOrFail`),
 *    so no hold is that rule's. A page built for 133 reads the field, so it
 *    reloads first.
 * 135: a shape a view tells of a design's drawing at rest names who drew it
 *    and the build it drew (core stage.ts `SaidShape`), and is refused
 *    without them. A page built for 134 tells neither, so it reloads first.
 * 136: a preview's frame says no `underHead`: every page's frame runs under
 *    the panel's head, and takes the head's room itself (preview overlay
 *    `takeHeadRoom`). A page built for 135 may read it, so it reloads first.
 * 137: a session's process may have ended by itself (`EndedBy` `itself`: an
 *    OpenCode server that crashed). A page built for 136 reads who ended it
 *    closed, so it reloads first.
 * 138: how a workspace was made again (core injected.ts `CheckoutMove`) says
 *    what could not be put back (`left`), and has a kind `remade`, a folder
 *    workspace's. A page built for 137 reads two kinds closed, so it reloads
 *    first.
 * 139: a continuation that waits for its session's work names no moment it
 *    goes on by (`ContinuationJob` `waiting.until`): it waits however long
 *    that runs. A page built for 138 is promised one, so it reloads first.
 * 140: a task's to-do is never an offered one (core plan.ts `TaskTodo` has no
 *    `proposed`). A page built for 139 requires it, so it reloads first.
 * 141: a story names no list its record sets were cut from (core stage.ts
 *    `Story` has no `records`): a list has its row count and Long names on
 *    the Controls face. A page built for 140 requires it, so it reloads
 *    first.
 * 142: an attempt's result (`task_result`, core deliverables.ts
 *    `AttemptResult`) has no `artifacts`: what an attempt made is its work
 *    item's (`GET /api/work-items/:id/made`, core linked.ts). A page built
 *    for 141 requires them, so it reloads first.
 * 143: a follow-up, a retry or a `from` is refused as `workspace-copy-broken`
 *    when what stands in its workspace is no copy of it any more. A page
 *    built for 142 reads those refusals closed, so it reloads first.
 * 144: the fields and routes kept for an app build nobody can run are gone:
 *    a plan's `source`, a decisions list's `graph`, an option's `line` and
 *    `cost`, a project's `remote`, `appleGate` and its places' `held`, a
 *    cap's `inherited`, a compaction policy's `beforeMove`, a rebalance's
 *    `running` and `continued`, a `continued` line's `preparedAtPct`, a work
 *    item's `byPerson`, an ingress's `github.repo` and `github.resources`,
 *    the `pipeline` block page, and `/api/machines/ssh`. A page built for 143
 *    may read one, so it reloads first.
 * 145: every web answer of the hub's says its wire ({@link HUB_WIRE_HEADER}).
 *    A page built for 145 takes an answer without it for another server's
 *    once it knows its hub is on 145 or later.
 * 146: a routing save names its compaction policy's `coldMove` and `fileRoom`,
 *    as every page has since 84.
 * 147: what a workspace did not get back is said without the mark of what was
 *    noted for an older build, which its machine now settles by name.
 * 148: the bytes are 147's. The record says what four answers always held,
 *    which it wrote as any object: `/api/pulses`, `/api/handoffs`, a machine's
 *    `/api/binary-updates/machines` state and the fleet's `unpushable` words.
 * 149: a machine names every stage it holds in one frame as it registers
 *    (core stage.ts `StagesFrame`), in place of a frame for each.
 * 150: a take-over is refused, and a machine's refusal says so, when a
 *    sign-in's page opens elsewhere in the browser of those who keep it
 *    (core browser.ts `SignInPageMoved`).
 * 151: a machine's refusal says so, typed, when a harness's stored
 *    conversations can't be read (core frames.ts `ControlRefusal`
 *    `store-unread`), and a notice in Needs you names the store that
 *    deletions wait for (core fleet-watch.ts `FleetWatchNotice.store`).
 * 152: words sent to go on from a summary of a project's conversation are
 *    answered with where they go instead when it takes them another way
 *    (hub caw-ask.ts `continued`), which an older page would read as sent.
 * 153: a browser on its way says it downloads its Chromium, where an older
 *    page knows only the steps of an image (core browser.ts
 *    `BrowserRow.progress`), and one that failed what the person does about it.
 *
 * Two things hold across every version, because an older page finds its way
 * out through them: the snapshot is `kind: "instances"`, and it carries
 * `protocol`.
 */
export const WIRE_PROTOCOL = 153;

/**
 * The hub's wire on each web answer it gives, whatever the answer (a refusal,
 * a file, no body): it says the hub gave it, where a sign-in page or a captive
 * network in between carries none, and which version's shapes its data has
 * (`openapi:check` fails a change to an answer an older page could not read
 * unless {@link WIRE_PROTOCOL} rises).
 */
export const HUB_WIRE_HEADER = "x-cawco-wire";
/** The first wire whose hub says it on its answers ({@link HUB_WIRE_HEADER}). */
export const WIRE_SAID_SINCE = 145;

/**
 * The dashboard socket's address parameter a page names the board it holds
 * by, as `<hubRun>:<version>` (core frames.ts `InstancesFrame`): the hub
 * answers its first frame with what moved since that version, or the board
 * whole when it holds no record that far back or runs another run.
 */
export const BOARD_HELD_PARAM = "board";

/** The board a page holds, as {@link BOARD_HELD_PARAM} names it. */
export const boardHeld = (hubRun: string, version: number): string =>
  `${hubRun}:${version}`;

/** {@link BOARD_HELD_PARAM}'s value read; undefined when it names no board. */
export const readBoardHeld = (
  value: unknown
): { hubRun: string; version: number } | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  const at = value.lastIndexOf(":");
  const version = Number(value.slice(at + 1));
  return at > 0 && Number.isSafeInteger(version) && version >= 0
    ? { hubRun: value.slice(0, at), version }
    : undefined;
};

/**
 * What a session's stream carries: the changes each frame made to its
 * transcript, as the hub built them (`transcript-types.ts`), and its preview's
 * state. Raw frames never reach a dashboard; the hub folds them.
 */
export type SessionStreamFrame =
  | (Extract<import("./frames").FramePayload, { kind: "frame" | "send" }> & {
      keepAlive: true;
    })
  | import("./transcript-types").TranscriptStreamFrame
  | Extract<import("./frames").FramePayload, { kind: "preview" }>;

/**
 * Whether `value` is a frame a session's stream carries
 * ({@link SessionStreamFrame}), by its kind: a transcript's changes, its
 * preview's state, or a keep-alive's own frame or send. What else it
 * carries is read where its kind is handled.
 */
export const isSessionStreamFrame = (
  value: unknown
): value is SessionStreamFrame => {
  if (!isRecord(value)) {
    return false;
  }
  switch (value.kind) {
    case "transcript":
      return (
        typeof value.instanceId === "string" && Array.isArray(value.events)
      );
    case "preview":
      return true;
    case "frame":
    case "send":
      return value.keepAlive === true;
    default:
      return false;
  }
};

/**
 * One event on a session's canonical stream. `seq` is hub-assigned, monotonic
 * per session, starting at 1 — and NO GAP is ever delivered: a client that
 * observes `seq > lastSeq + 1` re-subscribes with `afterSeq = lastSeq` instead
 * of applying the delta.
 */
export interface SessionStreamEvent {
  frame: SessionStreamFrame;
  seq: number;
  /** The instance id — what the dashboard calls a viewId. */
  sessionId: string;
}

/**
 * Client → hub. `afterSeq` present is a resume ("I have up to here — replay the
 * rest"): a client sends it with the `seq` its transcript page was read at, and
 * when a delta skips a seq on the same socket. Absent is a fresh join ("start
 * me from now").
 *
 * Never across a connection: the hub numbers a session's stream in memory,
 * from 1 again when its process restarts, so a cursor from the socket before
 * may name another process's events. A client that reconnects reads each
 * transcript it follows again, and that read's page subscribes it.
 */
export interface StreamSubscribe {
  afterSeq?: number;
  sessionId: string;
  type: "stream.subscribe";
}

/**
 * Client → hub: this socket no longer follows the session, so the hub sends
 * it none of the session's events from here on. Sent when nothing the client
 * shows on that socket follows the session any more (every pane, the peek,
 * a delegate card); a `stream.subscribe` follows it again. A session the
 * socket does not follow is no change. The session's plan, when the socket
 * follows it alone (`plan.follow`), is not this message's.
 */
interface StreamUnsubscribe {
  sessionId: string;
  type: "stream.unsubscribe";
}

/**
 * Hub → client when the requested gap is inside its ring: events contiguous
 * ascending from `afterSeq + 1`. The client applies them in order, then
 * follows live deltas.
 */
export interface StreamBacklog {
  events: SessionStreamEvent[];
  sessionId: string;
  type: "stream.backlog";
}

/**
 * Hub → client when the gap is unrecoverable (older than the ring holds):
 * an honest refusal, never a partial replay. The client reads the newest
 * transcript page again and resumes from the `seq` it carries.
 */
export interface StreamReset {
  nextSeq: number;
  sessionId: string;
  type: "stream.reset";
}

/** Hub → client, live fan-out of one sequenced event. */
export interface StreamDelta {
  event: SessionStreamEvent;
  type: "stream.event";
}

/** The operations a command envelope can carry — 1:1 with existing relay ops. */
export type CommandKind =
  | "send"
  | "send.withdraw"
  | "permission.answer"
  | "interrupt"
  | "set-model"
  | "set-permission-mode"
  | "set-effort";

/**
 * Client → hub: an operator action as a durable, trackable object rather than
 * a fire-and-forget call. `commandId` is client-generated and unique per
 * submission; `payload` is exactly what the corresponding legacy relay
 * operation takes today.
 */
export interface CommandEnvelope {
  commandId: string;
  kind: CommandKind;
  machineId: string;
  payload: unknown;
  sessionId: string;
  type: "command";
}

/** Every stage an ack says a command reached ({@link CommandAck}). */
export const COMMAND_ACK_STAGES = ["accepted", "applied", "failed"] as const;
export type CommandAckStage = (typeof COMMAND_ACK_STAGES)[number];

/**
 * Hub → client, the command's lifecycle:
 * - `accepted` — validated, the target daemon reachable, dispatched;
 * - `applied`  — the daemon confirmed, where its protocol carries a
 *   confirmation today; where it does not, the hub stops at `accepted` and
 *   the stream event reflecting the change is the proof of application;
 * - `failed`   — terminal, with the reason a human can read.
 */
export interface CommandAck {
  commandId: string;
  outcome?: "withdrawn" | "started";
  reason?: string;
  stage: CommandAckStage;
  type: "command.ack";
}

/**
 * Client → hub, and the hub's answer, the same shape: "are you there?" and
 * "yes", sent at once. A client sends one every
 * {@link HEARTBEAT_INTERVAL_MS}; when nothing at all arrives on the socket
 * within {@link HEARTBEAT_DEADLINE_MS} of it, the socket is dead though open
 * (a frozen hub, a dropped route that sent no FIN), and the client closes it,
 * reconnects and reads again. Application messages, not WebSocket pings:
 * URLSession rejects the pong Bun sends on a permessage-deflate socket
 * (NSPOSIXErrorDomain 100, "Protocol error"), so no client sends a ping.
 */
export interface StreamHeartbeat {
  type: "heartbeat";
}

/** How often a client asks the hub whether the socket is alive. */
export const HEARTBEAT_INTERVAL_MS = 20_000;

/** How long after asking a client waits for anything at all before calling the socket dead. */
export const HEARTBEAT_DEADLINE_MS = 10_000;

/**
 * Everything the stream protocol can put on the dashboard socket.
 * @public No module imports it: packages/hub/scripts/wire-compat.ts finds it
 * by the socketFrame tag below.
 *
 * @socketFrame fromHub
 */
export type StreamServerMessage =
  | StreamBacklog
  | StreamReset
  | StreamDelta
  | CommandAck
  | StreamHeartbeat
  | PlanSnapshot
  | PlanDelta;
/** @socketFrame toHub */
export type StreamClientMessage =
  | StreamSubscribe
  | StreamUnsubscribe
  | StreamHeartbeat
  | CommandEnvelope
  | PlanFollow
  | PlanResync;

// ---------------------------------------------------------------------------
// The ingest ledger (sessiond design §7): joining sessiond's per-child line
// sequence to this protocol's per-session `seq`.
// ---------------------------------------------------------------------------

/**
 * Where a frame came from: the sessiond line it was derived from, named by the
 * daemon's per-boot `epoch` and that line's `srcSeq`.
 *
 * Optional on the `frames` message: a frame that no sessiond line produced
 * (opencode's and pi's) carries none.
 * The dashboard never sees `srcSeq` and sessiond never sees the hub's `seq` —
 * this is the only place the two sequences touch.
 */
export interface FrameProvenance {
  srcEpoch: string;
  srcSeq: number;
}

/** `register`'s ack, with the ledger the returning agent reattaches against. */
export interface RegisterAckPayload {
  /**
   * The dashboard's ports: `hub`, where the hub's computer serves it to the
   * network (hub config.ts `DASHBOARD_PORT`), and `local`, its port on every
   * computer's loopback (core `localDashboardPort`). The agent serves `local`
   * on its own loopback, carried to the hub's `hub` (agent hub-loopback.ts),
   * with {@link previewPorts}.
   */
  dashboardPorts: { hub: number; local: number };
  /**
   * The hub's delivery mark for each instance the register names
   * ({@link DeliveryMark}): the agent sends again what it has past it.
   * Every heartbeat's ack carries them again, and the agent lets go of what
   * they cover.
   */
  delivered?: Record<string, DeliveryMark>;
  /**
   * Of those, each whose end was asked (a stop, a discard) and confirmed by
   * its machine: what it left running there ends. A hub from before this
   * names none.
   */
  ended?: string[];
  /**
   * The ids sessions of this machine had before they went on in a new
   * conversation (hub db/instances.ts `formersOn`), those {@link instances}
   * names left out: what the machine keeps under one (the files other
   * sessions handed it, agent inputs.ts `sweepInputs`; the containers it
   * started, session.ts `sweepContainers`) is still that session's. A hub from before this names none, and nothing is swept.
   */
  former?: string[];
  /**
   * Every origin the hub's git remote answers at (`http://<name>:<port>`, a
   * name for each of its hostnames, tailnet names and addresses): a clone
   * whose `origin` is under any of them, `/git/`, is a repository of this
   * hub's, whatever address it was made by (agent git-credential.ts
   * `hubOriginOf`). Each machine reaches the hub by the address it found it
   * at, and a clone's origin names the address of the machine that made it:
   * read as an outside remote, another machine's create sent it no
   * credential, and the hub refused it ("This remote takes a CawCo machine
   * or session credential", 2026-10-20).
   */
  gitOrigins: string[];
  /**
   * Whether this machine is the hub's own computer: its machine id is the
   * hub's (hub server.ts `isHubMachine`: "an agent registered under it shares
   * the hub's disk"). The agent's loopback carries nothing there (agent
   * hub-loopback.ts): the dashboard's own socket listens on the loopback port.
   */
  hostsHub: boolean;
  /**
   * This hub process, random at its start: an agent that last saw another
   * epoch knows the hub restarted since, and that every connection a harness
   * held to it (OpenCode's MCP streams) went with it.
   */
  hubEpoch: string;
  /**
   * Per instance id: an instance with no mark follows from head, or, with
   * its turn among {@link turnsOpen}, from that turn's end.
   */
  ingested: Record<string, IngestMark>;
  /**
   * Every instance id this hub has a row for on the machine, whatever its
   * state. The machine removes what it kept for any other session to be
   * reattached (its browser door, agent browser/door.ts
   * `sweepBrowserDoors`): a session forgotten while the machine was away.
   */
  instances: string[];
  /**
   * The machine's credential for the hub's git remote (`/git/…`, HTTP Basic
   * `<machineId>:<credential>`), minted for this connection and replaced on
   * the next. The machine keeps it in memory only and hands it to git per
   * command through env-only config; it is never written, logged or put in
   * a session's environment.
   */
  machineCredential: string;
  /**
   * This hub names every conversation it has of the machine, as it connects
   * and every hour (session/controls.ts `CONTROL_NAME_CONVERSATIONS`,
   * `CONTROL_KEEP_CONVERSATIONS`): until it has, no conversation is said to be
   * gone. It came with the hub's wait for a place that is away (core
   * relaunch.ts `FailureKind` `store-unread`, and `folder-gone` of a work
   * item; hub places-back.ts), so it says that too. A hub from before this
   * says nothing: its machines wait for no such word, and tell it of such a
   * failure in a kind it knows (agent hub-takes.ts).
   */
  namesConversations?: true;
  ok: true;
  /**
   * The asks this hub holds open of each session the agent is about to take
   * back, by request id: one its process still waits on is raised again
   * under the id it is held by, whatever this build would name it, so the
   * hub knows it as the same ask. Absent from a hub of an earlier build.
   */
  parkedAsks?: Record<string, string[]>;
  /**
   * The hub's own preview origins (core hub-previews.ts): what a workspace's
   * relay on this machine dials from the host, past the boundary's refusal of
   * the owner's network. Absent from a hub from before it: no workspace then
   * reaches one.
   */
  previewOrigins?: HubPreviewOrigins;
  /** The ports the hub's preview listeners take (hub config.ts `PREVIEW_PORTS`), served on the agent's loopback beside {@link dashboardPorts}. */
  previewPorts: { first: number; last: number };
  /**
   * Of the credentials the register named by hash (agent daemon.ts
   * `RegisterPayload.credentialHashes`), the ones this hub has revoked, or
   * never issued: they grant nothing here, so the machine's redaction store
   * lets them go (agent redaction.ts `forgetRevoked`). Absent from a hub
   * from before it, and when the register named none.
   */
  revokedCredentials?: string[];
  /**
   * The fleet's session limits ({@link import("./protocol").SessionLimits}), so
   * the first process the machine starts after it connects runs under them.
   * Every heartbeat's ack carries them again.
   */
  sessionLimits?: import("./protocol").SessionLimits;
  /**
   * Every Claude session this hub has a row for on the machine, each with
   * the account its row runs on (null for none). The machine carries each
   * one's data into that account's dir (core paths/claude.ts `sessionConfigDir`)
   * once its account sweep is done, leaving any whose process runs: data a
   * row's account change left in another dir is where its row says after
   * every start of the machine's agent.
   */
  sessions?: CarrySessionRequest[];
  /**
   * This connection came through the machine's SSH forward (hub
   * ssh-door.ts), so the agent reaches the hub at that forward alone: its
   * loopback carries the dashboard and every preview port to the forward,
   * each request naming the hub's port it is for (core ports.ts
   * `HUB_PORT_HEADER`). Absent on any other connection.
   */
  sshForward?: true;
  /**
   * The tailnet name and addresses the hub serves HTTPS on, while it does
   * ({@link TailnetServing}); every beat's ack carries it again, so the
   * agent's loopback follows HTTPS starting, stopping and moving.
   */
  tailnetHttps?: TailnetServing;
  /**
   * The hub relaunches a session its agent asks it to with core harness.ts
   * `CREDENTIAL_RELAUNCH`. Absent from a hub that doesn't know that ask, which
   * would hand it on to the session's screens. It goes with THE OLD WAY
   * (agent session-credential.ts).
   */
  takesCredentialRelaunch?: true;
  /**
   * Of the sessions the machine holds, those whose turn the hub never heard
   * end: one whose process says its turn is over ended it while nobody
   * listened, and its machine says that end again (agent session.ts
   * `#adoptClaimed`). Absent from a hub from before it was said.
   */
  turnsOpen?: string[];
  /**
   * Of the account stores the machine named at register (`accountStores`),
   * the ids of accounts this hub removed: removed while the machine was
   * offline, or joined into another. The machine signs each out with its
   * harness's own logout and deletes it. An id the hub has is never named,
   * and nor is one it has no record of removing (a hub whose database was
   * wiped or restored from an older copy has never heard of real accounts).
   */
  unknownAccounts?: string[];
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  isRecord(value) ? value : undefined;

/**
 * A frame's provenance, read from either the envelope or its payload.
 *
 * Both are accepted on purpose: the fields are additive, and which object
 * carries them is the sender's business — an agent that stamps the payload it
 * hands its socket writer and one that stamps the envelope mean the same
 * thing. Anything malformed reads as absent, never as seq 0: an invented mark
 * is the one outcome the ledger exists to forbid.
 */
export const readProvenance = (
  message: unknown
): FrameProvenance | undefined => {
  const outer = record(message);
  if (!outer) {
    return undefined;
  }
  for (const source of [outer, record(outer.payload)]) {
    if (!source) {
      continue;
    }
    const { srcEpoch, srcSeq } = source;
    if (typeof srcEpoch !== "string" || srcEpoch.length === 0) {
      continue;
    }
    if (typeof srcSeq !== "number" || !Number.isInteger(srcSeq) || srcSeq < 1) {
      continue;
    }
    return { srcEpoch, srcSeq };
  }
  return undefined;
};

/** A frame's delivery stamp ({@link DeliveryMark}), read off its payload; malformed reads as absent. */
export const readSent = (message: unknown): DeliveryMark | undefined => {
  const sent = record(record(record(message)?.payload)?.sent);
  const epoch = sent?.epoch;
  const seq = sent?.seq;
  return typeof epoch === "string" &&
    epoch.length > 0 &&
    typeof seq === "number" &&
    Number.isInteger(seq) &&
    seq > 0
    ? { epoch, seq }
    : undefined;
};

/**
 * AT MOST ONCE, per (instanceId, agent epoch, seq): whether the hub already
 * took this frame. Asked by the hub before sequencing, beside
 * {@link alreadyIngested}.
 */
export const alreadyDelivered = (
  mark: DeliveryMark | undefined,
  sent: DeliveryMark | undefined
): boolean =>
  sent !== undefined &&
  mark !== undefined &&
  mark.epoch === sent.epoch &&
  sent.seq <= mark.seq;

/**
 * THE HONEST-LOSS RULE (design §7), as one function both ends read.
 *
 * The cursor a reattaching agent subscribes with: the hub's own mark when it
 * was minted under the epoch of the child running NOW (one process under one
 * sessiond boot), and `undefined` — follow from head, replay nothing — in
 * every other case. A mark from another process or a sessiond that has since
 * restarted names lines of another ring; no entry says nothing was ever taken
 * of this one, or that a hub from before 2026-12-26 forgot. Inventing history
 * to fill either is the failure this rule exists to prevent; the end of a
 * turn the hub still has open is no invention, and is said (agent
 * take-back.ts `takeBackFrom`).
 */
export const resumeCursor = (
  epoch: string | undefined,
  mark: IngestMark | undefined
): number | undefined =>
  mark !== undefined && epoch !== undefined && mark.epoch === epoch
    ? mark.srcSeq
    : undefined;

/**
 * AT MOST ONCE, per (instanceId, epoch, srcSeq): whether this line has already
 * become a frame at the hub. The agent asks it before forwarding and the hub
 * asks it before sequencing — the same predicate on both sides, so the two can
 * only ever agree on what a duplicate is.
 */
export const alreadyIngested = (
  mark: IngestMark | undefined,
  provenance: FrameProvenance | undefined
): boolean =>
  provenance !== undefined &&
  mark !== undefined &&
  mark.epoch === provenance.srcEpoch &&
  provenance.srcSeq <= mark.srcSeq;
