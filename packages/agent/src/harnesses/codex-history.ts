/**
 * Codex's stored threads, read through its own app-server (`thread/list`,
 * `thread/turns/list`, `thread/name/set`, `thread/delete`, thread
 * attachments: Codex audit 2026-11-17, C-i), never by parsing its rollout
 * files, whose format Codex calls no stable interface. Every account's home
 * shares one thread store (codex-home.ts), so a read runs in a home of its
 * own that holds no sign-in: reading needs none.
 */

import { lstat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { codexStoreDir } from "@cawco/core/paths/harnesses";
import { hostEnvironment } from "@cawco/core/session-env";
import type {
  NeutralAssistantBlock,
  NeutralContentBlock,
  NeutralSessionInfo,
  SessionMessage,
  SlashCommand,
} from "@cawco/core/session-messages";
import { withoutSkillMarkers } from "@cawco/core/skill-words";
import { writeStateFile } from "@cawco/core/state-file";
import type { TranscriptWindow, WindowAsk } from "@cawco/core/transcript-types";
import { nativeEnv } from "../codex-native";
import {
  type Absence,
  absentAnywhere,
  absentFrom,
  folderStore,
  heldIn,
  lookAt,
  notHeld,
  provenAbsent,
  type Store,
  StoreUnread,
} from "../conversation-store";
import { toolGate, toolPath } from "../tools";
import {
  CAWCO_FEATURES,
  CODEX_SPEC,
  codexToRead,
  linkFleetSkills,
} from "./codex-home";
import { commandEnd, toolResultOf, toolUseOf } from "./codex-items";
import type * as V2 from "./codex-protocol/v2.gen";
import { type CodexPeer, withAppServer } from "./codex-rpc";
import { interruptedEntry } from "./interrupted-entry";

/** The home a read runs in: the shared store and the fleet's skills, no sign-in. */
const readerHome = (): string => join(codexStoreDir(), "reader");

/** `work` against a one-off app-server over the shared store. */
export const inStore = async <T>(
  work: (peer: CodexPeer) => Promise<T>
): Promise<T> => {
  const codex = await codexToRead();
  const home = readerHome();
  const store = codexStoreDir();
  await makeFolder(join(store, "db"));
  await makeFolder(join(store, "sessions"));
  await makeFolder(home);
  const link = join(home, "sessions");
  if (!(await lstat(link).catch(() => undefined))) {
    await symlink(join(store, "sessions"), link);
  }
  await linkFleetSkills(home);
  await writeStateFile(
    join(home, "config.toml"),
    Bun.TOML.stringify({
      check_for_update_on_startup: false,
      sqlite_home: join(store, "db"),
      analytics: { enabled: false },
      features: CAWCO_FEATURES,
    }),
    { mode: 0o600 }
  );
  const env = hostEnvironment();
  for (const name of ["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL"]) {
    delete env[name];
  }
  return await withAppServer(
    codex.bin,
    nativeEnv({ ...env, PATH: toolPath() }, { ...codex.env, CODEX_HOME: home }),
    work
  );
};

/**
 * The calls running now on each thread a session here runs, by thread, each
 * call by its item's id, oldest first (codex-session.ts keeps them). Codex
 * writes a call to its store, and lists it, once it has ended (measured,
 * Codex 0.169.0: `thread/turns/list` leaves a running command out, on the
 * thread's own app-server too), so a stored read takes them from here.
 */
export const runningCalls = new Map<
  string,
  ReadonlyMap<string, { item: V2.ThreadItem; parent: string | null }>
>();

/** The skills Codex lists for folder `cwd`, those switched on, each name once: the first of it. */
export const codexSkills = async (
  peer: CodexPeer,
  cwd: string
): Promise<V2.SkillMetadata[]> => {
  const listed = await peer.request("skills/list", { cwds: [cwd] });
  const byName = new Map<string, V2.SkillMetadata>();
  for (const skill of listed.data.flatMap((folder) => folder.skills)) {
    if (skill.enabled && !byName.has(skill.name)) {
      byName.set(skill.name, skill);
    }
  }
  return [...byName.values()];
};

/** Codex's `/` menu: `/compact`, which CawCo runs, and `skills`. */
export const codexCommandsOf = (
  skills: readonly V2.SkillMetadata[]
): SlashCommand[] => [
  {
    name: "compact",
    description: "Compact the conversation",
    argumentHint: "",
    kind: "builtin",
  },
  ...skills.map((skill): SlashCommand => ({
    name: skill.name,
    description: skill.description,
    argumentHint: "",
    kind: "skill",
  })),
];

/** The `/` menu a Codex session in `cwd` opens with, read before one exists. */
export const codexFolderCommands = (cwd: string): Promise<SlashCommand[]> =>
  inStore(async (peer) => codexCommandsOf(await codexSkills(peer, cwd)));

/** A thread as CawCo's catalog lists a stored session. */
const sessionInfoOf = (thread: V2.Thread): NeutralSessionInfo => ({
  harness: "codex",
  sessionId: thread.id,
  cwd: thread.cwd,
  createdAt: thread.createdAt * 1000,
  lastModified: thread.updatedAt * 1000,
  ...(thread.preview
    ? { firstPrompt: withoutSkillMarkers(thread.preview) }
    : {}),
  ...(thread.name ? { customTitle: thread.name } : {}),
  ...(thread.gitInfo?.branch ? { gitBranch: thread.gitInfo.branch } : {}),
});

/** The threads stored for `dir` (every folder's when none), newest first, each page followed; a subagent's left out. */
export const storedThreads = async (
  peer: CodexPeer,
  dir?: string
): Promise<V2.Thread[]> => {
  const threads: V2.Thread[] = [];
  let cursor: string | null = null;
  do {
    const page: V2.ThreadListResponse = await peer.request("thread/list", {
      ...(dir ? { cwd: dir } : {}),
      // @limit external: Codex app-server's page size for thread/list (codex-protocol/v2.gen.ts ThreadListParams.limit); the answer's nextCursor reads the next page
      limit: 100,
      cursor,
      // Every provider's: a listing names only its home's own provider's
      // otherwise, and the reading home names none.
      modelProviders: [],
    });
    threads.push(...page.data.filter((thread) => !thread.parentThreadId));
    cursor = page.nextCursor;
  } while (cursor);
  return threads;
};

/** {@link storedThreads}, as CawCo's catalog lists them. */
export const listCodexThreads = (dir?: string): Promise<NeutralSessionInfo[]> =>
  inStore(async (peer) => {
    if (dir === undefined) {
      await lookAt(codexStore());
    }
    return (await storedThreads(peer, dir)).map(sessionInfoOf);
  });

/**
 * One stored thread; null when Codex holds none under `threadId`, neither in
 * its files nor in its own index of them, which `thread/read` answers from
 * while the files are away (run on 0.180.0). Thrown while its store can't
 * say so ({@link StoreUnread}); one never used here holds none.
 *
 * Where the machine's Codex can't run (none, or not the release CawCo runs),
 * its files are the whole answer: a thread with none there is held nowhere
 * here, and only one whose file is there is refused for the Codex it takes.
 * Refused for all of them, every thread asked of the machine stood unknown,
 * and the hub asked again at every look (hub spawns.ts `locateSession`).
 */
export const readCodexThread = async (
  threadId: string
): Promise<NeutralSessionInfo | null> => {
  if ((await toolGate(CODEX_SPEC)).refused) {
    const held = await heldIn(codexStore(), threadId);
    if (held !== true) {
      return notHeld("codex", held);
    }
  }
  return await inStore(async (peer) => {
    try {
      const read = await peer.request("thread/read", { threadId });
      return sessionInfoOf(read.thread);
    } catch (error) {
      if (says(error, NOT_AN_ID)) {
        return null;
      }
      if (says(error, ...NOT_THERE)) {
        return notHeld("codex", await absentFrom(codexStore(), threadId));
      }
      throw await refusedOf(error, threadId);
    }
  });
};

/** Every turn of a stored thread, oldest first, with its items whole. */
export const turnsOf = async (
  peer: CodexPeer,
  threadId: string
): Promise<V2.ThreadListTurn[]> => {
  const turns: V2.ThreadListTurn[] = [];
  let cursor: string | null = null;
  do {
    const page: V2.ThreadTurnsListResponse = await peer.request(
      "thread/turns/list",
      {
        threadId,
        cursor,
        // @limit external: Codex app-server's page size for thread/turns/list (codex-protocol/v2.gen.ts ThreadTurnsListParams.limit); the answer's nextCursor reads the next page
        limit: 50,
        sortDirection: "asc",
        itemsView: "full",
      }
    );
    turns.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return turns;
};

/** Whether a thread's last turn ends in a compaction, nothing said since. */
export const endsCompacted = async (
  peer: CodexPeer,
  threadId: string
): Promise<boolean> => {
  const { data } = await peer.request("thread/turns/list", {
    threadId,
    limit: 1,
    sortDirection: "desc",
    itemsView: "full",
    deferImages: true,
  });
  return data[0]?.items.at(-1)?.type === "contextCompaction";
};

/** The turn of a stored thread that holds message `id`, and whether that message began it; undefined when no turn does. */
export const turnHolding = async (
  peer: CodexPeer,
  threadId: string,
  id: string
): Promise<{ began: boolean; turnId: string } | undefined> => {
  for (const turn of await turnsOf(peer, threadId)) {
    if (turn.items.some((item) => item.id === id)) {
      const first = turn.items.find((item) => item.type === "userMessage");
      return { began: first?.id === id, turnId: turn.id };
    }
  }
};

const entry = (
  threadId: string,
  type: SessionMessage["type"],
  uuid: string,
  message: unknown,
  at: number | null | undefined,
  extra: Partial<SessionMessage> = {}
): SessionMessage => ({
  type,
  uuid,
  session_id: threadId,
  message,
  parent_tool_use_id: null,
  parent_agent_id: null,
  ...(typeof at === "number" ? { timestamp: new Date(at).toISOString() } : {}),
  ...extra,
});

export const userText = (content: V2.ThreadListInput[]): string =>
  content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");

/** The id a tool item's call goes by, live and stored. */
export const callId = (item: V2.ThreadListItem): string => `${item.id}:call`;

/** A tool item's call and result, as the live stream says them (codex-session.ts). */
const toolEntries = (
  threadId: string,
  item: V2.ThreadListItem,
  call: { input: unknown; name: string },
  result: { content: unknown; isError: boolean } | undefined
): SessionMessage[] => {
  const use: NeutralAssistantBlock = {
    type: "tool_use",
    id: item.id,
    name: call.name,
    input: call.input,
  };
  const entries = [
    entry(
      threadId,
      "assistant",
      callId(item),
      { role: "assistant", content: [use] },
      item.startedAtMs
    ),
  ];
  if (result) {
    const block: NeutralContentBlock = {
      type: "tool_result",
      tool_use_id: item.id,
      content: result.content,
      is_error: result.isError,
    };
    entries.push(
      entry(
        threadId,
        "user",
        `${item.id}:result`,
        { role: "user", content: [block] },
        item.completedAtMs
      )
    );
  }
  return entries;
};

/** One item of a thread as its stored entries; `turnEnd` on the turn's last answer, `compacted` what a compaction in its turn was made by. */
const itemEntries = (
  threadId: string,
  item: V2.ThreadListItem,
  { compacted, turnEnd }: { compacted: "auto" | "manual"; turnEnd: boolean }
): SessionMessage[] => {
  if (item.type === "userMessage") {
    return [
      entry(
        threadId,
        "user",
        item.id,
        { role: "user", content: userText(item.content) },
        item.startedAtMs,
        item.clientId ? { sourceUuid: item.clientId } : {}
      ),
    ];
  }
  if (item.type === "agentMessage") {
    return [
      entry(
        threadId,
        "assistant",
        item.id,
        { role: "assistant", content: [{ type: "text", text: item.text }] },
        item.completedAtMs,
        turnEnd ? { turnEnd: true } : {}
      ),
    ];
  }
  if (item.type === "reasoning") {
    const thinking = [...item.summary, ...item.content].join("\n\n");
    return thinking
      ? [
          entry(
            threadId,
            "assistant",
            item.id,
            { role: "assistant", content: [{ type: "thinking", thinking }] },
            item.completedAtMs
          ),
        ]
      : [];
  }
  if (item.type === "contextCompaction") {
    return [
      entry(
        threadId,
        "system",
        item.id,
        {
          type: "system",
          subtype: "compact_boundary",
          uuid: item.id,
          compact_metadata: { trigger: compacted },
        },
        item.completedAtMs
      ),
    ];
  }
  const call = toolUseOf(item);
  return call ? toolEntries(threadId, item, call, toolResultOf(item)) : [];
};

/** The rows of the commands that ran on past their turn and ended, as the live stream drew them (codex-session.ts). Codex dates a turn's end to the second, an item's to the millisecond. */
const backgroundEntries = (
  threadId: string,
  { completedAt, items }: V2.ThreadListTurn
): SessionMessage[] =>
  completedAt === null
    ? []
    : items.flatMap((item) =>
        item.type === "commandExecution" &&
        typeof item.completedAtMs === "number" &&
        item.completedAtMs >= (completedAt + 1) * 1000
          ? [
              entry(
                threadId,
                "system",
                `${item.id}:ended`,
                commandEnd(item),
                item.completedAtMs
              ),
            ]
          : []
      );

/** A turn's items as stored entries, its last answer marked as the turn's end. */
const turnEntries = (
  threadId: string,
  turn: V2.ThreadListTurn
): SessionMessage[] => {
  const lastAnswer =
    turn.status === "completed"
      ? turn.items.findLast((item) => item.type === "agentMessage")?.id
      : undefined;
  // A `/compact` is a turn of its own that holds the compaction alone.
  const compacted = turn.items.every(
    (item) => item.type === "contextCompaction"
  )
    ? "manual"
    : "auto";
  const entries = turn.items.flatMap((item) =>
    itemEntries(threadId, item, { compacted, turnEnd: item.id === lastAnswer })
  );
  entries.push(...backgroundEntries(threadId, turn));
  if (turn.status === "failed" && turn.error) {
    entries.push(
      entry(
        threadId,
        "assistant",
        `${turn.id}:error`,
        {
          role: "assistant",
          content: [{ type: "text", text: turn.error.message }],
        },
        turn.completedAt === null ? undefined : turn.completedAt * 1000,
        { error: turn.error.message }
      )
    );
  }
  if (turn.status === "interrupted") {
    entries.push(
      interruptedEntry(
        threadId,
        `${turn.id}:result`,
        turn.completedAt === null
          ? undefined
          : new Date(turn.completedAt * 1000).toISOString()
      )
    );
  }
  return entries;
};

/** Every entry of a stored thread, oldest first, then its calls that run now ({@link runningCalls}). */
export const codexEntries = async (
  threadId: string
): Promise<SessionMessage[]> => {
  // Taken before the read: a call that ends during it has its result in a
  // frame behind the read, or is stored by then.
  const running = [...(runningCalls.get(threadId)?.values() ?? [])];
  const stored = await inStore(async (peer) =>
    (await turnsOf(peer, threadId)).flatMap((turn) =>
      turnEntries(threadId, turn)
    )
  );
  const held = new Set(stored.map((one) => one.uuid));
  return [
    ...stored,
    // A subagent's calls are its own thread's.
    ...running
      .filter(({ item, parent }) => parent === null && !held.has(callId(item)))
      .flatMap(({ item }) => {
        const call = toolUseOf(item);
        return call ? toolEntries(threadId, item, call, undefined) : [];
      }),
  ];
};

/** Whether `entry` starts a turn: a window starts at one. */
const startsTurn = (one: SessionMessage | undefined): boolean =>
  one?.type === "user" && one.sourceUuid !== undefined
    ? true
    : one?.type === "user" &&
      typeof one.message === "object" &&
      one.message !== null &&
      "content" in one.message &&
      typeof one.message.content === "string";

/**
 * The window `ask` names of `entries`: about `limit` of them, widened back
 * to the start of a turn. The whole thread is read for it: Codex pages a
 * thread by turn, and an entry is CawCo's own cut of a turn's items.
 */
export const windowOf = (
  all: SessionMessage[],
  ask: WindowAsk
): TranscriptWindow => {
  let entries = all;
  if ("through" in ask) {
    const cut = all.findIndex((one) => one.uuid === ask.through);
    entries = cut >= 0 ? all.slice(0, cut + 1) : all;
  }
  const at = (id: string): number =>
    entries.findIndex((one) => one.uuid === id);
  let from: number;
  let to: number;
  if ("start" in ask) {
    from = ask.start === null ? 0 : Math.max(0, at(ask.start));
    to = Math.min(entries.length, from + ask.limit);
    while (to < entries.length && !startsTurn(entries[to])) {
      to += 1;
    }
  } else {
    to = "before" in ask ? Math.max(0, at(ask.before)) : entries.length;
    from = Math.max(0, to - ask.limit);
  }
  while (from > 0 && !startsTurn(entries[from])) {
    from -= 1;
  }
  return {
    entries: entries.slice(from, to),
    older: from > 0 ? (entries[from]?.uuid ?? null) : null,
    newer:
      "start" in ask && to < entries.length
        ? (entries[to]?.uuid ?? null)
        : null,
  };
};

/** A stored thread renamed in Codex's own store (`thread/name/set`). */
export const renameCodexThread = (
  threadId: string,
  name: string
): Promise<void> =>
  inStore(async (peer) => {
    try {
      await peer.request("thread/name/set", { threadId, name });
    } catch (error) {
      throw await refusedOf(error, threadId);
    }
  });

/** A stored thread deleted, with the subagents it spawned (`thread/delete`). */
export const deleteCodexThread = (threadId: string): Promise<void> =>
  inStore(async (peer) => {
    try {
      await peer.request("thread/delete", { threadId });
    } catch (error) {
      if (!noRollout(error)) {
        throw error;
      }
      provenAbsent("codex", await absentFrom(codexStore(), threadId));
    }
    provenAbsent("codex", await absentAnywhere("codex", threadId));
  });

/** How Codex refuses a thread its store holds no file of (Codex 0.180.0, `thread/resume`, `thread/fork` and `thread/delete`): the same words when its folder of threads leads to a disk that is away. */
const NO_ROLLOUT = "no rollout found";

/** Whether `error` is Codex's word that its store holds no file of a thread ({@link NO_ROLLOUT}). */
export const noRollout = (error: unknown): boolean => says(error, NO_ROLLOUT);

/** How Codex refuses a thread it has none of (0.180.0): `thread/name/set`, `thread/read` and `thread/attachment/add`, in turn. */
const NOT_THERE = [NO_ROLLOUT, "thread not loaded", "thread not found"];

/** How Codex refuses a thread it could not look for, a folder of its store not reading (0.180.0). */
const NOT_LOCATED = "failed to locate thread id";

/** How Codex refuses an id that can be no thread's, as another harness's is (0.180.0). */
const NOT_AN_ID = "invalid thread id";

/** Whether `error` is Codex's refusal in any of `words`. */
const says = (error: unknown, ...words: string[]): boolean =>
  error instanceof Error && words.some((one) => error.message.includes(one));

/**
 * What an act on a stored thread is told, refused with `error`: where Codex
 * did not find the thread, that its store can't be read, when it can't say
 * the thread is gone ({@link StoreUnread}); else Codex's own word.
 */
const refusedOf = async (
  error: unknown,
  threadId: string
): Promise<unknown> => {
  const absence: Absence = says(error, ...NOT_THERE, NOT_LOCATED)
    ? await absentFrom(codexStore(), threadId)
    : { proven: true };
  return absence.proven ? error : new StoreUnread("codex", absence);
};

/** A thread's file: `rollout-<time>-<its id>.jsonl`. */
const ROLLOUT =
  /^rollout-.+-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl/u;

/** Codex's store of threads: a rollout file each, by year, month and day. */
export const codexStore = (): Store =>
  folderStore({
    depth: 3,
    harness: "codex",
    idOf: (name) => ROLLOUT.exec(name)?.[1],
    root: join(codexStoreDir(), "sessions"),
  });

/** A tag kept on a stored thread, as a thread attachment of CawCo's (C-i). */
export const tagCodexThread = (
  threadId: string,
  tag: string | null
): Promise<void> =>
  inStore(async (peer) => {
    try {
      await peer.request("thread/attachment/add", {
        threadId,
        attachmentType: "cawco_tag",
        identityKey: "tag",
        payload: { tag },
      });
    } catch (error) {
      throw await refusedOf(error, threadId);
    }
  });

/** What a stored thread last ran with, by Codex's own record of it. */
export const codexThreadRan = (
  threadId: string
): Promise<{ effort: string | null; model: string | null; provider: string }> =>
  inStore(async (peer) => {
    const { thread } = await peer.request("thread/read", { threadId });
    return {
      model: thread.model,
      effort: thread.reasoningEffort,
      provider: thread.modelProvider,
    };
  });
