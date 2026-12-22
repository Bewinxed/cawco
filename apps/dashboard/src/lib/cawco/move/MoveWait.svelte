<script lang="ts">
  import {
    MOVE_JOB_STEPS,
    type MoveJob,
    type MoveStep,
    moveSourceName,
    moveSize as sizeWords,
  } from "@cawco/core/move";
  import type { PermissionResult } from "@cawco/core/session-messages";
  import { askWords } from "@cawco/core/words/asks";
  import { commonWords } from "@cawco/core/words/common";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { type Component, untrack } from "svelte";
  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  /**
   * A session whose project is moving to its machine (its row on the board
   * as `moving` from the move's start), before its process exists, and the
   * moment it hands over to it (design §2, the staged wait;
   * the owner's picks B "Bar + MB" and C: a move nobody said yes to in New
   * session asks for it here, as its first step). Drawn from the hub's job
   * as it stands now and never replayed: a step done before the pane opened
   * is simply done.
   *
   * Caw stands in for the wait under the Real Wait Rule: nothing for the
   * first --duration-loop, then his `loading`, the steps landing after his
   * enter. An ask is not a wait: it shows at once, with no Caw. A failure
   * keeps him over the steps (the owner's pick), in `needs-you` until his
   * failed phase is drawn.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { Progress } from "#lib/components/ui/progress/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import {
    type StepInk,
    type StepStatus,
    ThinkingStep,
    ThinkingSteps,
  } from "#lib/components/ui/thinking-steps/index.js";
  import {
    IconClose,
    IconError,
    IconNeedsYou,
    IconStop,
    IconSuccess,
    IconTick,
  } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/arrives.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { msOf } from "#lib/platform/motion/time.js";
  import { browser } from "$app/env";
  import ErrorText from "../ErrorText.svelte";
  import Caw from "../home/Caw.svelte";
  import { machineName } from "../home/home-state.svelte";
  import { cancelMove, retryMove } from "../move.svelte";
  import RowFault from "../RowFault.svelte";
  import { answerFor, submitCommand } from "../stores/commands.svelte";
  import { workspace } from "../workspace/workspace.svelte";
  import MoveAskBody from "./MoveAsk.svelte";

  /** A step row's own act (the ask's Move it, a failed step's Try again). */
  const claim = claimPrimary();

  let { job, phone = false }: { job: MoveJob; phone?: boolean } = $props();

  type Phase = "done" | "active" | "ahead" | "failed" | "stopped" | "asking";

  const WORKING: ReadonlySet<string> = new Set(MOVE_JOB_STEPS);
  const MOVE_IT = spawnWords.moveIt;
  const DONT_MOVE = spawnWords.dontMove;

  const source = $derived(machineName(job.sourceMachineId));
  const target = $derived(machineName(job.targetMachineId));
  const fromHub = $derived(job.from.kind === "hub");
  const big = $derived(job.ask?.bigFiles ?? []);
  const bigBytes = $derived(big.reduce((sum, file) => sum + file.bytes, 0));

  const plural = (count: number, word: string): string =>
    `${count} ${word}${count === 1 ? "" : "s"}`;

  /** The step the job stands at: working, failed at or stopped at; none once started. */
  const at = $derived.by((): MoveStep | undefined => {
    if (job.stage === "failed") {
      return job.error?.stage;
    }
    if (job.stage === "cancelled") {
      return job.stoppedAt;
    }
    return MOVE_JOB_STEPS.find((step) => step === job.stage);
  });
  const asking = $derived(job.stage === "approval" && Boolean(job.askId));

  function phaseOf(step: MoveStep): Phase {
    if (job.stage === "started") {
      return "done";
    }
    const here = at ? job.steps.indexOf(at) : 0;
    const index = job.steps.indexOf(step);
    if (index !== here) {
      return index < here ? "done" : "ahead";
    }
    if (job.stage === "failed") {
      return "failed";
    }
    if (job.stage === "cancelled") {
      return "stopped";
    }
    return step === "approval" && job.askId ? "asking" : "active";
  }

  /** What a step says while it runs. */
  function running(step: MoveStep): string {
    switch (step) {
      case "approval":
        return job.ask?.gitInit
          ? "Initialising the repository"
          : `Moving ${plural(big.length, "file")} to large files`;
      case "snapshot":
        return `Snapshotting your work on ${source}`;
      case "clone":
        return fromHub
          ? "Cloning from the hub"
          : `Fetching from ${moveSourceName(job.from)}`;
      case "lfs":
        return "Downloading large files";
      case "start":
        break;
    }
    return `Starting the session on ${target}`;
  }

  /** What a step says once it is done; the last one is the ready line. */
  function finished(step: MoveStep): string {
    switch (step) {
      case "approval":
        if (job.ask?.gitInit) {
          return `Initialised with 1 commit${big.length > 0 ? ` and ${plural(big.length, "large file")}` : ""}`;
        }
        return `Moved ${plural(big.length, "file")} to large files, ${sizeWords(bigBytes)}`;
      case "snapshot":
        return job.snapshot?.files
          ? `Snapshot of your work on ${source}, ${plural(job.snapshot.files, "file")}`
          : `Snapshot of your work on ${source}`;
      case "clone":
        // A folder that was no repository had no history to size.
        return `${fromHub ? "Cloned" : "Fetched"}${job.bytes > 0 && !job.ask?.gitInit ? ` ${sizeWords(job.bytes)}` : ""}`;
      case "lfs":
        return job.lfs
          ? `Large files, ${sizeWords(job.lfs.bytes)} in ${plural(job.lfs.files, "file")}`
          : "Large files";
      case "start":
        break;
    }
    return job.moved
      ? [job.moved, job.stayed].filter(Boolean).join(". ")
      : `Ready on ${target}`;
  }

  function labelOf(step: MoveStep, phase: Phase): string {
    switch (phase) {
      case "done":
        return finished(step);
      case "ahead":
        if (step === "start") {
          return `Ready on ${target}`;
        }
        return step === "lfs" && job.lfs
          ? `Downloading ${sizeWords(job.lfs.bytes)} of large files`
          : running(step);
      case "failed":
        return step === "start"
          ? `Ready on ${target}, but the session didn't start`
          : `${running(step)} failed`;
      case "stopped":
        return `${running(step)}, stopped`;
      case "asking":
        return job.ask?.gitInit
          ? `${job.projectName} isn't a git repository yet`
          : `${job.projectName} has ${plural(big.length, "big file")} to send separately`;
      case "active":
        break;
    }
    return running(step);
  }

  const GLYPHS: Record<Phase, Component | "dot"> = {
    done: IconSuccess,
    active: Spinner,
    ahead: "dot",
    failed: IconError,
    stopped: IconStop,
    asking: IconNeedsYou,
  };
  /** Each phase's glyph ink; a step still ahead keeps the kit's muted one. */
  const INK: Record<Phase, StepInk | undefined> = {
    done: "done",
    active: "active",
    ahead: undefined,
    failed: "fail",
    stopped: "muted",
    asking: "attn",
  };
  const STATUS: Record<Phase, StepStatus> = {
    done: "complete",
    active: "active",
    ahead: "ahead",
    failed: "complete",
    stopped: "complete",
    asking: "complete",
  };

  /**
   * The rows drawn: while the move waits on its yes, the ask alone (what
   * "Move it" would run is its Details; nothing has run, so no step is drawn
   * ahead of the answer); once it runs, every step, in order, until the
   * session starts; then the ready line alone, the others folding shut (the
   * One Object Rule).
   */
  const rows = $derived(
    job.steps
      .filter((step) => {
        if (asking) {
          return step === "approval";
        }
        return job.stage !== "started" || step === "start";
      })
      .map((step) => {
        const phase = phaseOf(step);
        return { step, phase, label: labelOf(step, phase) };
      })
  );

  /** The step whose act is the wait's: the first row asking or failed. Every such row carries one, and this row's alone holds the primary. */
  const actingStep = $derived(
    rows.find((row) => row.phase === "asking" || row.phase === "failed")?.step
  );

  /* ── Bytes ───────────────────────────────────────────────────────────── */

  /** "140 of 340 MB", or "640 MB of 2.1 GB" across units. */
  function partWords(bytes: number, total: number): string {
    const done = sizeWords(bytes);
    const whole = sizeWords(total);
    const [count, unit] = done.split(" ");
    return unit === whole.split(" ")[1]
      ? `${count} of ${whole}`
      : `${done} of ${whole}`;
  }
  const share = (bytes: number, total: number): number =>
    // @limit external: a percentage runs from 0 to 100
    total > 0 ? Math.min(100, Math.floor((bytes / total) * 100)) : 0;

  /**
   * "· 3 min left": a step whose remaining time, at the last ten seconds'
   * rate, is past two breaths says so after its bytes, read once a breath.
   */
  const RATE_WINDOW_MS = 10_000;
  /** `--duration-breath` as the browser resolves it, in ms. */
  function breathMs(): number {
    const probe = document.createElement("div");
    probe.style.transitionDuration = "calc(var(--duration-loop) * 2)";
    document.body.append(probe);
    const value = getComputedStyle(probe).transitionDuration;
    probe.remove();
    return msOf(value);
  }
  let samples: { at: number; bytes: number }[] = [];
  let sampledStage = "";
  let left = $state("");
  $effect(() => {
    const { progress, stage } = job;
    if (!progress) {
      samples = [];
      left = "";
      return;
    }
    if (stage !== sampledStage) {
      sampledStage = stage;
      samples = [];
      left = "";
    }
    const now = performance.now();
    samples = [
      ...samples.filter((one) => now - one.at <= RATE_WINDOW_MS),
      { at: now, bytes: progress.bytes },
    ];
  });
  /** Bytes are moving: the reading below runs once a breath for as long as they do. */
  const transferring = $derived(Boolean(job.progress));
  $effect(() => {
    if (!transferring) {
      return;
    }
    const breath = breathMs();
    const timer = setInterval(() => {
      const { progress } = job;
      const [first] = samples;
      const last = samples.at(-1);
      if (!(progress && first && last) || last.at - first.at < 1000) {
        left = "";
        return;
      }
      const rate = (last.bytes - first.bytes) / ((last.at - first.at) / 1000);
      const seconds = rate > 0 ? (progress.total - progress.bytes) / rate : 0;
      if (seconds * 1000 <= 2 * breath) {
        left = "";
        return;
      }
      left =
        seconds >= 90
          ? `${Math.round(seconds / 60)} min left`
          : `${Math.ceil(seconds)} s left`;
    }, breath);
    return () => clearInterval(timer);
  });

  /* ── The wait, and Caw ───────────────────────────────────────────────── */

  /** The Real Wait Rule: a move older than the grace is no fresh wait. */
  let graceOver = $state(
    untrack(
      () =>
        browser &&
        Date.now() - Date.parse(job.createdAt) >= dur("--duration-loop")
    )
  );
  $effect(() => {
    if (graceOver) {
      return;
    }
    const grace = setTimeout(() => {
      graceOver = true;
    }, dur("--duration-loop"));
    return () => clearTimeout(grace);
  });
  const waiting = $derived(WORKING.has(job.stage) && !asking);
  const failed = $derived(job.stage === "failed");
  /** Caw is wanted: a wait past its grace, or a failure (he stays over the steps). */
  const cawWanted = $derived(graceOver && (waiting || failed));
  let cawThere = $state(false);
  /** His first enter has played: the steps land after it. */
  let entered = $state(false);
  $effect(() => {
    if (cawWanted) {
      cawThere = true;
    }
  });
  const columnShown = $derived(
    asking || job.stage === "cancelled" || (graceOver && (entered || !cawThere))
  );

  /* ── The person ──────────────────────────────────────────────────────── */

  /**
   * The last answer sent to the approval, from here or from any surface
   * showing the ask (`answerFor`, as Needs you's row reads it): its stage is
   * the card's truth. Out, both buttons hold; refused, the hub's words stand
   * under them and either can be pressed again, the card being the
   * refusal's one surface while the ask stands (stores/commands.svelte.ts
   * `noteCommandFailure`); taken, the ask leaves.
   */
  const sent = $derived(job.askId ? answerFor(job.askId) : null);
  const answered = $derived(sent !== null && sent.stage !== "failed");
  /** Which answer was pressed here, for its failed mark. */
  let pressed = $state<typeof MOVE_IT | typeof DONT_MOVE | null>(null);
  const answerRefused = $derived.by(() => {
    if (sent?.stage !== "failed") {
      return null;
    }
    return sent.reason
      ? `${askWords.cantSendAnswer} ${sent.reason}`
      : askWords.cantSendAnswer;
  });
  /** The approval card's answer, through the same channel as every ask's. */
  function answer(choice: typeof MOVE_IT | typeof DONT_MOVE): void {
    const { ask, askId } = job;
    if (!(ask && askId) || answered) {
      return;
    }
    const result: PermissionResult = {
      behavior: "allow",
      updatedInput: { answers: { [ask.title]: choice } },
    };
    pressed = choice;
    // Parked on the session's own row, which reads "Needs you" until now.
    submitCommand(job.targetInstanceId, job.targetMachineId, {
      kind: "permission.answer",
      intent: { requestId: askId, result },
    });
  }

  /**
   * Why the last Cancel or Retry was refused, under the button pressed: the
   * wait stays as it was, and that button tries again.
   */
  let refused = $state<{ by: "cancel" | "retry"; reason: string } | null>(null);
  const refusedBy = (by: "cancel" | "retry") =>
    refused?.by === by
      ? `Couldn't ${by === "cancel" ? "stop" : "retry"} the move: ${refused.reason}`
      : null;

  let stopping = $state(false);
  /**
   * Cancel: the hub stops the step in flight. The wait itself turns: its
   * steps fold to "Stopped." with what stayed on disk, and Close; the tab
   * stays until the person closes it.
   */
  async function cancel(): Promise<void> {
    stopping = true;
    refused = null;
    try {
      await cancelMove(job.id);
    } catch (cause) {
      refused = {
        by: "cancel",
        reason: failureWords(cause),
      };
    } finally {
      stopping = false;
    }
  }

  let retrying = $state(false);
  async function retry(): Promise<void> {
    retrying = true;
    refused = null;
    try {
      await retryMove(job.id);
    } catch (cause) {
      refused = {
        by: "retry",
        reason: failureWords(cause),
      };
    } finally {
      retrying = false;
    }
  }

  /** A Cancel the hub can still act on: not once the session is starting. */
  const cancellable = $derived(waiting && job.stage !== "start");
</script>

<div
  data-slot="wait"
  class="group/wait flex flex-col items-center justify-center gap-groups flex-auto min-h-0 overflow-y-auto pt-inset fold-room-inset px-inset data-phone:justify-start data-phone:pbs-inset data-phone:fold-room-safe-foot"
  data-move={job.id}
  data-phone={phone || undefined}
>
  <!-- A stopped move has no Caw and no room for him: its column starts at
       the same top whatever stage it stopped at, as on the phone app. -->
  <div
    data-move-wait-empty={!cawThere || undefined}
    data-gone={job.stage === "cancelled" || undefined}
    class="grid place-items-center min-h-32 group-data-phone/wait:min-h-24 data-move-wait-empty:invisible data-gone:hidden"
  >
    {#if cawThere}
      <Caw
        next={["loading", "needs-you"]}
        onentered={() => {
          entered = true;
        }}
        ongone={() => {
          cawThere = false;
        }}
        present={cawWanted}
        size={phone ? 96 : 128}
        status={failed ? "needs-you" : "loading"}
      />
    {/if}
  </div>

  {#if columnShown}
    <div data-slot="column" class="grid gap-items w-full max-w-140" in:crossIn>
      <ThinkingSteps>
        {#each rows as row, index (row.step)}
          <Unfold comesIn={false}
            ><div data-slot="row" class="min-w-0" data-phase={row.phase}>
              <ThinkingStep
                icon={GLYPHS[row.phase]}
                ink={INK[row.phase]}
                isLast={index === rows.length - 1}
                label={row.label}
                status={STATUS[row.phase]}
              >
                {#if row.step === "snapshot" && job.snapshot?.branch && row.phase !== "ahead"}
                  <code
                    data-slot="sub"
                    class="type-code text-tx-2 wrap-anywhere"
                    >{job.snapshot.branch}</code
                  >
                {/if}
                {#if (row.step === "clone" || row.step === "lfs") && row.phase === "active" && job.progress}
                  {const progress = $derived(job.progress)}
                  <Unfold
                    ><div class="grid gap-inside pbs-inside">
                      <Progress
                        aria-label={row.label}
                        value={share(progress.bytes, progress.total)}
                      />
                      <Facts
                        data-num
                        data-slot="meta"
                        facts={[
                          `${share(progress.bytes, progress.total)}%`,
                          partWords(progress.bytes, progress.total),
                          left,
                        ]}
                        figures="tabular"
                      />
                    </div></Unfold
                  >
                {/if}
                <!-- The file in flight, when it is one of several: alone, it is
                   the stage, and its row would repeat the bar above. -->
                {#if row.step === "lfs" && row.phase === "active" && job.lfsFile && (job.lfs?.files ?? 0) > 1}
                  {const file = $derived(job.lfsFile)}
                  <Unfold
                    ><div
                      class="grid grid-cols-(--file-cols) items-center gap-items"
                      style:--file-cols={"minmax(0, 1fr) calc(var(--spacing) * 24) auto"}
                    >
                      {#key file.file}
                        <!-- The large file in flight: its path cut from the start
                         (rtl), read from the left like every line above it. -->
                        <span
                          data-slot="path"
                          class="row-start-1 col-start-1 truncate text-left type-code text-tx-2 dir-rtl"
                          title={file.file}
                          in:crossIn
                          out:crossOut><bdi>{file.file}</bdi></span
                        >
                      {/key}
                      <Progress value={share(file.bytes, file.total)} />
                      <span
                        data-num
                        data-slot="meta"
                        class="type-meta text-tx-2 num"
                        >{partWords(file.bytes, file.total)}</span
                      >
                    </div></Unfold
                  >
                {/if}
                {#if row.phase === "asking" && job.ask}
                  <!-- Under a finger its rows open to 16px, so the Details
                     fold's 44px area and the answers' under it both stand
                     whole (DESIGN.md, The 44 Touch Rule: "clusters open their
                     gap on touch"). -->
                  <Unfold
                    ><div class="mbs-inside">
                      <div
                        class={elevatedVariants({
                          look: "panel",
                          class: "grid gap-items coarse:gap-groups",
                        })}
                        data-slot="move-wait-card"
                      >
                        <p class="m-0 type-label text-tx">{job.ask.title}</p>
                        <MoveAskBody ask={job.ask} />
                        <div class="flex justify-between gap-groups">
                          <Button
                            disabled={answered}
                            failed={answerRefused !== null &&
                              pressed === DONT_MOVE}
                            onclick={() => answer(DONT_MOVE)}
                            size="sm"
                            variant="neutral"
                          >
                            <IconClose data-slot="deny" class="text-tx-2" />
                            <span>{DONT_MOVE}</span>
                          </Button>
                          <!-- The yes is the action, coral as in New session's step 2. -->
                          <Button
                            primary={row.step === actingStep
                              ? claim
                              : undefined}
                            disabled={answered}
                            failed={answerRefused !== null &&
                              pressed === MOVE_IT}
                            onclick={() => answer(MOVE_IT)}
                            size="sm"
                          >
                            <IconTick />
                            <span>{MOVE_IT}</span>
                          </Button>
                        </div>
                        {#if answerRefused}
                          <div data-slot="move-wait-refused">
                            <ErrorText
                              message={answerRefused}
                              title="The hub refused that answer"
                            />
                          </div>
                        {/if}
                      </div>
                    </div></Unfold
                  >
                {/if}
                {#if row.phase === "failed" && job.error}
                  <Unfold
                    ><div data-slot="failure" class="mbs-inside">
                      <Alert role="alert" variant="destructive">
                        <!-- The machine's words, unless they only repeat the step's. -->
                        {#if job.error.message !== row.label}
                          <AlertTitle>{job.error.message}</AlertTitle>
                        {/if}
                        <AlertDescription>
                          {#if job.error.detail}
                            <code
                              data-slot="detail"
                              class="block type-code whitespace-pre-wrap wrap-anywhere"
                              >{job.error.detail}</code
                            >
                          {/if}
                          {#if job.error.stage === "clone"}
                            <span>The partial clone is removed first.</span>
                          {/if}
                          <span
                            data-slot="alert-actions"
                            class="flex flex-wrap justify-end gap-items mbs-items"
                          >
                            <Button
                              disabled={retrying}
                              failed={refused?.by === "cancel"}
                              label="Cancel"
                              onclick={cancel}
                              pending={stopping}
                              pendingLabel="Stopping…"
                              size="sm"
                              variant="neutral"
                            />
                            <Button
                              disabled={stopping}
                              failed={refused?.by === "retry"}
                              label={commonWords.tryAgain}
                              onclick={retry}
                              pending={retrying}
                              pendingLabel="Retrying…"
                              size="sm"
                              primary={row.step === actingStep
                                ? claim
                                : undefined}
                            />
                          </span>
                          <RowFault
                            reason={refusedBy("cancel") ?? refusedBy("retry")}
                          />
                        </AlertDescription>
                      </Alert>
                    </div></Unfold
                  >
                {/if}
              </ThinkingStep>
            </div></Unfold
          >
        {/each}
      </ThinkingSteps>
      {#if job.stage === "cancelled"}
        <p class="m-0 type-meta text-tx-2" in:crossIn>
          {["Stopped.", job.kept].filter(Boolean).join(" ")}
        </p>
      {/if}
    </div>
    <!-- Cancel and Close are one control in one place: bordered, its edge on
         the glyph column, the foot's whole width on a phone (design 2g). -->
    <div
      data-slot="foot"
      class="flex flex-col items-start gap-inside w-full max-w-140 group-data-phone/wait:mbs-auto"
    >
      {#if cancellable}
        <Button
          data-foot-button
          class="group-data-phone/wait:w-full"
          failed={refused?.by === "cancel"}
          label="Cancel"
          onclick={cancel}
          pending={stopping}
          pendingLabel="Stopping…"
          variant="neutral"
        />
        {#if !failed}
          <RowFault reason={refusedBy("cancel")} />
        {/if}
      {:else if job.stage === "cancelled"}
        <Button
          data-foot-button
          class="group-data-phone/wait:w-full"
          onclick={() => workspace.close(job.targetInstanceId)}
          variant="neutral">Close</Button
        >
      {/if}
    </div>
  {/if}
</div>
