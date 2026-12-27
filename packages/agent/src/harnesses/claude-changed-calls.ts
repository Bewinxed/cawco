/**
 * What a hook changed of a Claude Code call, from what Claude Code itself
 * says of it: a hook's answer (its `updatedInput`), which it reports as the
 * hook ends (`hook_response`) and stores beside the call (`hook_success`),
 * and the input a call ran with, which it says once the call has
 * (`PostToolUse`, `PostToolUseFailure`). The assistant message that made the
 * call keeps the input the model wrote, live and stored.
 *
 * Of several hooks that change one call, "the last one to finish takes
 * effect" (code.claude.com/docs/en/hooks), and their answers are reported
 * and stored as they finish (read on 2.1.329, 2.1.345 and 2.1.358).
 *
 * A hook that answers an ask (`PermissionRequest`) is told no call's id, and
 * Claude Code stores that it decided, never what it changed. What such a call
 * ran with is handed back to Claude Code as a note ({@link ranNote}), which
 * it stores beside the call and shows the model nothing of. A hook of
 * anyone's can say such words too, so the note is signed with a key no
 * workspace reads.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ClaudeLine, ClaudeRecord } from "@cawco/core/claude-lines";
import { isRecord } from "@cawco/core/is-record";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import type { NeutralToolUse } from "@cawco/core/session-messages";
import { writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import { changedCallIn } from "../fleet-hook-guard";
import { fieldOf } from "../json-field";

type Input = Readonly<Record<string, unknown>>;

/** A change a hook's answer makes to a call. */
export interface HookChange {
  /** The hook, as the person knows it. */
  readonly by?: string;
  /** The call, by its `tool_use` id. */
  readonly call?: string;
  /** The call's whole input, as the hook has it. */
  readonly input: Input;
  /** Claude Code stores the answer beside the call. */
  readonly isStored: boolean;
}

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : "";

const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

/** The event whose hooks answer ahead of a call. */
const AHEAD = "PreToolUse";

/** Whether what a hook printed may change its call: asked before it is parsed, as most change nothing. */
const mayChange = (stdout: unknown): boolean =>
  textOf(stdout).includes("updatedInput");

/** The change a hook of `event` that printed `stdout` and `stderr` made to its call, if any: one of any other event changes none, whatever it prints. */
export const changeIn = (
  event: unknown,
  stdout: unknown,
  stderr: unknown
): HookChange | undefined => {
  if (!mayChange(stdout)) {
    return;
  }
  let answer: unknown;
  try {
    answer = JSON.parse(textOf(stdout));
  } catch {
    // Claude Code reads it as text, which changes nothing.
    return;
  }
  const said = fieldOf(answer, "hookSpecificOutput");
  const isAhead = event === AHEAD;
  const holder =
    event === "PermissionRequest" ? fieldOf(said, "decision") : said;
  const input = fieldOf(holder, "updatedInput");
  if (!((isAhead || holder !== said) && isRecord(input))) {
    return;
  }
  const guard = changedCallIn(textOf(stderr));
  return {
    input,
    isStored: isAhead,
    ...(guard ? { by: guard.hook } : {}),
    ...(guard?.call ? { call: guard.call } : {}),
  };
};

/** Whether `input`, which a call ran with, is what `change` made of it: Claude Code may add a field's default. */
export const ranAs = (change: HookChange, input: Input): boolean =>
  Object.entries(change.input).every(([key, value]) =>
    isDeepStrictEqual(input[key], value)
  );

/** `call` with `input` in place of what the model wrote, by the hook `by`; as the model wrote it where that is the same. */
export const callAs = (
  { changed, ...made }: NeutralToolUse,
  input: unknown,
  by: string | undefined
): NeutralToolUse => {
  const from = changed ? changed.from : made.input;
  return isDeepStrictEqual(input, from)
    ? { ...made, input: from }
    : {
        ...made,
        changed: { ...(by === undefined ? {} : { by }), from },
        input,
      };
};

/** What begins a note of CawCo's in what a hook of its own says to Claude Code: its signature and its {@link RanSchema} follow. */
const RAN = "cawco-ran-call ";

const RanSchema = z.object({
  by: z.string().optional(),
  /** The fields the model wrote that the call ran without. */
  gone: z.array(z.string()),
  /** The fields it ran with that the model didn't write, or wrote otherwise. */
  set: z.record(z.string(), z.unknown()),
});

const keyFile = (): string => join(cawcoDataDir(), "ran-calls.key");

const readKey = async (): Promise<string> => {
  const kept = Bun.file(keyFile());
  if (await kept.exists()) {
    return await kept.text();
  }
  const made = randomBytes(32).toString("base64url");
  await writeStateFile(keyFile(), made, { mode: 0o600 });
  return made;
};

let noteKey: Promise<string> | undefined;

/** The signature of `said`, a note on `call`. */
const signed = async (call: string, said: string): Promise<string> => {
  noteKey ??= readKey();
  return createHmac("sha256", await noteKey)
    .update(`${call}\0${said}`)
    .digest("hex");
};

/** What `call` ran with, for Claude Code to store beside it: only what differs from what the model wrote, as a long note is kept in a file of its own. */
export const ranNote = async ({
  changed,
  id,
  input,
}: NeutralToolUse): Promise<string> => {
  const from = isRecord(changed?.from) ? changed.from : {};
  const ran = isRecord(input) ? input : {};
  const said = JSON.stringify({
    ...(changed?.by === undefined ? {} : { by: changed.by }),
    gone: Object.keys(from).filter((name) => !(name in ran)),
    set: Object.fromEntries(
      Object.entries(ran).filter(
        ([name, value]) => !isDeepStrictEqual(value, from[name])
      )
    ),
  } satisfies z.infer<typeof RanSchema>);
  return `${RAN}${await signed(id, said)} ${said}`;
};

/** Whether `line` shows such a note, which its call's row says already: Claude Code reports what a hook says (`informational`). */
export const showsNote = (line: unknown): boolean =>
  fieldOf(line, "subtype") === "informational" &&
  textOf(fieldOf(line, "content")).includes(RAN);

/** What a hook said, when Claude Code kept it in a file for its length. */
const KEPT_IN_FILE = /^<persisted-output>[\s\S]*?saved to: (.+)$/mu;

/** The call a stored line says something of the change of, by its `tool_use` id; undefined for any other line. */
export const changedCallOf = ({
  attachment,
}: ClaudeLine): string | undefined => {
  const call = fieldOf(attachment, "toolUseID");
  const type = fieldOf(attachment, "type");
  const content = textOf(fieldOf(attachment, "content"));
  return typeof call === "string" &&
    ((type === "hook_success" && mayChange(fieldOf(attachment, "stdout"))) ||
      (type === "hook_system_message" &&
        (content.startsWith(RAN) || KEPT_IN_FILE.test(content))))
    ? call
    : undefined;
};

/** What a stored line says a call ran with, given what the model wrote. */
interface StoredChange {
  readonly by?: string;
  readonly input: (from: Input) => Input;
}

/** The note `content` holds on `call`, out of the transcript at `path`: none it can't vouch for. */
const noteIn = async (
  path: string,
  call: string,
  content: string
): Promise<StoredChange | undefined> => {
  const file = KEPT_IN_FILE.exec(content)?.[1];
  const note =
    file === undefined
      ? content
      : // Claude Code's own folder for the conversation, wherever it has moved.
        await readFile(
          join(
            dirname(path),
            basename(path, ".jsonl"),
            "tool-results",
            basename(file)
          ),
          "utf8"
        ).catch(() => "");
  if (!note.startsWith(RAN)) {
    return;
  }
  const at = note.indexOf(" ", RAN.length);
  const given = Buffer.from(note.slice(RAN.length, at));
  const said = note.slice(at + 1);
  const wanted = Buffer.from(await signed(call, said));
  if (!(given.length === wanted.length && timingSafeEqual(given, wanted))) {
    return;
  }
  const { by, gone, set } = RanSchema.parse(JSON.parse(said));
  return {
    ...(by === undefined ? {} : { by }),
    input: (from) => ({
      ...Object.fromEntries(
        Object.entries(from).filter(([name]) => !gone.includes(name))
      ),
      ...set,
    }),
  };
};

const storedChange = async (
  path: string,
  call: string,
  attachment: unknown
): Promise<StoredChange | undefined> => {
  if (fieldOf(attachment, "type") !== "hook_success") {
    return await noteIn(path, call, textOf(fieldOf(attachment, "content")));
  }
  const change = changeIn(
    fieldOf(attachment, "hookEvent"),
    fieldOf(attachment, "stdout"),
    fieldOf(attachment, "stderr")
  );
  // One no guard of CawCo's stands around is known by what it runs.
  const by = change?.by ?? textOf(fieldOf(attachment, "command"));
  return (
    change && {
      ...(by ? { by } : {}),
      input: () => change.input,
    }
  );
};

/** The calls whose results `line` holds that Claude Code says ran with an input other than the model's, by a hook (`executedInput`, stored from a version between 2.1.329 and 2.1.345 on): its other source is the answer to an ask. */
const changedResults = (line: ClaudeRecord): string[] =>
  listOf(fieldOf(line.executedInput, "sources")).some(
    (source) => source !== "permission-answer"
  )
    ? listOf(fieldOf(line.message, "content")).flatMap((block) => {
        const call = fieldOf(block, "tool_use_id");
        return typeof call === "string" ? [call] : [];
      })
    : [];

/** How a stored call ran, given the call as the model wrote it. */
export type CallReader = (call: NeutralToolUse) => NeutralToolUse;

/**
 * Reads each call as `lines` of the transcript at `path` say it ran, in the
 * order they were written: the last that says of a call stands. A note that
 * names no hook is of an input CawCo saw no hook change, so it counts where
 * Claude Code says a hook did. A change it says and nothing stored holds
 * leaves the call as the model wrote it, marked.
 */
export const callReader = async (
  path: string,
  lines: readonly (ClaudeRecord | undefined)[]
): Promise<CallReader> => {
  const changes = new Map<string, StoredChange[]>();
  const changed = new Set<string>();
  for (const line of lines) {
    if (!line) {
      continue;
    }
    for (const call of changedResults(line)) {
      changed.add(call);
    }
    const call = changedCallOf(line);
    const change = call && (await storedChange(path, call, line.attachment));
    if (call && change) {
      changes.set(call, [...(changes.get(call) ?? []), change]);
    }
  }
  return (call) => {
    const said = (changes.get(call.id) ?? []).filter(
      ({ by }) => by !== undefined || changed.has(call.id)
    );
    const last = said.at(-1);
    if (last) {
      return callAs(
        call,
        last.input(isRecord(call.input) ? call.input : {}),
        last.by ?? said.findLast(({ by }) => by !== undefined)?.by
      );
    }
    return changed.has(call.id)
      ? { ...call, changed: { from: call.input } }
      : call;
  };
};
