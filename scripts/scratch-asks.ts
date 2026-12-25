/**
 * Conversations of the scratch stack (scratch-stack.sh, `SCRATCH_ASKS`) with
 * what a composer can hold waiting in them, to answer by hand on a phone or
 * a desk, all on the scratch machine. The sets are alike, so a step that
 * went wrong is taken again on the next one, and the stack started again
 * puts every one back. Set <n> is:
 *
 * - "Phone check <n>" and the delegate it started, "Helper <n>". In the
 *   order the composer takes them: a permission, a question with options, a
 *   question whose words link one of its pages and a site, then the picks:
 *   the conversation's own, and the helper's two, one of them handed up
 *   into the conversation's panel, so both lists hold it.
 * - "Tall question <n>": one question taller than a phone's screen, whose
 *   words link a page to read.
 * - "While away <n>": the note left while the person was away, which links a
 *   page to read, and over it a question whose answer raises another
 *   {@link RAISE_MS} later, while the page is open. The note goes as the
 *   person goes away again, and is written again then.
 *
 *   bun scripts/scratch-asks.ts seed <db> <hub port> <machine dir> <machine> <session> <cwd> <sets>
 *     While the stack's first hub runs: the conversations' rows, their
 *     transcripts (the machine's own conversation, copied), and their pages,
 *     each made by its session's own `artifact_create`. Prints each
 *     conversation's path, and keeps their credentials in <machine dir>.
 *   bun scripts/scratch-asks.ts asks <db> <sets>
 *     With no hub on the database: the permissions and the questions, which
 *     the hub parks as it starts. A session's own `ask` puts one question at
 *     a time, and no harness is signed in here to raise a permission.
 *   bun scripts/scratch-asks.ts play <db> <hub port> <machine dir> <sets>
 *     Beside the stack's hub, until it is stopped: the notes and the
 *     questions raised later, by the sessions' own tools.
 */
import { Database } from "bun:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CLAUDE_DIR_NAME } from "../packages/core/src/claude-dirs";
import { artifactLink } from "../packages/core/src/references";
import { hubClient, refusalText } from "../packages/hub/src/client";

const titleOf = (set: number): string => `Phone check ${set}`;
const helperOf = (set: number): string => `Helper ${set}`;
const tallOf = (set: number): string => `Tall question ${set}`;
const awayOf = (set: number): string => `While away ${set}`;

/** A page's name, its set's own: a project's sessions share one shelf, where a name made again replaces the page. */
const named = (name: string, set: number): string => `${name}-${set}`;

/** How long after "Start" the next question is raised: long enough to open the note's page on a phone. */
const RAISE_MS = 15_000;
/** How often `play` looks. */
const LOOK_MS = 1000;

const [mode, path = "", ...rest] = process.argv.slice(2);
const ARGUMENTS: Record<string, number> = { asks: 1, play: 3, seed: 6 };
if (!mode || rest.length !== ARGUMENTS[mode]) {
  console.error(
    "usage: scratch-asks.ts seed <db> <hub port> <machine dir> <machine> <session> <cwd> <sets> | asks <db> <sets> | play <db> <hub port> <machine dir> <sets>"
  );
  process.exit(2);
}
const db = new Database(path);
db.run("PRAGMA busy_timeout = 5000");
const sets = Array.from({ length: Number(rest.at(-1)) }, (_, at) => at + 1);

/** A decision page of one card, its first option recommended. */
const page = (
  name: string,
  title: string,
  question: string,
  options: readonly [label: string, next: string][]
) => ({
  ask: title,
  does: "pick",
  kind: "page",
  name,
  pick: "quick",
  program: [
    `root = Decisions(${JSON.stringify(title)}, [c])`,
    `c = Decision("c", ${JSON.stringify(question)}, [${options.map((_, at) => `o${at}`).join(", ")}], "It is the one most people will expect.", [], [], false, null, "behaviour")`,
    ...options.map(
      ([label, next], at) =>
        `o${at} = Option("o${at}", ${JSON.stringify(label)}, ${JSON.stringify(next)}, ${at === 0})`
    ),
  ].join("\n"),
  title,
});

/** A page of its own to read, not to answer: what a question or a note links. */
const reading = (name: string, title: string) => ({
  ask: title,
  does: "try",
  html: `<!doctype html><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:16px system-ui;margin:16px"><h1>${title}</h1>${Array.from({ length: 12 }, (_, at) => `<p>${at + 1}. A queued ask keeps its place while the hub starts again, and the badge on the tray counts it once, whoever raised it.</p>`).join("")}`,
  kind: "page",
  name,
  title,
});

/** Where `seed` keeps the sessions' credentials for `play`, by session id. */
const credentialsIn = (machineDir: string): string =>
  join(machineDir, "asks.json");

/** The stack's hub, asked with `credential` where it takes one. */
const hubAt = (port: string, credential?: string) =>
  hubClient(
    `http://127.0.0.1:${port}`,
    (url, init) => fetch(url, init),
    credential ? { headers: { authorization: `Bearer ${credential}` } } : {}
  );

/** One of session `id`'s own tool calls, through the hub's tool door: what it answered, refused or not. */
const callDoor = async (
  port: string,
  id: string,
  credential: string,
  name: string,
  args: object
): Promise<{ done: boolean; said: string }> => {
  const { data, error } = await hubAt(port, credential)
    .api.delegation.call({ instanceId: id })
    .post({ name, arguments: { ...args } });
  return error
    ? { done: false, said: refusalText(error) }
    : { done: !data.isError, said: JSON.stringify(data.content) };
};

const seed = async (
  port: string,
  machineDir: string,
  machine: string,
  session: string,
  cwd: string
): Promise<void> => {
  /** The machine's own conversation, whose folder and turns every set's sessions take. */
  const [transcript] = [
    ...new Bun.Glob(
      `home/${CLAUDE_DIR_NAME}/projects/*/${session}.jsonl`
    ).scanSync({
      cwd: machineDir,
      absolute: true,
      dot: true,
    }),
  ];
  if (!transcript) {
    throw new Error(`no transcript of ${session} under ${machineDir}`);
  }
  const turns = readFileSync(transcript, "utf8");

  /** Session `id` as one of the scratch machine's, asleep, and the credential its own calls carry. */
  const place = (id: string, title: string, parent: string | null): string => {
    const own = randomUUID();
    writeFileSync(
      join(dirname(transcript), `${own}.jsonl`),
      turns.replaceAll(session, own)
    );
    const now = Date.now();
    db.run(
      `UPDATE instances SET machine_id = ?, session_id = ?, cwd = ?, harness = 'claude', title = ?, parent_instance_id = ?,
         status = 'sleeping', end_intent = NULL, wrote_at = ?, updated_at = ?, origin = ? WHERE id = ?`,
      [
        machine,
        own,
        cwd,
        title,
        parent,
        now,
        now,
        parent ? "delegate" : "person",
        id,
      ]
    );
    const credential = randomBytes(32).toString("base64url");
    db.run(
      `INSERT INTO session_identities (instance_id, credential_hash, installed_at) VALUES (?, ?, ?)
         ON CONFLICT (instance_id) DO UPDATE SET credential_hash = excluded.credential_hash, installed_at = excluded.installed_at`,
      [id, createHash("sha256").update(credential).digest("hex"), now]
    );
    return credential;
  };

  const call = async (
    id: string,
    credential: string,
    name: string,
    args: object
  ): Promise<void> => {
    const { done, said } = await callDoor(port, id, credential, name, args);
    if (!done) {
      throw new Error(`${name} for ${id}: ${said}`);
    }
  };

  const credentials: Record<string, string> = {};
  /** A conversation of its own, beside the first of its set, with a page to read. */
  const alone = async (
    id: string,
    title: string,
    name: string
  ): Promise<void> => {
    credentials[id] = place(id, title, null);
    await call(
      id,
      credentials[id],
      "artifact_create",
      reading(name, "Queue badges, drawn")
    );
  };

  const tops = db
    .query<{ id: string }, [string, number]>(
      "SELECT id FROM instances WHERE parent_instance_id IS NULL AND session_id IS NOT ? AND id NOT IN (SELECT instance_id FROM work_items) ORDER BY updated_at DESC, id LIMIT ?"
    )
    .all(session, sets.length * 3);
  const items = db
    .query<{ id: string; instance: string }, [number]>(
      "SELECT w.id, w.instance_id AS instance FROM work_items w JOIN instances i ON i.id = w.instance_id GROUP BY w.instance_id ORDER BY w.id LIMIT ?"
    )
    .all(sets.length);
  for (const set of sets) {
    const [lead, tall, away] = tops
      .slice((set - 1) * 3, set * 3)
      .map((row) => row.id);
    const item = items[set - 1];
    if (!(lead && tall && away && item)) {
      throw new Error(`the fixture holds no session for set ${set}`);
    }
    const leads = place(lead, titleOf(set), null);
    const helps = place(item.instance, helperOf(set), lead);
    db.run(
      "UPDATE instances SET work_item_id = ?, project_id = (SELECT project_id FROM instances WHERE id = ?) WHERE id = ?",
      [item.id, lead, item.instance]
    );
    db.run(
      "UPDATE work_items SET parent_instance_id = ?, title = ?, ended_at = NULL WHERE id = ?",
      [lead, helperOf(set), item.id]
    );
    await call(
      lead,
      leads,
      "artifact_create",
      page(
        named("queue-look", set),
        "How a queued ask looks",
        "Which look for a queued ask?",
        [
          ["A chip", "It stands on the tray row."],
          ["A row", "It stands in the list."],
        ]
      )
    );
    await call(
      item.instance,
      helps,
      "artifact_create",
      page(
        named("queue-owner", set),
        "Who drains the queue",
        "Who drains the queue?",
        [
          ["The hub", "One place does it."],
          ["Each session", "Each does its own."],
        ]
      )
    );
    // A page its maker handed up: the conversation's panel holds it, and its maker's list still names it.
    db.run(
      "UPDATE artifacts SET instance_id = ? WHERE made_by = ? AND name = ?",
      [lead, item.instance, named("queue-owner", set)]
    );
    await call(lead, leads, "artifact_show", {
      id: named("queue-owner", set),
    });
    await call(
      item.instance,
      helps,
      "artifact_create",
      page(
        named("queue-when", set),
        "When the queue drains",
        "When does the queue drain?",
        [
          ["At the start", "As the hub starts."],
          ["Each minute", "On a clock."],
        ]
      )
    );
    await alone(tall, tallOf(set), named("tall-badges", set));
    await alone(away, awayOf(set), named("away-badges", set));
    console.log(
      `scratch-asks: ${titleOf(set)} /session/${lead}, ${helperOf(set)} /session/${item.instance}, ${tallOf(set)} /session/${tall}, ${awayOf(set)} /session/${away}`
    );
  }
  writeFileSync(credentialsIn(machineDir), JSON.stringify(credentials), {
    mode: 0o600,
  });
};

/** The session titled `title`, and its page `name`. */
const standing = (
  title: string,
  name: string
): { id: string; page: string } => {
  const row = db
    .query<{ id: string; page: string }, [string, string]>(
      "SELECT i.id, a.id AS page FROM instances i JOIN artifacts a ON a.made_by = i.id WHERE i.title = ? AND a.name = ?"
    )
    .get(title, name);
  if (!row) {
    throw new Error(`no conversation "${title}" with its page ${name}`);
  }
  return row;
};

/** The id of the question over "While away"'s note, whose answer raises the next. */
const startAskOf = (id: string): string => `ask_${id}`;

/** More words than a phone's screen holds, `linked` among them. */
const tallWords = (linked: string): string =>
  [
    `Should the queue's badges follow ${linked} on every screen?`,
    "Today the tray counts an ask once for the session that raised it and once more for the one it was handed up to, so a delegate's pick reads as two. The drawing counts it once, wherever it stands, and names the delegate beside it.",
    "On a phone the badge stands on the tab bar and the list opens over the conversation. On a desk it stands in the sidebar's row, and the list opens beside it. Both read from the one count, so an ask answered on one is gone from the other in the same second.",
    "The hub's restart is the hard case. An ask raised while it was down is filed late, with the time it was raised and not the time it was heard, so the list keeps its order. The badge waits for the hub's greeting before it shows a number, and never shows one it has to take back.",
    "Three sessions have it wrong now: the release proof, the recorder's upload, and the nightly sweep. Each keeps a count of its own, and each is a page of code that goes once they read the shared one.",
    "Nothing here changes what an ask says or who may answer it.",
  ].join("\n\n");

/** A question as the hub keeps one. */
const questionOf = (
  words: string,
  since: string,
  options: readonly [label: string, next: string][]
) => ({
  asked: {
    blocks: true,
    questions: [
      {
        kind: "go-ahead",
        multiSelect: false,
        options: options.map(([label, next]) => ({ label, next })),
        question: words,
      },
    ],
    since,
    waits: { stopped: "The queue's badges wait on this." },
  },
});

/** What the conversations wait on beside their pages, the one raised first the first a composer takes; and the person away, as the notes are written to one who is. */
const asks = (): void => {
  const from = Date.now() - 60_000;
  const raise = (
    id: string,
    instance: string,
    at: number,
    kind: string,
    kept: object
  ): void => {
    db.run(
      "INSERT INTO asks (id, instance_id, state, raised_at, kind, routed_to_parent, kept) VALUES (?, ?, 'open', ?, ?, 0, ?)",
      [id, instance, from + at * 1000, kind, JSON.stringify(kept)]
    );
  };
  db.run(
    "INSERT INTO presence_settings (id, appear_away, away_since, back_at) VALUES ('person', 0, ?, NULL) ON CONFLICT (id) DO UPDATE SET away_since = excluded.away_since, back_at = NULL",
    [from]
  );
  for (const set of sets) {
    const { id: lead, page: look } = standing(
      titleOf(set),
      named("queue-look", set)
    );
    const tall = standing(tallOf(set), named("tall-badges", set));
    raise(
      `ask_${randomUUID()}`,
      tall.id,
      0,
      "question",
      questionOf(
        tallWords(artifactLink(tall.page, "the drawing")),
        "The drawing is ready.",
        [
          ["Follow it", "Every screen takes the one count."],
          ["Phones only", "The desk keeps its own for now."],
          ["Leave it", "Nothing changes."],
        ]
      )
    );
    const away = standing(awayOf(set), named("away-badges", set));
    raise(
      startAskOf(away.id),
      away.id,
      0,
      "question",
      questionOf(
        `Raise a question in ${RAISE_MS / 1000} seconds?`,
        "The next step opens the page in the note under this.",
        [["Start", "Open the note's page, and wait."]]
      )
    );
    const raised: [kind: string, kept: object][] = [
      [
        "permit",
        {
          asked: {
            input: {
              command: "bun run test:binary",
              description: "Run the release proof",
            },
            tool: "Bash",
          },
        },
      ],
      [
        "question",
        questionOf("Put it live tonight?", "The fix is ready.", [
          ["Tonight", "It ships at 22:00."],
          ["Tomorrow", "It waits for the morning."],
        ]),
      ],
      [
        "question",
        questionOf(
          `Does ${artifactLink(look, "the queue's look")} follow [the badge guide](https://example.com/badges)?`,
          `It is drawn in ${artifactLink(look, "How a queued ask looks")}.`,
          [
            ["It does", "It ships as drawn."],
            ["Not yet", "It is drawn again first."],
          ]
        ),
      ],
    ];
    for (const [at, [kind, kept]] of raised.entries()) {
      raise(`ask_${randomUUID()}`, lead, at, kind, kept);
    }
  }
};

/** Writes each "While away" its note whenever the person is away and it has none, and raises its next question {@link RAISE_MS} after "Start". */
const play = async (port: string, machineDir: string): Promise<never> => {
  const credentials: Record<string, string> = JSON.parse(
    readFileSync(credentialsIn(machineDir), "utf8")
  );
  const waiting = sets.map((set) => ({
    ...standing(awayOf(set), named("away-badges", set)),
    /** When its next question is raised; none before "Start", and none again after. */
    due: null as number | null,
    raised: false,
  }));
  const answered = db.query<{ id: string }, [string]>(
    "SELECT id FROM asks WHERE id = ? AND state <> 'open'"
  );
  const noted = db.query<{ at: number }, [string]>(
    "SELECT n.at FROM away_notes n, presence_settings p WHERE n.instance_id = ? AND n.since = p.away_since"
  );
  const away = db.query<{ away_since: number }, []>(
    "SELECT away_since FROM presence_settings WHERE away_since IS NOT NULL AND back_at IS NULL"
  );
  const call = async (
    id: string,
    name: string,
    args: object
  ): Promise<void> => {
    const { done, said } = await callDoor(
      port,
      id,
      credentials[id] ?? "",
      name,
      args
    );
    if (!done) {
      console.error(`scratch-asks: ${name} for ${id}: ${said}`);
    }
  };
  while ((await hubAt(port).health.get()).error) {
    await Bun.sleep(LOOK_MS);
  }
  for (;;) {
    for (const one of waiting) {
      if (away.get() && !noted.get(one.id)) {
        await call(one.id, "set_away_note", {
          note: `The queue's badges are drawn: ${artifactLink(one.page, "Queue badges, drawn")}. They count an ask once, wherever it stands.\n\nThe release proof passed, and nothing is live yet.`,
        });
      }
      if (one.due === null && answered.get(startAskOf(one.id))) {
        one.due = Date.now() + RAISE_MS;
      }
      if (one.due !== null && !one.raised && Date.now() >= one.due) {
        one.raised = true;
        await call(one.id, "ask", {
          questions: [
            {
              kind: "go-ahead",
              options: [
                { label: "Keep it", next: "It stays as drawn." },
                { label: "Drop it", next: "It is drawn again." },
              ],
              question: "Keep the delegate's name on the badge?",
            },
          ],
          since: "The page is open.",
          waits: {
            goesOn: "The rest of the drawing goes on.",
            stopped: "The badge's words wait on this.",
          },
        });
      }
    }
    await Bun.sleep(LOOK_MS);
  }
};

const given = (at: number): string => rest[at] ?? "";
if (mode === "seed") {
  await seed(given(0), given(1), given(2), given(3), given(4));
} else if (mode === "play") {
  await play(given(0), given(1));
} else {
  asks();
}
db.close();
