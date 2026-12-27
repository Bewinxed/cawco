import { posix } from "node:path";
import { heldOnPerson, shownNeedingYou } from "@cawco/core/activity";
import type { SendAttachment } from "@cawco/core/attachments";
import {
  imageBlockOf,
  isImageMediaType,
  type TurnImage,
} from "@cawco/core/attachments";
import { picturesAfter } from "@cawco/core/comments/deliver";
import type { ControlReply } from "@cawco/core/control-replies";
import type { ControlArgs, ControlName } from "@cawco/core/control-table";
import { asksThroughOf, controllerOf } from "@cawco/core/controller";
import type { HubEnvelope } from "@cawco/core/envelopes";
import { ARTIFACT_ORIGIN } from "@cawco/core/harness/kinds";
import {
  artifactCommentsNotice,
  artifactErrorsNotice,
  artifactHandedNotice,
  artifactResponsesNotice,
  parseArtifactComments,
  parseArtifactResponses,
} from "@cawco/core/injected";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  ENDED_STATUSES,
  type InstanceRow,
  type SendPayload,
} from "@cawco/core/protocol";
import { artifactLink } from "@cawco/core/references";
import { relaunchOf } from "@cawco/core/relaunch";
import { shortId } from "@cawco/core/short-id";
import { secondsOf } from "@cawco/core/time";
import { transcriptUserText } from "@cawco/core/transcript-rules";
import { unhandled } from "@cawco/core/unhandled";
import { waitArtifact } from "@cawco/core/wait-targets";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { wroteLinesOf } from "@cawco/core/words/comment-lines";
import { noticeWords } from "@cawco/core/words/notices";
import { workWords } from "@cawco/core/words/work";
import {
  CONTROL_REPO_ROOT,
  type WorkspaceRef,
} from "@cawco/core/workspace/controls";
import { byWorkspaceIdKind, workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Effect } from "effect";
import { ElysiaStatus, problem } from "elysia";
import type { ArtifactServiceDeps } from "./artifacts/deps";
import { designFolderOf } from "./artifacts/design-folder";
import type { NotesSaid } from "./artifacts/notes-said";
import type { MarksDelivery, MarksOutcome, StageAt } from "./artifacts/shapes";
import { artifactTaker, takesNoInput } from "./artifacts/taker";
import { stagePlaceRef } from "./caw";
import { ARTIFACTS_ROOT } from "./config";
import type { ArtifactRow } from "./db/artifacts";
import type { SentMessageRow } from "./db/sends";
import { lostWords } from "./design-revive";
import type { HubContext } from "./hub-context";
import { ARTIFACT_ERRORS_ORIGIN, ARTIFACT_HANDED_ORIGIN } from "./hub-words";
import type { HubTimer } from "./lifetime";
import { awayProblem, silentProblem } from "./machine-answers";
import { machineName } from "./machine-name";
import { externalizeImages } from "./media";
import { placeRefOf } from "./place-ref";
import { sendMode } from "./sends";
import type { Carried, TriggerEvent } from "./trigger-event";
import type { Routed } from "./triggers";
import { turnAskersOf } from "./turn-askers";
import { unreachable } from "./unreachable";
import { isLive } from "./work-item-state";
import type { DiscardAsked, Discarded } from "./workspace-discards";
import { isHostFolder } from "./workspaces";

/** What a session whose process a signal killed is told of the turn that kill cut. */
/** A sentence's closing full stop, taken off to set it inside another. */
const CLOSING_STOP = /\.$/u;

/** Why a send no session took wasn't, where its record says nothing. */
const NOT_TAKEN = "The session didn't take them.";

/** The person's marks were refused with earlier unread ones folded in: nothing of the step that took those back stands. */
class FoldRefused extends Error {
  readonly withdrawn: readonly { row: SentMessageRow }[];
  constructor(why: string, withdrawn: readonly { row: SentMessageRow }[]) {
    super(why);
    this.name = "FoldRefused";
    this.withdrawn = withdrawn;
  }
}

/** The pictures and files a trigger carries beside its words; nothing for one of words alone. */
const carrying = (
  images: MarksDelivery["images"],
  attachments: MarksDelivery["attachments"]
): Pick<TriggerEvent, "carried"> =>
  images.length > 0 || attachments.length > 0
    ? {
        carried: {
          ...(images.length > 0 ? { images } : {}),
          ...(attachments.length > 0 ? { attachments } : {}),
        },
      }
    : {};

/** Who took a trigger, as the writer's line names them: the session that heard it, or why it waits. */
const heardBy = (routed: Exclude<Routed, { to: "lost" }>): string =>
  routed.to === "owner" || routed.to === "fresh"
    ? routed.instanceId
    : routed.why;

/** A delivery no session takes, since the one it is for has ended. */
const HAS_ENDED = {
  ok: false,
  ended: true,
  reason: noticeWords.sessionEnded,
} as const satisfies MarksOutcome;

export type ArtifactEventsContext = Pick<
  HubContext,
  | "anchors"
  | "artifactLane"
  | "changing"
  | "db"
  | "decisions"
  | "awaySends"
  | "deliverSend"
  | "hubAsks"
  | "inputRefusal"
  | "machineCalls"
  | "triggers"
  | "leftoverWords"
  | "lifetime"
  | "ownMachineIdRead"
  | "pending"
  | "publishSend"
  | "registry"
  | "sentFrame"
  | "sessionName"
  | "stepWaits"
  | "tasks"
  | "oweBack"
  | "withdrawOwed"
  | "withdrawPending"
  | "workItems"
  | "workspaceArchived"
>;

/** Why a stage is not asked: the machine its tree is on is away. */
const STAGE_AWAY =
  "The workspace's machine isn't connected to the hub, so its stage can't be reached.";

export const createArtifactEvents = (ctx: ArtifactEventsContext) => {
  /**
   * The person's word on an artifact, to its session: one event of origin
   * {@link ARTIFACT_ORIGIN}, never their bubble. Their picks' Send is a
   * notice to read them (core `artifactResponsesNotice`); their pins, replies,
   * resolves and ink go on the same Send as a notice that carries them (core
   * `artifactCommentsNotice`). A session hears one of each per artifact at a
   * time: one it has not read yet is withdrawn and the new one stands in its
   * place ({@link withdrawPending}, `replaces`), what the withdrawn one said
   * folded in (the earlier `since`; the earlier pins and pictures first). One
   * it already read is not repeated. Each artifact's events settle one after
   * another.
   */
  const artifactEvents = makeKeyedLock();
  /** The base64 pictures a held send's envelope carries, in order. */
  const picturesOf = (
    whole: Pick<HubEnvelope<"send">, "payload"> | null
  ): TurnImage[] => {
    const content = whole ? whole.payload.message.message.content : "";
    return typeof content === "string"
      ? []
      : content.flatMap((block) => {
          if (block.type !== "image" || block.source.type !== "base64") {
            return [];
          }
          // The hub made these blocks of the pictures a send carried, each
          // of a type a turn can carry.
          const { data, media_type: mediaType } = block.source;
          return isImageMediaType(mediaType) ? [{ data, mediaType }] : [];
        });
  };
  /** The texts and files a stored send carried (`SendPayload.attachments`). */
  const attachmentsOf = (
    whole: Pick<HubEnvelope<"send">, "payload"> | null
  ): SendAttachment[] => whole?.payload.attachments ?? [];
  /** The session's unread artifact events `same` names (by its words), in order: each one's record, words, pictures, texts and files. */
  const unreadEvents = (
    instance: InstanceRow,
    same: (text: string) => boolean
  ) =>
    ctx.db.sendsIn(instance.id, ["pending"]).flatMap((row) => {
      const { body } = row;
      const text = transcriptUserText(body.message) ?? "";
      return body.origin?.kind === "system" &&
        body.origin.name === ARTIFACT_ORIGIN &&
        same(text)
        ? [
            {
              row,
              text,
              images: picturesOf(row.envelope),
              attachments: attachmentsOf(row.envelope),
            },
          ]
        : [];
    });
  /** An unread event that could not be taken back stands: the log says why. */
  const stands =
    (artifact: ArtifactRow, uuid: string) =>
    (error: unknown): void =>
      console.warn(
        `[artifacts] ${artifact.name}: its unread event ${uuid} could not be withdrawn, so it stands: ${error instanceof Error ? error.message : String(error)}`
      );
  /**
   * An artifact event's payload to `instance`: its words, its pictures
   * first, the texts and files it carries, the unread event it replaces,
   * and its origin: the person's act on the artifact (core
   * `ARTIFACT_ORIGIN`), else the hub's own word: a delegate handed it up,
   * or its sheet's stage reports compile errors alone.
   */
  const artifactEventPayload = (
    instance: InstanceRow,
    text: string,
    images: TurnImage[],
    replaces: string | undefined,
    attachments: SendAttachment[] = [],
    origin: string = ARTIFACT_ORIGIN
  ): SendPayload => ({
    instanceId: instance.id,
    ...(attachments.length > 0 ? { attachments } : {}),
    message: {
      type: "user",
      uuid: crypto.randomUUID(),
      message: {
        role: "user",
        content:
          images.length === 0
            ? text
            : [...images.map(imageBlockOf), { type: "text" as const, text }],
      },
      parent_tool_use_id: null,
      origin: { kind: "system", name: origin },
      ...(origin === ARTIFACT_ORIGIN ? { personSaid: wroteLinesOf(text) } : {}),
      ...(replaces ? { replaces } : {}),
    },
  });
  /** One artifact event to its session, through the one send path: its record. */
  const sendArtifactEvent = (
    instance: InstanceRow,
    text: string,
    images: TurnImage[],
    replaces: string | undefined,
    attachments: SendAttachment[] = [],
    origin: string = ARTIFACT_ORIGIN
  ) =>
    ctx.deliverSend({
      verb: "send",
      machineId: instance.machineId,
      instanceId: instance.id,
      payload: artifactEventPayload(
        instance,
        text,
        images,
        replaces,
        attachments,
        origin
      ),
    });
  /**
   * An artifact event that reached no one, kept in the session's
   * transcript as the send path keeps one it refused: its line (core
   * `ARTIFACT_RESPONSES`) reads "not sent", `reason` under it.
   */
  const recordUndelivered = (
    instance: InstanceRow,
    text: string,
    images: TurnImage[],
    reason: string,
    attachments: SendAttachment[] = [],
    origin: string = ARTIFACT_ORIGIN
  ) => {
    const payload = artifactEventPayload(
      instance,
      text,
      images,
      undefined,
      attachments,
      origin
    );
    ctx.publishSend(
      ctx.db.recordSend({
        uuid: payload.message.uuid,
        instanceId: instance.id,
        acceptedAt: new Date(),
        body: externalizeImages(ctx.sentFrame(payload)),
        mode: sendMode(payload),
        state: "failed",
        reason,
        refusal: null,
        anchor: ctx.anchors.get(instance.id) ?? null,
      })
    );
  };
  /** A session that takes input now (artifacts/taker.ts `takesNoInput`), by id; undefined for none. */
  const takingInput = (id: string | null | undefined) => {
    const [row] = id ? ctx.db.getInstancesByIds([id]) : [];
    return row && takesNoInput(row, artifactRefusal) === undefined
      ? row
      : undefined;
  };
  /**
   * THE SESSION `maker`'S ARTIFACTS GO TO, unopened (artifacts/service.ts
   * `ownerFor`): the session that directs it (work-items.ts
   * `reportsBack`), while that one
   * takes input; else they stay its own, and the person's marks on them
   * are a trigger on the artifact (artifacts/taker.ts, triggers.ts). A
   * routine's run's, and any hub-started session's, stay its own: they
   * never reach the project's Caw conversation. Undefined, it keeps its
   * own: a session that reports to no one (one started with start_session,
   * a design check's verifier), and one whose turn the person asked
   * (turn-askers.ts): a page made in it is his (B1, 2026-11-15).
   */
  const artifactsTo = (maker: InstanceRow): InstanceRow | undefined => {
    if (
      !ctx.workItems.reportsBack(maker) ||
      turnAskersOf(ctx.db, maker).person.length > 0
    ) {
      return;
    }
    const to = takingInput(controllerOf(maker));
    return to?.id === maker.id ? undefined : to;
  };
  /** Whether `parent` is woken by what `maker` hands it: it hears `maker`'s reports (work-items.ts `reportees`). */
  const wokenBy = (parent: InstanceRow, maker: InstanceRow): boolean =>
    ctx.workItems.reportees(maker).some((one) => one.id === parent.id);
  /**
   * A session's artifact went to the session it reports to, not opened
   * (artifacts/service.ts `handOver`): that one hears it once per
   * hand-off, in the hub's word (hub-words.ts `ARTIFACT_HANDED_ORIGIN`),
   * never the person's act: a note its next turn reads unless its cache is
   * warm, so a hand-up starts no turn in a cold parent nor in one the
   * person stopped. One not woken by this maker's work ({@link wokenBy})
   * is kept in its transcript as not sent, with why, waking nobody. So is
   * one it didn't take.
   */
  const handArtifactUp: ArtifactServiceDeps["handedUp"] = (
    parent,
    maker,
    artifact,
    next
  ) => {
    const text = artifactHandedNotice({
      from: ctx.sessionName(maker),
      id: artifact.id,
      kind: artifact.kind,
      name: artifact.name,
      title: artifact.title,
      does: artifact.does,
      ask: artifact.ask,
      next: next?.id,
    });
    if (!wokenBy(parent, maker)) {
      recordUndelivered(parent, text, [], artifactToolWords.handedUnwoken);
      return;
    }
    const record = sendArtifactEvent(
      parent,
      text,
      [],
      undefined,
      [],
      ARTIFACT_HANDED_ORIGIN
    );
    if (record instanceof ElysiaStatus) {
      // A problem the send path answers (a conversation gone) keeps no record of its own.
      recordUndelivered(parent, text, [], record.response.detail);
    } else if (record?.state === "failed") {
      console.warn(
        `[artifacts] ${artifact.id}: ${parent.id} wasn't told its delegate handed it up: ${record.reason ?? "the send failed"}`
      );
    }
  };
  /**
   * Tells `instance` the person sent their picks on `artifact`. Answers the
   * uuid of the send that carries the notice, or why it wasn't taken: then
   * the page's answers stay unsent, as its marks stay owed
   * ({@link marksToSession}).
   */
  const signalResponses = (
    instance: InstanceRow,
    artifact: ArtifactRow,
    {
      notes,
      since,
    }: {
      /** What they wrote on it since `since`, and what that carries. */
      notes: (since: number) => NotesSaid;
      since: number;
    }
  ): Promise<
    { held: boolean; ok: true; send: string } | { ok: false; reason: string }
  > =>
    artifactEvents.run(`${artifact.id}:picks`, async () => {
      const withdrawn: { text: string }[] = [];
      let replaces: string | undefined;
      for (const { row, text } of unreadEvents(
        instance,
        (said) => parseArtifactResponses(said)?.id === artifact.id
      )) {
        const came = await ctx
          .withdrawPending(row, instance.machineId)
          .catch(stands(artifact, row.uuid));
        if (came === "withdrawn") {
          withdrawn.push({ text });
          replaces = row.uuid;
        }
      }
      const earliest = Math.min(
        since,
        ...withdrawn.map(
          (one) => parseArtifactResponses(one.text)?.since ?? since
        )
      );
      const wrote = notes(earliest);
      const notice = artifactResponsesNotice({
        id: artifact.id,
        kind: artifact.kind,
        name: artifact.name,
        title: artifact.title,
        since: earliest,
        said: wrote.text,
      });
      const { attachments = [], images = [] } = wrote.carried ?? {};
      const sent = sendArtifactEvent(
        instance,
        notice,
        images,
        replaces,
        attachments
      );
      if (sent instanceof ElysiaStatus) {
        // A problem the send path answers (a conversation gone) keeps no record of its own.
        const reason = sent.response.detail;
        recordUndelivered(instance, notice, images, reason, attachments);
        return { ok: false, reason };
      }
      return sent && sent.state !== "failed"
        ? { held: ctx.awaySends.waits(sent), ok: true, send: sent.uuid }
        : { ok: false, reason: sent?.reason ?? NOT_TAKEN };
    });
  /** The stage's word on a sheet's compile errors alone. */
  const STAGE_ERRORS = {
    kind: "system",
    name: ARTIFACT_ERRORS_ORIGIN,
  } as const;
  /**
   * The person's marks on an artifact (artifacts/service.ts
   * `deliverMarks`), to the session that made it, which they wake as the
   * person's own words do (core `byPerson`): a sleeping one is woken. One
   * that has ended (stopped or discarded) or takes no input any more (its
   * conversation gone, its finished work's workspace archived or taken over
   * by a later item; artifacts/taker.ts `takesNoInput`): the marks go to
   * whoever can act on them, the session that delegated it while that one
   * takes input, else the project's Caw, as the projects plan's §5.8 says
   * for a page whose writer ended ("wakes the session that wrote the page,
   * or Caw if it has ended"). With neither, they go to the writer, woken,
   * and its send records why when it is not taken. A session the hub keeps
   * no more (discarded, its machine removed) has ended the same way, with no
   * transcript to keep it in: the marks alone say it wasn't sent.
   *
   * A sheet's compile errors alone (`by: "stage"`) are the stage's word
   * (hub-words.ts `ARTIFACT_ERRORS_ORIGIN`), never the person's
   * ({@link stageErrors}).
   *
   * Answers whether someone took them: a send the session accepted, or Caw
   * woken. When no one did (the send refused, Caw's wake refused), the
   * writer's transcript keeps the event as not sent, with why
   * ({@link recordUndelivered}, as deliverSend keeps a refused send), and
   * the marks stay owed for the next delivery.
   */
  const deliverArtifactMarks: ArtifactServiceDeps["deliverMarks"] = (
    instance,
    artifact,
    delivery
  ) => {
    if (delivery.by === "stage") {
      return stageErrors(instance, artifact, delivery);
    }
    const taker = takerOf(instance, artifact);
    switch (taker.to) {
      case "writer":
        return marksToSession(
          taker.session,
          artifact,
          delivery,
          ARTIFACT_ORIGIN
        );
      case "none":
        return instance
          ? marksToSession(instance, artifact, delivery, ARTIFACT_ORIGIN)
          : Promise.resolve({
              ok: false,
              reason: noticeWords.pageNobody(taker.why),
            });
      case "route":
        return marksRouted(
          instance,
          artifact,
          taker.projectId,
          taker.why,
          delivery
        );
      default:
        return unhandled("artifact taker", taker);
    }
  };
  /** Why `session` takes no word from a stage now, or nothing when it does (artifacts/taker.ts `takesNoInput`, on the stage's origin). */
  const stageRefusal = (session: InstanceRow): string | undefined =>
    takesNoInput(
      session,
      (one) => ctx.inputRefusal(one.id, STAGE_ERRORS)?.reason
    );
  /** What came of a stage's word for `holder`, which takes none now: that it has ended, or why it is refused; nothing when it takes it. */
  const untaken = (holder: InstanceRow | undefined) => {
    if (!holder || ENDED_STATUSES.has(holder.status)) {
      return HAS_ENDED;
    }
    const reason = stageRefusal(holder);
    return reason === undefined ? undefined : { ok: false as const, reason };
  };
  /**
   * A sheet's compile errors alone, `holder`'s artifact: to the session
   * that made the sheet, whose workspace serves its stage and so can fix
   * them, while it takes input; once it takes none (ended, its finished
   * work refusing a word that is not the person's or its parent's), to
   * `holder`, told whose sheet it is and why its maker can't take them.
   * When neither takes input, nothing is sent and nobody is woken or
   * briefed for them: they stay owed, riding the person's next marks or
   * saves to whoever takes those.
   */
  const stageErrors = (
    holder: InstanceRow | undefined,
    artifact: ArtifactRow,
    {
      errors,
      images,
      attachments,
      previewed,
    }: Extract<MarksDelivery, { by: "stage" }>
  ): Promise<MarksOutcome> => {
    const [maker] =
      artifact.madeBy && artifact.madeBy !== holder?.id
        ? ctx.db.getInstancesByIds([artifact.madeBy])
        : [];
    const makerRefused = maker ? stageRefusal(maker) : undefined;
    const told = (session: InstanceRow, text: string) =>
      marksToSession(
        session,
        artifact,
        { text, images, attachments },
        ARTIFACT_ERRORS_ORIGIN
      );
    if (maker && makerRefused === undefined) {
      return told(maker, artifactErrorsNotice(artifact, errors, { previewed }));
    }
    const nobody = untaken(holder);
    if (!holder || nobody) {
      return Promise.resolve(nobody ?? HAS_ENDED);
    }
    return told(
      holder,
      artifactErrorsNotice(artifact, errors, {
        of:
          maker && makerRefused
            ? { maker: ctx.sessionName(maker), why: makerRefused }
            : undefined,
        previewed,
      })
    );
  };
  /** Who takes what the person did on an artifact `writer` made (artifacts/taker.ts). */
  const takerOf = (writer: InstanceRow | undefined, artifact: ArtifactRow) =>
    artifactTaker(writer, artifact, artifactRefusal);
  /** Why a send of the person's marks or answers to `session` is refused, or nothing. */
  const artifactRefusal = (session: InstanceRow): string | undefined =>
    ctx.inputRefusal(session.id, { kind: "system", name: ARTIFACT_ORIGIN })
      ?.reason;
  /**
   * {@link deliverArtifactMarks} once the writer takes no input, or is gone: a trigger
   * on the artifact (triggers.ts), told as marks to the session on it, else
   * briefing a fresh one; held while the project's triggers are off, until
   * the writer runs again. When
   * nobody took them, the writer's transcript says why not.
   */
  const marksRouted = async (
    instance: InstanceRow | undefined,
    artifact: ArtifactRow,
    projectId: string,
    why: string,
    delivery: Extract<MarksDelivery, { by: "person" }>
  ): Promise<MarksOutcome> => {
    const { text, images, attachments } = delivery;
    const reply =
      "Answer each in its pin's thread with comment_reply({ pin, text }), naming the pin by its id above.";
    const link = artifactLink(artifact.id, artifact.title || artifact.name);
    const because = why.replace(CLOSING_STOP, "");
    const routed = ctx.triggers
      ? await ctx.triggers.route(projectId, {
          kind: "person-request",
          thing: {
            kind: "artifact",
            id: artifact.id,
            name: `the ${artifact.kind} ${link}`,
          },
          what: `The person marked the ${artifact.kind} ${link}, made by ${instance ? ctx.sessionName(instance) : "a session"}, which takes no input now (${because}).`,
          delta: `${text}\n\n${reply}`,
          personSaid: wroteLinesOf(text),
          who: "you",
          ...carrying(images, attachments),
          own: { kind: "marks" },
        })
      : { to: "lost" as const, why: "the hub is still starting" };
    if (routed.to !== "lost" && routed.to !== "kept") {
      console.log(
        artifactToolWords.marksRouted(
          artifact.id,
          projectId,
          heardBy(routed),
          because
        )
      );
      return routed.to === "held"
        ? { ok: true, held: true }
        : { ok: true, by: routed.instanceId };
    }
    const reason = `This session takes no input now, and no session took them: ${routed.why.replace(CLOSING_STOP, "")}.`;
    if (instance) {
      recordUndelivered(instance, text, images, reason, attachments);
    }
    return { ok: false, reason };
  };
  /** Who has the marks `record` carries: nobody yet while it is kept for its machine, which is away; else its record's session, as a continuation that went on for it has it. */
  const heardOf = (record: SentMessageRow): MarksOutcome => {
    const { mode, state, uuid } = record;
    const send = state === "pending" ? { send: { mode, uuid } } : {};
    return ctx.awaySends.waits(record)
      ? { held: true, ok: true, ...send }
      : { ok: true, by: record.instanceId, ...send };
  };

  /**
   * {@link deliverArtifactMarks} to the session itself, under `origin` (the
   * person's act, or the stage's word): whether it took them. The person's
   * comments fold in their unread earlier comments on the artifact, one
   * message in their place; a notice of another kind (the person's saves,
   * the stage's errors) folds nothing, so none of its words is lost to a
   * comments notice.
   */
  const marksToSession = async (
    instance: InstanceRow,
    artifact: ArtifactRow,
    {
      text,
      images,
      attachments,
    }: Pick<MarksDelivery, "images" | "attachments"> & { text: string },
    origin: typeof ARTIFACT_ORIGIN | typeof ARTIFACT_ERRORS_ORIGIN
  ): Promise<MarksOutcome> => {
    const sections = parseArtifactComments(text)?.sections;
    const earlier = () =>
      sections === undefined
        ? []
        : unreadEvents(
            instance,
            (said) => parseArtifactComments(said)?.id === artifact.id
          );
    // Each back at the hub first, still owed: none is let go of before the
    // step below has it in the message that stands in its place.
    for (const { row } of earlier()) {
      await ctx
        .oweBack(row, instance.machineId)
        .catch(stands(artifact, row.uuid));
    }
    let went: { folded: number; record: ReturnType<typeof sendArtifactEvent> };
    try {
      went = ctx.db.atomically(() => {
        const withdrawn = earlier().filter(({ row }) => ctx.withdrawOwed(row));
        const record = sendFolded(
          instance,
          artifact,
          { text, images, attachments },
          withdrawn,
          origin
        );
        if (withdrawn.length > 0 && unsentWhy(record) !== undefined) {
          throw new FoldRefused(unsentWhy(record) ?? NOT_TAKEN, withdrawn);
        }
        return { folded: withdrawn.length, record };
      });
    } catch (error) {
      if (!(error instanceof FoldRefused)) {
        throw error;
      }
      // Undone: the earlier ones wait for the session as they did.
      for (const { row } of error.withdrawn) {
        ctx.publishSend(ctx.db.sendRecord(row.uuid) ?? row);
      }
      recordUndelivered(
        instance,
        text,
        images,
        error.message,
        attachments,
        origin
      );
      return { ok: false, reason: error.message };
    }
    const { folded, record } = went;
    if (record instanceof ElysiaStatus) {
      // A problem the send path answers (a conversation gone) keeps no record of its own.
      const reason = record.response.detail;
      recordUndelivered(instance, text, images, reason, attachments, origin);
      return { ok: false, reason };
    }
    if (record && record.state !== "failed") {
      console.log(
        artifactToolWords.marksWent(
          artifact.id,
          instance.id,
          record.uuid,
          `${record.state}, ${record.mode}${folded > 0 ? `, folding in ${folded} unread earlier one(s)` : ""}`
        )
      );
      return heardOf(record);
    }
    return {
      ok: false,
      reason: record?.reason ?? NOT_TAKEN,
    };
  };

  /** The person's marks on artifact `artifactId`, a trigger on it, told to `session` ({@link marksToSession}): whether it took them. */
  const marksHeard = async (
    session: InstanceRow,
    artifactId: string,
    { carried, text }: { carried?: Carried; text: string }
  ): Promise<boolean> => {
    const artifact = ctx.db.artifacts.get(artifactId);
    if (!artifact) {
      return false;
    }
    const told = await marksToSession(
      session,
      artifact,
      {
        text,
        images: carried?.images ?? [],
        attachments: carried?.attachments ?? [],
      },
      ARTIFACT_ORIGIN
    );
    return told.ok;
  };

  /** Why `record` says a send went to no one, or nothing when it went. */
  const unsentWhy = (
    record: ReturnType<typeof sendArtifactEvent>
  ): string | undefined => {
    if (record instanceof ElysiaStatus) {
      return record.response.detail;
    }
    return record && record.state !== "failed"
      ? undefined
      : (record?.reason ?? NOT_TAKEN);
  };

  /** The person's marks as one message to `instance`, what the `withdrawn` ones said and carried before them. */
  const sendFolded = (
    instance: InstanceRow,
    artifact: ArtifactRow,
    {
      text,
      images,
      attachments,
    }: Pick<MarksDelivery, "images" | "attachments"> & { text: string },
    withdrawn: ReturnType<typeof unreadEvents>,
    origin: string
  ) => {
    // The earlier event's pictures lead, so this one's are numbered after them.
    const before = withdrawn.reduce((n, one) => n + one.images.length, 0);
    const words =
      withdrawn.length === 0
        ? text
        : artifactCommentsNotice(artifact, [
            ...withdrawn.flatMap((one) => {
              const earlier = parseArtifactComments(one.text);
              return earlier ? [earlier.sections] : [];
            }),
            picturesAfter(parseArtifactComments(text)?.sections ?? "", before),
          ]);
    return sendArtifactEvent(
      instance,
      words,
      [...withdrawn.flatMap((one) => one.images), ...images],
      withdrawn.at(-1)?.row.uuid,
      [...withdrawn.flatMap((one) => one.attachments), ...attachments],
      origin
    );
  };

  /**
   * Every dashboard showing a project reads its decision pages again
   * (`decisions.changed`, decisions.ts): a page built, picked on or sent,
   * its record written, its graph edited. A burst of picks (a note typed)
   * is told once per {@link DECISIONS_TOLD_MS}.
   */
  const DECISIONS_TOLD_MS = 400;
  const decisionsTelling = new Map<string, HubTimer>();
  const decisionsChanged = (projectId: string): void => {
    if (decisionsTelling.has(projectId)) {
      return;
    }
    decisionsTelling.set(
      projectId,
      ctx.lifetime.after("decisions told", DECISIONS_TOLD_MS, () => {
        decisionsTelling.delete(projectId);
        ctx.registry.broadcast({
          verb: "frames",
          machineId: "hub",
          payload: { kind: "decisions.changed", projectId },
        });
      })
    );
  };
  /** The asks and Needs you artifacts waiting on the person now, as core activity.ts reads them. */
  const personSources = () => ({
    asks: ctx.pending.list().map((envelope) => ({
      instanceId: envelope.instanceId,
      routedTo: envelope.payload.routedTo,
    })),
    artifacts: ctx.artifactLane.now().needs,
  });
  /**
   * What holds each session on the person now (core `heldOnPerson`): an ask
   * parked under it for the person (not one routed to its parent), or an
   * artifact of it in Needs you. An account's admission reads it; whether a
   * session waits on anyone's answer is answer-waits.ts's.
   */
  const heldNow = (): Set<string> =>
    new Set(heldOnPerson(personSources()).keys());
  /**
   * The sessions the person sees as needing him now (core
   * `shownNeedingYou`): each held session's top, the one he talks to. A
   * session's asks stand in the conversation core `asksThroughOf` names. Find's state reads it.
   */
  const needsYouNow = (): Set<string> =>
    shownNeedingYou({
      ...personSources(),
      parentOf: (instanceId) => {
        const [row] = ctx.db.getInstancesByIds([instanceId]);
        return row ? asksThroughOf(row) : null;
      },
    });
  /**
   * A page's picks or pins moved: once the burst is over, each project whose
   * tasks wait on a card or pin of it looks again (tasks.ts `waitsMoved`:
   * readiness is live, and a live attempt dispatched on a card answered
   * differently hears it once), and each plan waiting on one is read again.
   */
  const WAIT_PAGE_MS = 1000;
  const waitPagesTelling = new Map<string, HubTimer>();
  const waitPageMoved = (artifactId: string): void => {
    if (waitPagesTelling.has(artifactId)) {
      return;
    }
    waitPagesTelling.set(
      artifactId,
      ctx.lifetime.after("wait page told", WAIT_PAGE_MS, () => {
        waitPagesTelling.delete(artifactId);
        ctx.stepWaits.pageMoved(artifactId);
        ctx.changing.moved();
        for (const project of ctx.db.listProjects()) {
          if (
            ctx.db
              .taskWaitTargets(project.id)
              .some((target) => waitArtifact(target) === artifactId)
          ) {
            ctx.lifetime.fork(
              "task waits moved",
              Effect.tryPromise(() =>
                ctx.tasks.waitsMoved(project.id).then((refused) => {
                  if (refused) {
                    console.warn(
                      `[task waits moved] failed: ${refused.response.detail}`
                    );
                  }
                })
              )
            );
          }
        }
      })
    );
  };
  /**
   * A decided page's record follows its picks (decisions.ts `picksMoved`)
   * once they stand quiet {@link RECORD_QUIET_MS}: a note typed, or picks
   * changed in a burst, is one commit to the project's folder, not one a
   * keystroke.
   */
  const RECORD_QUIET_MS = 2000;
  const recordsFollowing = new Map<string, HubTimer>();
  const recordFollows = (projectId: string, name: string): void => {
    const key = `${projectId}/${name}`;
    ctx.lifetime.cancel(recordsFollowing.get(key));
    recordsFollowing.set(
      key,
      ctx.lifetime.after("record followed", RECORD_QUIET_MS, () => {
        recordsFollowing.delete(key);
        ctx.decisions.picksMoved(projectId, name);
      })
    );
  };
  /**
   * The place session `instance`'s port preview is staged from, and its
   * server's folder in it: `folder`, absolute or from the session's folder
   * (the session's own when absent), read on the session's machine (agent
   * repo-top.ts `repoRoot`). In a repository, the place is over its top and
   * the server runs in the folder's path from there; else it is over the
   * folder, its server at ".". Kept by its id (db stage-places.ts), so its
   * stage finds the folder when no session works in it ({@link stageWhere}).
   * Refused, naming `folder`, when it is no folder on that machine.
   */
  const placeFor = async (
    instance: InstanceRow,
    folder: string | undefined
  ) => {
    const app = posix.resolve(instance.cwd, folder ?? ".");
    // Asked as an artifact is made, whose call has no signal here: the hub holds the read.
    const asked = await ctx.machineCalls.readStoppable(
      instance.machineId,
      CONTROL_REPO_ROOT,
      [app],
      { caller: "a design folder's place", signal: ctx.lifetime.signal }
    );
    switch (asked.kind) {
      case "unanswered":
        return asked.reason === "dead"
          ? awayProblem(
              instance.machineId,
              "Your machine isn't connected to the hub, so the preview's folder can't be read."
            )
          : silentProblem(
              `Your machine didn't answer within ${secondsOf(asked.after)}s, so the preview's folder wasn't read.`
            );
      case "answered":
        break;
      default:
        throw unreachable(asked);
    }
    if (!asked.value.ok) {
      return problem(400, {
        code: "artifact-preview-folder",
        detail: artifactToolWords.serveFolderRefused(
          folder ?? ".",
          asked.value.error ?? `${app} could not be read.`
        ),
      });
    }
    const top = asked.value.result ?? app;
    const inside = posix.relative(top, app);
    // git names its top by its real path: a folder reached through a link
    // to it is staged from itself, whose clone the machine cuts at that top.
    const outside = inside.startsWith("..") || posix.isAbsolute(inside);
    const place = placeRefOf(instance.machineId, outside ? app : top);
    ctx.db.stagePlaces.keep({
      machineId: instance.machineId,
      namedBy: instance.id,
      ref: place,
    });
    const staged: { cwd: string; place: WorkspaceRef } = {
      place,
      cwd: (outside ? "" : inside) || ".",
    };
    return staged;
  };
  /**
   * Where a stage runs, with its machine: the workspace or place a sheet or
   * a port preview was made in (a session's own: its work item's workspace,
   * else its place, places.ts `sessionPlace`; a port preview's kept as its
   * create named it, {@link placeFor}); or a design folder's tree, its
   * folder under the artifacts root on the hub's machine (core stage.ts
   * `designOf`). Undefined when that is gone: a workspace the hub no longer
   * has, a place no session names any more.
   */
  const stageWhere = (
    at: StageAt
  ): { machineId?: string; workspace: WorkspaceRef } | undefined => {
    switch (workspaceIdKindOf(at)) {
      case undefined:
        return;
      case "design":
        return {
          workspace: {
            id: at,
            path: designFolderOf(ARTIFACTS_ROOT, at),
          },
          machineId: ctx.ownMachineIdRead,
        };
      case "place": {
        const kept = ctx.db.stagePlaces.get(at);
        if (kept) {
          return { workspace: kept.ref, machineId: kept.machineId };
        }
        const row = ctx.db
          .listInstances()
          .find(
            (one) =>
              stagePlaceRef(one).id === at && !ctx.workItems.workspaceOf(one)
          );
        return row
          ? { workspace: stagePlaceRef(row), machineId: row.machineId }
          : undefined;
      }
      case "clone": {
        const workspace = ctx.workItems.workspaceRef(at);
        return workspace
          ? {
              workspace,
              machineId: ctx.db.workspacesNamed(workspace.id)[0]?.machineId,
            }
          : undefined;
      }
    }
  };
  /** Why the tree `named` (a workspace, place or design folder id) can't run a stage: it is gone ({@link stageWhere}). */
  const goneWords = (named: string): string =>
    workspaceIdKindOf(named) === undefined
      ? `${shortId(named)} names no workspace, so no stage runs there.`
      : byWorkspaceIdKind(named, {
          clone: `The workspace ${shortId(named)} it was made in is gone, so its stage can't run.`,
          design: `The design folder ${shortId(named)} is gone, so its stage can't run.`,
          place:
            "No session works in the folder it was made in any more, so CawCo can't find that folder to run its stage in.",
        });
  /**
   * Where `at` runs now, a workspace that retired brought back first: a
   * clone workspace an artifact names that is archived goes through
   * workspaces.ts `revive`, the one way a design whose workspace went
   * comes back, as the person's open of it does (design-revive.ts). Every
   * hub use of its stage (an agent's artifact_read, a render, a write, a
   * decision page's warm-up) brings it back the same way: until
   * 2026-11-26 only his open did, and the rest sent the retired clone's
   * path to its machine, which answered "No vite.config … above …", so
   * design-system board 683a4a42 read as dark and was made again by hand.
   * Its words when it can't come back.
   */
  const stageRevived = async (at: StageAt) => {
    const retired =
      workspaceIdKindOf(at) === "clone"
        ? ctx.db
            .workspacesNamed(at)
            .find((one) => one.id === at && one.state === "archived")
        : undefined;
    if (!retired) {
      const as: { at: StageAt } = { at };
      return as;
    }
    const revived = await ctx.workItems.revive(retired.id);
    if (revived.kind === "here") {
      const here: { at: StageAt } = { at: revived.workspace.id };
      return here;
    }
    const { why } = revived;
    const retiredWords = `The workspace ${shortId(retired.id)} it was made in retired`;
    switch (why.kind) {
      case "offline":
        return awayProblem(
          retired.machineId,
          `${retiredWords}, and its machine isn't connected to the hub to build it again, so its stage can't run.`
        );
      case "refused":
        return problem(502, {
          code: "stage-said-no",
          detail: `${retiredWords}, and building it again failed, so its stage can't run now: ${why.why}`,
        });
      case "commit":
      case "discarded":
      case "failed":
      case "unrecorded":
        return problem(409, {
          code: "stage-workspace-gone",
          detail: `${retiredWords} and can't be built again, so its stage can't run. ${lostWords(why)}`,
        });
      default:
        return why satisfies never;
    }
  };
  /**
   * The folder tree `at` stands for now, with its machine, a workspace that
   * retired brought back first ({@link stageRevived}): where a stage runs
   * ({@link onStage}) and where a read of its files goes (a design folder's
   * or a folder preview's `dir`, a handed `{ files, at }`), inside a clone
   * workspace's boundary (`bound`), on the host for a place. Refused saying
   * why it is gone.
   */
  const placeWhere = async (stageAt: StageAt) => {
    const revived = await stageRevived(stageAt);
    if (revived instanceof ElysiaStatus) {
      return revived;
    }
    const { at } = revived;
    const where = stageWhere(at);
    if (!where) {
      return problem(409, {
        code: "stage-workspace-gone",
        detail: goneWords(at),
      });
    }
    const { workspace, machineId } = where;
    if (machineId === undefined) {
      return problem(409, {
        code: "stage-workspace-unplaced",
        detail: `The workspace ${shortId(workspace.id)} it was made in is on no machine the hub knows, so its stage can't run.`,
      });
    }
    const placed: { bound: boolean; machineId: string; root: WorkspaceRef } = {
      bound: workspaceIdKindOf(at) === "clone",
      machineId,
      root: workspace,
    };
    return placed;
  };
  /**
   * A stage method (core stage.ts) on a workspace's machine (the tree a
   * sheet was made in, or the one a create named, brought back when it
   * retired, {@link placeWhere}), with the arguments `args` makes of the
   * workspace: its answer, or a refusal saying why the stage can't be
   * reached or said no.
   */
  const onStage = async <K extends ControlName>(
    stageAt: StageAt,
    method: K,
    args: (workspace: WorkspaceRef) => ControlArgs<K>,
    /** A read the stage stops once its asker lets it go (machine-calls.ts `readStoppable`); none for a call that changes the stage. */
    read?: { caller: string; signal: AbortSignal }
  ) => {
    const placed = await placeWhere(stageAt);
    if (placed instanceof ElysiaStatus) {
      return placed;
    }
    const { root: workspace, machineId } = placed;
    // A stage installs its project first when its lockfile moved (agent
    // stage-install.ts); a place's runs in a clone of its checkout, cut on
    // its first use (agent stage-clone.ts): its call waits for that too. A
    // design folder's installs as a clone's does.
    const asked = read
      ? await ctx.machineCalls.readStoppable(
          machineId,
          method,
          args(workspace),
          read
        )
      : await ctx.machineCalls.callAgent(machineId, method, args(workspace));
    switch (asked.kind) {
      case "unanswered":
        return asked.reason === "dead"
          ? awayProblem(machineId, STAGE_AWAY)
          : silentProblem(
              `The workspace's machine didn't answer within ${secondsOf(asked.after)}s, so the stage's state is unknown.`
            );
      case "answered":
        break;
      default:
        throw unreachable(asked);
    }
    const answer = asked.value;
    if (!answer.ok) {
      return problem(502, {
        code: "stage-said-no",
        detail: answer.error ?? "The stage said no.",
      });
    }
    const staged: {
      machineId: string;
      result: ControlReply<K>;
      workspace: string;
    } = {
      machineId,
      workspace: workspace.id,
      result: answer.result,
    };
    return staged;
  };
  /**
   * {@link onStage} on a tree as it stands, never one brought back: a
   * workspace that retired or is gone answers `gone` (its clone went with
   * it, and what it wrote with that), for a call that must never bring a
   * clone back: a view's look at a design's build, or a removal of what the
   * stage wrote (stage-builds.ts). Refused at once while its machine is
   * away, never held for it: whoever waits on a build hears so, and it is
   * asked again as the machine comes back (artifacts/unbuilt.ts `asked`).
   */
  const onStandingStage = async <K extends ControlName>(
    stageAt: StageAt,
    method: K,
    args: (workspace: WorkspaceRef) => ControlArgs<K>
  ) => {
    const retired =
      workspaceIdKindOf(stageAt) === "clone" &&
      ctx.db
        .workspacesNamed(stageAt)
        .some((one) => one.id === stageAt && one.state === "archived");
    const where = stageWhere(stageAt);
    if (retired || !where) {
      return "gone" as const;
    }
    if (where.machineId !== undefined && !ctx.registry.agent(where.machineId)) {
      return awayProblem(where.machineId, STAGE_AWAY);
    }
    return await onStage(stageAt, method, args);
  };
  /**
   * Whether a session can no longer act, ever: no one can give it a turn
   * again, the person included. What refuses even their words for good,
   * never a refusal they could clear (a sign-in, a machine coming back, a
   * mode to pick). Its artifacts are then deleted up its delegation tree
   * (artifacts/service.ts `deletable`).
   */
  const stranded = (instance: InstanceRow): boolean => {
    if (relaunchOf(instance).kind === "refused") {
      return true;
    }
    const refused = ctx.workItems.refusal(instance, { kind: "human" })?.refusal
      .kind;
    return refused === "workspace-archived" || refused === "item-superseded";
  };
  /**
   * Whether the session's work item ended (done, failed or cancelled),
   * whatever its workspace's state: its artifacts are then deleted up its
   * delegation tree (artifacts/service.ts `deletable`). False for a session
   * with no item, and while its item is live again (a reopen).
   */
  const itemEnded = (instance: InstanceRow): boolean => {
    const item = instance.workItemId
      ? ctx.db.workItem(instance.workItemId)
      : undefined;
    return !!item && !isLive(item.state);
  };
  /** Whether the session's work item is live (artifacts service `itemLive`). */
  const itemLive = (instance: InstanceRow): boolean => {
    const item = instance.workItemId
      ? ctx.db.workItem(instance.workItemId)
      : undefined;
    return !!item && isLive(item.state);
  };
  /**
   * Workspace `id` discarded for session `from` (work-items.ts
   * `discardFor`), and what `discard_workspace` answers of it: its carry,
   * and what its delegates left in the person's panel. `approved`: the
   * person decided it goes even while what it serves waits on him.
   */
  const discarded = async (
    from: string,
    id: string,
    { approved = false }: { approved?: boolean } = {}
  ): Promise<Discarded> => {
    const archived = await ctx.workItems.discardFor(from, id, {
      approved,
    });
    if (archived instanceof ElysiaStatus) {
      return archived;
    }
    const { workspace, carry, copy, missing } = archived;
    ctx.workspaceArchived(workspace);
    const ws = shortId(workspace.id);
    const comesBack = ctx.workItems.wontComeBack(workspace.id) === null;
    const said = isHostFolder(workspace)
      ? workWords.hostDiscarded({
          folder: workspace.path,
          machine: machineName(ctx.db, workspace.machineId),
          ofProject: ctx.db
            .workItemsIn(workspace.id)
            .some((item) => item.projectId !== null),
          ws,
        })
      : workWords.discardedNow({ carry, comesBack, copy, missing, ws });
    return `${said}${ctx.leftoverWords(workspace.id, from)}`;
  };

  /**
   * Session `from`'s ask that the person decide the discard of workspace
   * `id` while what it serves waits on him: an approve ask (asks.ts) naming
   * `discard_workspace`, the workspace, the session's `reason` and what
   * still waits (`waiting`), which the person reads on its card; approved,
   * the hub runs it once with `approved` (the ask's `run`). Its words when
   * recorded; else whether the discard goes now approved: nothing waits
   * (it goes as asked, not approved), or the session is in Full Send
   * (approved at once, asks.ts).
   */
  const discardAsked = async (
    from: string,
    id: string,
    reason: string | undefined
  ): Promise<DiscardAsked> => {
    const asked = ctx.workItems.discardable(from, id);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    const stillWaiting = ctx.workItems.waiting(asked.id);
    if (stillWaiting instanceof ElysiaStatus) {
      return stillWaiting;
    }
    const goes: { recorded: string } | { approved: boolean } = {
      approved: false,
    };
    if (stillWaiting.length === 0) {
      return goes;
    }
    if (!reason?.trim()) {
      return problem(400, {
        code: "discard-ask-reason",
        detail: workWords.discardAskReason,
      });
    }
    const [actor] = ctx.db.getInstancesByIds([from]);
    if (!actor) {
      return problem(404, {
        code: "discard-ask-session-unknown",
        detail: `No session ${from} on this hub.`,
      });
    }
    const recorded = await ctx.hubAsks.ask(actor, "discard_workspace", {
      workspace: asked.id,
      reason: reason.trim(),
      waiting: workWords.discardAskWaiting(
        stillWaiting.map((one) => artifactLink(one.id, one.title))
      ),
    });
    const decided: { recorded: string } | { approved: boolean } =
      recorded === undefined ? { approved: true } : { recorded };
    return decided;
  };

  return {
    artifactsTo,
    handArtifactUp,
    signalResponses,
    deliverArtifactMarks,
    marksHeard,
    takerOf,
    artifactRefusal,
    decisionsChanged,
    heldNow,
    needsYouNow,
    waitPageMoved,
    recordFollows,
    onStage,
    onStandingStage,
    placeFor,
    placeWhere,
    stranded,
    itemEnded,
    itemLive,
    discarded,
    discardAsked,
  };
};
