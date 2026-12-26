<script lang="ts" module>
  import type { FsEntry } from "@cawco/core/protocol";
  import { unhandled } from "@cawco/core/unhandled";
  import { machineFs } from "../stores/machines";

  /** Where a session works, as the Location form edits it. */
  export interface LocationFields {
    dir: string;
    informational?: boolean;
    locked: boolean;
    machineId: string;
    machineName: string;
    mode: "dir" | "repo";
    ondir: (dir: string) => void;
    onmode: (mode: "dir" | "repo") => void;
    onoverride: () => void;
    onrepo: (repo: string) => void;
    /** Validation line under the field; empty when nothing to say. */
    reading: string;
    repo: string;
  }

  /**
   * What starting the session does with the location, as the machine's files
   * say it now: clones the repository into the folder, uses the clone
   * already there, cannot clone into a folder that holds something else,
   * or works in a folder that is not there.
   */
  type Outcome =
    | { kind: "clones" | "uses" | "other"; repo: string; target: string }
    | { kind: "missing"; path: string };

  /** A folder's listing, or that it is not there; unread when the machine did not say. */
  async function listing(
    machineId: string,
    path: string
  ): Promise<FsEntry[] | "missing" | "unread"> {
    try {
      const read = await machineFs(machineId, "list", path);
      switch (read.kind) {
        case "answered":
          return read.value;
        case "unanswered":
          return "unread";
        default:
          return unhandled("read", read);
      }
    } catch (cause) {
      return cause instanceof Error && cause.message.startsWith("ENOENT:")
        ? "missing"
        : "unread";
    }
  }

  /** A file's text; null when it is not there or the machine did not say. */
  async function text(machineId: string, path: string): Promise<string | null> {
    try {
      const read = await machineFs(machineId, "read", path);
      return read.kind === "answered" ? read.value : null;
    } catch {
      return null;
    }
  }

  const ORIGIN_SECTION = /^\s*\[remote\s+"origin"\]\s*$/u;
  const SECTION = /^\s*\[/u;
  const URL_LINE = /^\s*url\s*=\s*(\S+)\s*$/u;
  const GITDIR = /^gitdir:\s*(\S+)/u;

  /** The origin's URL in a git config's text (`[remote "origin"]`, `url = …`). */
  function originIn(config: string): string | null {
    let inOrigin = false;
    for (const line of config.split("\n")) {
      if (SECTION.test(line)) {
        inOrigin = ORIGIN_SECTION.test(line);
      } else if (inOrigin) {
        const url = URL_LINE.exec(line)?.[1];
        if (url) {
          return url;
        }
      }
    }
    return null;
  }

  /** `path` with its `.` and `..` resolved, from `base` when it is relative. */
  function resolved(base: string, path: string): string {
    const parts: string[] = [];
    const whole =
      path.startsWith("/") || path.startsWith("~") ? path : `${base}/${path}`;
    for (const part of whole.split("/")) {
      if (part === "..") {
        parts.pop();
      } else if (part && part !== ".") {
        parts.push(part);
      }
    }
    return whole.startsWith("/") ? `/${parts.join("/")}` : parts.join("/");
  }

  /**
   * The origin of the checkout at `target`: its `.git/config`'s, or for a
   * worktree (a `.git` file naming its git dir) the main checkout's, which
   * the worktree's `commondir` names. Null when it has none, or none is read.
   */
  async function originAt(
    machineId: string,
    target: string
  ): Promise<string | null> {
    const own = await text(machineId, `${target}/.git/config`);
    if (own !== null) {
      return originIn(own);
    }
    const pointer = GITDIR.exec(
      (await text(machineId, `${target}/.git`)) ?? ""
    )?.[1];
    if (!pointer) {
      return null;
    }
    const gitDir = resolved(target, pointer);
    const common = (await text(machineId, `${gitDir}/commondir`))?.trim();
    const config = await text(
      machineId,
      `${common ? resolved(gitDir, common) : gitDir}/config`
    );
    return config === null ? null : originIn(config);
  }
</script>

<script lang="ts">
  import {
    isGitUrl,
    repoIdentity,
    repoLeaf,
    repoPath,
  } from "@cawco/core/protocol";
  import { spawnWords } from "@cawco/core/words/spawn";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Fold, Unfold } from "#lib/components/ui/collapsible/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  /**
   * Location (§1.5, §2.8), the location chip's popover: Repository | Folder.
   * Repository picks one of the machine's GitHub repositories, or takes a
   * pasted git URL on any host (RepoPicker), and clones it into the folder
   * the path box names; Folder works in that folder. The path box browses
   * the selected machine's real folders through `machineFs`. One line under
   * them says what starting does, from the machine's files: the clone it
   * makes or the one already there it uses (agent session.ts `cloneRepo`
   * reuses a clone whose origin is the repository), a folder in the way, or
   * a folder that is not there.
   */
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import {
    IconFolder as Folder,
    IconFolderOpen as FolderOpen,
    IconArrowLeft as Left,
    IconArrowRight as Right,
    IconSearch as Search,
    IconChevronUp as Up,
  } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { didntAnswer } from "../hub/control";
  import { TRY_AGAIN } from "../unanswered";
  import { LOCATION_SETTLE_MS } from "./new-session.svelte";
  import RepoPicker from "./RepoPicker.svelte";

  const primary = claimPrimary();

  let {
    mode,
    onmode,
    dir,
    ondir,
    locked,
    onoverride,
    repo,
    onrepo,
    machineId,
    machineName,
    reading,
    informational = false,
    oncommit,
    shown = true,
    asked = false,
  }: LocationFields & {
    /** The folder holds Start: its field takes the focus as the popover opens. */
    asked?: boolean;
    /**
     * The location is set: Enter in the search or the path box, or "Use
     * this folder". The popover holding the form closes on it, and the next
     * keys go back where the reader was typing.
     */
    oncommit?: () => void;
    /** It stands shown; put away and shown again, its repository picker starts afresh (RepoPicker `shown`). */
    shown?: boolean;
  } = $props();
  const uid = $props.id();
  function commitOnEnter(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      oncommit?.();
    }
  }
  let browsing = $state(false);
  let path = $state("~");
  let folders = $state<FsEntry[]>([]);
  let listingFolders = $state(false);
  /** The folder a listing of couldn't be had: its illustrated state, with Try again. */
  let listError = $state("");
  let failedAt = $state("");
  let request = 0;
  const trailing = /\/+$/u;
  const rootPrefix = /^~\/?|^\//u;
  const crumbs = $derived.by(() => {
    const root = path.startsWith("/") ? "/" : "~";
    const rest = path.replace(rootPrefix, "").split("/").filter(Boolean);
    return [
      { label: root, to: root },
      ...rest.map((label, i) => ({
        label,
        to: `${root === "/" ? "" : root}/${rest.slice(0, i + 1).join("/")}`,
      })),
    ];
  });
  const canGoUp = $derived(crumbs.length > 1);
  async function list(next: string) {
    request += 1;
    const id = request;
    listingFolders = true;
    listError = "";
    try {
      const read = await machineFs(machineId, "list", next);
      if (id !== request) {
        return;
      }
      let rows: FsEntry[];
      switch (read.kind) {
        case "answered":
          rows = read.value;
          break;
        case "unanswered":
          // The listing on screen stands; this says why it did not move.
          console.warn(
            didntAnswer(machineId, read, {
              missed: spawnWords.location.listingMissed,
              again: TRY_AGAIN,
            })
          );
          failedAt = next;
          listError = spawnWords.location.folderUnread(next);
          return;
        default:
          unhandled("read", read);
      }
      path = next;
      folders = rows
        .filter((row) => row.kind === "dir")
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (cause) {
      if (id !== request) {
        return;
      }
      console.warn(failureWords(cause));
      failedAt = next;
      listError = spawnWords.location.folderUnread(next);
    } finally {
      if (id === request) {
        listingFolders = false;
      }
    }
  }
  function toggleBrowse() {
    browsing = !browsing;
    if (browsing) {
      const start = dir.trim().replace(trailing, "");
      list(start.startsWith("/") || start.startsWith("~") ? start : "~");
    }
  }
  function enter(name: string) {
    list(`${path === "/" ? "" : path.replace(trailing, "")}/${name}`);
  }
  function goUp() {
    const up = crumbs.at(-2);
    if (up) {
      list(up.to);
    }
  }
  function useFolder() {
    ondir(path);
    browsing = false;
    oncommit?.();
  }

  /** The folder the path box names, as the machine places it: `~` when it names none. */
  const base = $derived(dir.trim().replace(trailing, "") || "~");
  const url = $derived(mode === "repo" && isGitUrl(repo) ? repo.trim() : "");

  /**
   * The outcome as last read, kept on screen while the next is read (its
   * words change in place), and gone where there is nothing to say: no
   * repository picked, or a folder that is there.
   */
  let outcome = $state<Outcome | null>(null);
  /** The location the last read was asked for, so a pick reads at once and typing waits. */
  let askedBase = "";
  $effect(() => {
    const id = machineId;
    const folder = base;
    const clone = url;
    const repoMode = mode === "repo";
    if (!id || (repoMode && !clone)) {
      outcome = null;
      return;
    }
    let stale = false;
    const typed = folder !== askedBase;
    askedBase = folder;
    const timer = setTimeout(
      async () => {
        const next = await outcomeOf(id, folder, clone);
        if (!stale && next !== "unread") {
          outcome = next;
        }
      },
      typed ? LOCATION_SETTLE_MS : 0
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });

  async function outcomeOf(
    id: string,
    folder: string,
    clone: string
  ): Promise<Outcome | null | "unread"> {
    const there = await listing(id, folder);
    if (there === "unread") {
      return "unread";
    }
    if (!clone) {
      return there === "missing" ? { kind: "missing", path: folder } : null;
    }
    const into = `${folder === "/" ? "" : folder}/${repoLeaf(clone)}`;
    const entry =
      there === "missing"
        ? undefined
        : there.find((one) => one.name === repoLeaf(clone));
    if (!entry) {
      return { kind: "clones", repo: clone, target: into };
    }
    if (entry.kind !== "dir") {
      return { kind: "other", repo: clone, target: into };
    }
    const origin = await originAt(id, into);
    return {
      kind:
        origin && repoIdentity(origin) === repoIdentity(clone)
          ? "uses"
          : "other",
      repo: clone,
      target: into,
    };
  }

  /**
   * The outcome's sentence, and the path in it that is set apart: the last
   * read's, in the mode it was read for, until the next read replaces it.
   */
  const said = $derived.by((): { path: string; sentence: string } | null => {
    if (!outcome || (outcome.kind === "missing") !== (mode === "dir")) {
      return null;
    }
    switch (outcome.kind) {
      case "missing":
        return {
          path: outcome.path,
          sentence: spawnWords.location.folderMissing(
            outcome.path,
            machineName
          ),
        };
      case "clones":
        return {
          path: outcome.target,
          sentence: spawnWords.location.clones(
            repoPath(outcome.repo),
            outcome.target,
            machineName
          ),
        };
      case "uses":
        return {
          path: outcome.target,
          sentence: spawnWords.location.usesClone(outcome.target, machineName),
        };
      case "other":
        return {
          path: outcome.target,
          sentence: spawnWords.location.holdsOther(outcome.target, machineName),
        };
      default:
        return unhandled("outcome", outcome);
    }
  });

  /** The browser under the path box folds open and shut; read when a fold plays, the duration a root token. */
  /** The mark cell every field and row of the popover leads with: one column, so marks and words start on shared edges. */
  const LEAD = "grid w-row-compact flex-none place-items-center self-stretch";
</script>

<section class="grid min-w-0 gap-groups px-inset py-items">
  <Tabs
    class="justify-self-start"
    onValueChange={(next: string) => {
      if (next === "dir" || next === "repo") {
        onmode(next);
      }
    }}
    size="compact"
    value={mode}
  >
    <TabsList aria-label={spawnWords.location.source}>
      <TabItem label={spawnWords.location.repository} value="repo">
        {#snippet lead()}
          <ProviderLogo provider="github" />
        {/snippet}
      </TabItem>
      <TabItem icon={Folder} label={spawnWords.location.folder} value="dir" />
    </TabsList>
  </Tabs>

  <!-- Its column's gap back as it folds shut. -->
  <Fold clock="in-out" data-slot="repo" gap="groups" open={mode === "repo"}>
    <RepoPicker
      focus={mode === "repo"}
      {machineId}
      {machineName}
      {oncommit}
      {onrepo}
      {repo}
      {shown}
    />
  </Fold>

  <div data-slot="path" class="grid min-w-0 gap-items">
    <!-- Over a repository the field is where its clone goes, a second
         thing, so it says so; with Folder chosen just above, the field is
         that folder and needs no label of its own. -->
    {#if mode === "repo"}
      <span class="text-tx-2 type-label" id={`${uid}-path`}
        >{spawnWords.location.cloneInto}</span
      >
    {/if}
    <!-- What it holds is clipped to its corners and is no scroller (the
         browser's foot sticks past it to the popover's), so as its grid's
         item it takes no width of its own content's: `min-w-0`, or the
         folder rows widened the popover past a phone's edge. The frame
         clips nothing itself, or it would clip its focus edge
         (`control control-field`): its inside does, a box laid over the frame's border
         box with a clear border of the frame's width, so it clips on the
         frame's inner radius. -->
    <InputGroup.Root
      class="min-w-0"
      data-locked={locked || undefined}
      data-slot="location-section-field"
      {locked}
      look="frame"
    >
      <div
        class="-m-px min-w-0 overflow-clip fold-bleed rounded-inherit border border-transparent"
      >
        <div
          data-slot="row"
          class="flex h-control-lg items-center gap-items pe-items"
        >
          <span class={LEAD}
            ><FolderOpen
              data-location-section-lead
              class="size-icon-16 text-label-orange"
            /></span
          >
          <input
            aria-invalid={reading && !informational ? true : undefined}
            aria-label={mode === "repo"
              ? undefined
              : spawnWords.location.workIn}
            aria-labelledby={mode === "repo" ? `${uid}-path` : undefined}
            autocapitalize="off"
            data-autofocus={(asked && mode === "dir") || undefined}
            class="min-h-control-sm min-w-0 flex-1 p-0 type-body coarse:text-input-floor font-(family-name:--font-mono) text-tx placeholder:text-tx-2 max-phone:min-h-control-lg"
            id="session-dir"
            oninput={(event) => ondir(event.currentTarget.value)}
            onkeydown={commitOnEnter}
            placeholder={spawnWords.location.directoryPlaceholder}
            readonly={locked}
            spellcheck="false"
            value={dir}
          />
          {#if locked}
            <Badge class="flex-none" size="cell" variant="live"
              >{spawnWords.location.fromProject}</Badge
            >
            <Button
              class="flex-none"
              onclick={onoverride}
              size="sm"
              tone="quiet"
              variant="ghost"
            >
              {spawnWords.location.override}
            </Button>
          {:else}
            <Button
              class="flex-none"
              aria-expanded={browsing}
              disabled={!machineId}
              id="session-browse"
              onclick={toggleBrowse}
              size="sm"
              variant="neutral"
            >
              {#if browsing}
                <Up class="size-icon-16 flex-none text-tx-2" /><span
                  >{spawnWords.location.close}</span
                >
              {:else}
                <Search class="size-icon-16 flex-none text-tx-2" />
                <span>{spawnWords.location.browse}</span>
              {/if}
            </Button>
          {/if}
        </div>
        <Fold clock="in-out" open={browsing} solid>
          <div class="min-h-0">
            <div class="border-t border-t-ui">
              <!-- The machine and the crumb on one line at every width. The
                   folder you are in stands whole at the crumb's end (its name
                   ending in an ellipsis only past the whole row); the folders
                   above it scroll sideways in the room left, opening at their
                   end, the one above yours: a right-to-left scroller starts at
                   its right, round a left-to-right run of crumbs. -->
              <div
                class="flex items-center gap-items border-b border-b-ui p-items ps-inset"
              >
                <Badge data-slot="machine" size="cell">{machineName}</Badge>
                <div
                  data-slot="crumbs"
                  class="flex min-w-0 flex-1 items-center gap-inside type-code whitespace-nowrap text-tx-2"
                >
                  {#if crumbs.length > 1}
                    <div
                      data-slot="above"
                      class="min-w-0 overflow-x-auto fold-flat dir-rtl"
                    >
                      <div
                        class="inline-flex items-center gap-inside align-middle"
                        dir="ltr"
                      >
                        {#each crumbs.slice(0, -1) as crumb (crumb.to)}
                          <Button
                            data-slot="crumb"
                            class="min-w-control-lg"
                            face="path"
                            onclick={() => list(crumb.to)}
                            size="lg"
                            tone="muted"
                            variant="ghost"
                          >
                            {crumb.label}
                          </Button>
                          <span aria-hidden="true" class="text-tx-2">/</span>
                        {/each}
                      </div>
                    </div>
                  {/if}
                  <Button
                    data-slot="crumb"
                    aria-current="location"
                    class="max-w-full min-w-control-lg"
                    face="path"
                    onclick={() => list(path)}
                    size="lg"
                    width="shrink"
                  >
                    <span class="block truncate">{crumbs.at(-1)?.label}</span>
                  </Button>
                </div>
              </div>
              <!-- In the sheet the folders run on in the surface, its one
                   scroller, and pass under the foot that sticks to its floor:
                   a scroller of their own there stood under the foot on a
                   phone's short surface, a finger on them moving only them,
                   so the rows under the foot could not be reached. -->
              <div
                class={[
                  "grid content-box-start gap-0 overflow-auto p-rows fold-flat in-data-ns-dialog:max-h-none in-data-ns-dialog:overflow-visible",
                  !listError && "max-h-49",
                ]}
              >
                {#if canGoUp}
                  <Button
                    align="row"
                    face="path"
                    onclick={goUp}
                    tone="muted"
                    variant="ghost"
                    width="shrink"
                  >
                    <Left /><span>{spawnWords.location.parentFolder}</span>
                  </Button>
                {/if}
                {#if listingFolders}
                  <div
                    data-slot="location-section-empty"
                    class="px-inset py-items text-center wrap-anywhere text-tx-2 type-meta"
                    role="status"
                  >
                    {spawnWords.location.loadingFolders}
                  </div>
                {:else if listError}
                  <!-- Illustrated, meaningful, recoverable (L-adbeb0): Try
                       again, or back to the folder that listed, whole in a
                       room of its own past the folders' cap. -->
                  <div class="h-60 max-phone:h-48">
                    <EmptyState
                      actionSize="sm"
                      fits
                      kind="failed"
                      pad="pane"
                      retry={() => list(failedAt)}
                      scene="page-missing"
                      secondary={{
                        label: spawnWords.location.backTo(path),
                        onclick: () => list(path),
                      }}
                      title={listError}
                    />
                  </div>
                {:else}
                  {#each folders as folder (`${path}/${folder.name}`)}
                    <Button
                      align="row"
                      face="path"
                      onclick={() => enter(folder.name)}
                      title={folder.name}
                      variant="ghost"
                      width="shrink"
                    >
                      <Folder
                        class="size-icon-16 flex-none"
                        style={`color:${folder.name.startsWith(".") ? "var(--color-tx-2)" : "var(--color-label-orange)"}`}
                      />
                      <span data-slot="name" class="min-w-0 flex-1 truncate"
                        >{folder.name}</span
                      >
                      {#if folder.git}
                        <span
                          data-slot="git"
                          class="flex-none font-sans text-tx-2 type-meta"
                          >{spawnWords.location.gitRepository}</span
                        >
                      {/if}
                      <Right class="size-icon-16 flex-none text-tx-2" />
                    </Button>
                  {/each}
                  {#if !folders.length}
                    <div
                      data-slot="location-section-empty"
                      class="px-inset py-items text-center wrap-anywhere text-tx-2 type-meta"
                      role="status"
                    >
                      {spawnWords.location.noSubfolders}
                    </div>
                  {/if}
                {/if}
              </div>
              <!-- The foot stands whole on the popover's floor while what is
                   above it scrolls (the popover is held to the room it has, a
                   phone's above all): it sticks to the surface's foot, the one
                   scroller round it (the field clips, it does not scroll). Sticky
                   stops inside that surface's padding (glide-popover
                   `p-rows`), where the rows came out again below the foot,
                   so it goes on by as much. -->
              <div
                data-slot="browse-foot"
                class="sticky -bottom-inside flex items-center justify-between gap-items border-t border-t-ui ground-here p-items max-phone:flex-wrap"
              >
                <span
                  data-slot="path"
                  class="min-w-0 truncate text-tx-2 type-code max-phone:basis-full"
                  title={path}>{path}</span
                >
                <Button
                  {primary}
                  class="flex-none max-phone:w-full"
                  onclick={useFolder}
                  size="sm"
                >
                  {spawnWords.location.useFolder}
                </Button>
              </div>
            </div>
          </div>
        </Fold>
      </div>
    </InputGroup.Root>
  </div>

  {#if said}
    {const at = $derived(said.sentence.indexOf(said.path))}
    <Unfold
      ><p
        data-slot="outcome"
        aria-live="polite"
        class="m-0 min-w-0 text-pretty text-tx-2 type-meta"
      >
        {#if at >= 0}{said.sentence.slice(0, at)}<code
            class="type-code wrap-anywhere text-tx">{said.path}</code
          >{said.sentence.slice(
            at + said.path.length
          )}{:else}{said.sentence}{/if}
      </p></Unfold
    >
  {/if}
</section>
