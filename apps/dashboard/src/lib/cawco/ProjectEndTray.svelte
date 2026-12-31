<script lang="ts">
  /**
   * End a project, forgotten or deleted for good: the running-sessions tray
   * (StopTray) on the end's job (stop-work.svelte.ts), standing in the page
   * under the control that asked (project-end.svelte.ts): the project head's
   * `⋯` or a folder's row in the rail. Each of those places draws one of these with its own `at`;
   * the tray shows at the one it stands at, and the forget parked meanwhile
   * shows its line (StopParked) under the project's row in the rail, or,
   * while that row is not drawn (a phone's closed sheet), under the head.
   * Caw turned off with what he started still stopping (CawLeadSwitch) is
   * the same kind of work on the same project, so it parks here too, and
   * its tray stands here when reopened here.
   *
   * With nothing running it is the plain question: its verb, the end,
   * "Forgotten" or "Deleted" held in place, then the project's page leaves
   * for home (a forget with the toast that brings it back).
   * With sessions running it stops them first on one press ("Stop 3 and
   * forget"; a second, "Stop 3 mid-turn and forget", only when a turn would
   * be cut short), each row confirmed as its machine ends it,
   * and the delete runs once the ring is whole ("Forgetting…", "Forgotten").
   * The hub refuses the delete while anything of the project runs, so a
   * failure keeps the project: the row says why, and Try again stops what
   * is left. Put away part-way, the forget goes on (The Work Outlives Its
   * Surface Rule): the stops land, and the delete runs once none is left.
   *
   * Nothing here holds the page: pressing something else meanwhile breaks
   * nothing, since the hub refuses the delete while anything of the project
   * still runs, and the tray says so.
   */
  import { projectEndWords } from "@cawco/core/words/project-ends";
  import type { Attachment } from "svelte/attachments";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { cn } from "#lib/utils.js";
  import { type EndKind, endAtRail, endHost } from "./project-end.svelte";
  import type { ProjectRow } from "./projects";
  import RowFault from "./RowFault.svelte";
  import StopParked from "./StopParked.svelte";
  import StopTray from "./StopTray.svelte";
  import { stopWork } from "./stop-work.svelte";
  import { keptSends } from "./stores/machines";
  import { projectRunning } from "./stores/projects.svelte";

  let {
    at,
    projectId,
    parks = false,
    opener,
    listed = false,
    class: className,
  }: {
    /** This place: the end asked here (`head:<id>`, `rail:<id>`) shows here. */
    at: string;
    /** The project this place belongs to. */
    projectId: string;
    /**
     * This place is where the project's stops are parked (its rail row).
     * Any other place (the head) parks them only while that row is not
     * drawn (a phone's rail is a sheet, drawn only while open), so the line
     * stands in one place, one press from the page.
     */
    parks?: boolean;
    /** What asks here (the head's More, the row's link): the focus goes back to it as the tray is put away. */
    opener?: () => HTMLElement | null | undefined;
    /** It stands under a row of a `reflow` list, which makes the room of what unfolds here (ui/collapsible `Unfold`). */
    listed?: boolean;
    class?: string;
  } = $props();

  const project = $derived(endHost.at === at ? endHost.project : null);
  const kind = $derived(endHost.at === at ? endHost.kind : null);
  /** The project's stop jobs: its forget or delete, and Caw turned off; parked, each shows here. */
  const jobs = $derived(stopWork.on(projectId));
  /** The rail's row stands for the project's parked stops; this place does while it is not drawn. */
  const parksHere = $derived(parks || !stopWork.drawn(endAtRail(projectId)));
  /** Reading what runs was refused: said here, with Try again. */
  let unread = $state<string | null>(null);
  /** Reading what runs for the end asked here. */
  let reading = $state(false);
  /** The latest read: an answer to an earlier one (an end since replaced) is dropped. */
  let latest = 0;

  /** Reads what runs for `asked`; the tray unfolds on the answer. */
  function read(asked: ProjectRow, end: EndKind): void {
    latest += 1;
    const mine = latest;
    reading = true;
    unread = null;
    Promise.all([
      projectRunning(asked.id),
      end === "delete" ? keptSends("project", asked.id) : 0,
    ])
      .then(([running, waiting]) => {
        if (mine === latest) {
          reading = false;
          stopWork.askEnd(end, asked, at, running, waiting);
          endHost.close();
        }
      })
      .catch((error: unknown) => {
        if (mine === latest) {
          reading = false;
          unread = failureWords(error);
        }
      });
  }

  // An end asked here: read what runs. Put away: nothing read stands.
  $effect(() => {
    const asked = project;
    const end = kind;
    if (asked && end) {
      read(asked, end);
      return;
    }
    latest += 1;
    reading = false;
    unread = null;
  });

  /**
   * The ask while what runs is read, or the read refused: in hand as its
   * tray is, so Escape takes the end back before the tray can stand, and
   * the focus goes back to what asked.
   */
  const inHand: Attachment<HTMLElement> = (node) => {
    node.focus({ focusVisible: false, preventScroll: true });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        endHost.close();
        opener?.()?.focus();
      }
    };
    node.addEventListener("keydown", onEscape);
    return () => node.removeEventListener("keydown", onEscape);
  };

  // This place can hold a tray while it is drawn (stop-work `reopen`).
  $effect(() => stopWork.place(at));

  // This place goes (its page left, its row dropped) while the end it
  // asked is still being read: the ask ends with it. A job already asked
  // is the work's, and goes on.
  $effect(() => () => {
    if (endHost.at === at) {
      endHost.close();
    }
  });
</script>

{#if project && kind && (reading || unread !== null)}
  {const asked = $derived(project)}
  {const end = $derived(kind)}
  <div
    data-slot="end-asked"
    class="outline-none"
    tabindex="-1"
    {@attach inHand}
  >
    <!-- The forget was pressed: said here while what runs is read, so the
         press is answered before the tray can be. -->
    {#if reading}
      <!-- In the host's indent for a line: the meta line, a spinner at its
           start. -->
      <p
        class={cn(
          "mark-line type-meta m-0 flex items-center mark-inside py-inside ps-fault-indent pe-fault-end text-tx-2",
          className
        )}
        role="status"
      >
        <Spinner aria-hidden="true" box="small" />
        <span>{projectEndWords.reading}</span>
      </p>
    {/if}
    <RowFault
      reads
      again={() => read(asked, end)}
      class={className}
      {listed}
      reason={unread}
    />
  </div>
{/if}
{#each jobs as job (job.kind)}
  {#if job.at === at}
    <StopTray class={className} {job} {listed} {opener} />
  {/if}
  <!-- Caw's off tray put away in his settings is said there while they
       stand open (CawLeadSwitch); here once they close. Reopened here (his
       settings closed meanwhile), this is its place, and it parks here. -->
  {#if parksHere && !(job.kind === "caw-off" && job.at !== at && stopWork.drawn(job.at))}
    <StopParked {at} class={className} {job} />
  {/if}
{/each}
