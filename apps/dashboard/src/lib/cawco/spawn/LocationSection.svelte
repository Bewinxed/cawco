<script lang="ts" module>
  import type { FsEntry } from "@cawco/core/protocol";
  import { unhandled } from "@cawco/core/unhandled";
  import { machineFs, saysMissing } from "../stores/machines";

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
   * already there, or cannot clone into a folder that holds something else.
   */
  interface Outcome {
    kind: "clones" | "uses" | "other";
    repo: string;
    target: string;
  }

  /** A folder's listing, or that it is not there; unread, its reason in the console, when the machine did not say. */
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
          console.warn(
            didntAnswer(machineId, read, {
              missed: spawnWords.location.listingMissed,
              again: TRY_AGAIN,
            })
          );
          return "unread";
        default:
          return unhandled("read", read);
      }
    } catch (cause) {
      if (saysMissing(cause)) {
        return "missing";
      }
      console.warn(failureWords(cause));
      return "unread";
    }
  }

  const TRAILING = /\/+$/u;

  /** The folder a path field's words name: from the home folder when they start nowhere, and the home folder when there are none. */
  function named(words: string): string {
    const typed = words.trim();
    if (!typed) {
      return "~";
    }
    const rooted =
      typed.startsWith("/") || typed === "~" || typed.startsWith("~/")
        ? typed
        : `~/${typed}`;
    return rooted.replace(TRAILING, "") || "/";
  }

  /** The folder above `path`; null over a root. */
  function parentOf(path: string): string | null {
    const cut = path.lastIndexOf("/");
    if (path === "/" || cut < 0) {
      return null;
    }
    return path.slice(0, cut) || "/";
  }

  /** `name` in `folder`. */
  const inside = (folder: string, name: string): string =>
    `${folder === "/" ? "" : folder}/${name}`;

  /** What `path` names first under `folder`: "" when it is that folder, null when it is not under it. */
  function firstUnder(folder: string, path: string): string | null {
    if (path === folder) {
      return "";
    }
    const root = inside(folder, "");
    return path.startsWith(root)
      ? (path.slice(root.length).split("/")[0] ?? "")
      : null;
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
  import { detach } from "@cawco/core/detach";
  import {
    isGitUrl,
    repoIdentity,
    repoLeaf,
    repoPath,
  } from "@cawco/core/protocol";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { type Snippet, untrack } from "svelte";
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
   * Location (§1.5, §2.8), a popover's (the location chip's, the first
   * run's last folder card's), or on a phone a sheet's (`sheet`), New
   * Session's step or the first run's own: Repository | Folder.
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
  import { whenIdle } from "#lib/platform/idle-build.svelte.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { didntAnswer } from "../hub/control";
  import { TRY_AGAIN } from "../unanswered";
  import FormFoot from "./FormFoot.svelte";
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
    sheet = false,
    back,
  }: LocationFields & {
    /**
     * It fills a phone's sheet under the head, not a popover: its folders
     * scroll in the room left, and its act stands in the form's foot, over a
     * keyboard.
     */
    sheet?: boolean;
    /** Its Back where it is a step of its sheet, leading the source's line. */
    back?: Snippet;
    /** The location holds Start: its field takes the focus as it opens. A popover's repository search always does; in a sheet it would raise the keyboard unasked. */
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
  /**
   * The repository picker is built, and kept: with the form where it opens
   * on a repository, else once the form has opened and the page is idle, or
   * as Repository is pressed before then. Built with a form that opens on a
   * folder, it was near half of what the opening ran, for nothing shown.
   */
  let picks = $state(untrack(() => mode === "repo"));
  $effect.pre(() => {
    if (mode === "repo") {
      picks = true;
    }
  });
  $effect(() => {
    if (picks || !shown) {
      return;
    }
    let cancel: (() => void) | undefined;
    const opened = setTimeout(() => {
      cancel = whenIdle(() => {
        picks = true;
      });
    }, dur("--duration-slow"));
    return () => {
      clearTimeout(opened);
      cancel?.();
    };
  });
  /** What it last opened on: turned to Repository while open, the focus stays on the source just pressed. */
  let openedOn = $state(untrack(() => mode));
  let wasShown = untrack(() => shown);
  $effect.pre(() => {
    if (shown && !wasShown) {
      openedOn = untrack(() => mode);
    }
    wasShown = shown;
  });
  /** Its folders shrink to the sheet's room; with a repository's list over the field, all of it scrolls. */
  const fits = $derived(sheet && mode === "dir");
  function commitOnEnter(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      take();
    }
  }
  let browsing = $state(false);
  /** The folder gone to in the browser, shown in the field and taken with it; null while the field's own words stand. */
  let walked = $state<string | null>(null);
  /** The field's words: what is listed, what the foot names and what is taken all go by them. */
  const words = $derived(walked ?? dir);
  /** The folder they name. */
  const wanted = $derived(named(words));
  /** The words changed by a keystroke, so the read of them waits for the next. */
  let typing = false;
  /** The folder listed: the one the field names, or the nearest one there is above it. */
  let path = $state("~");
  let folders = $state<FsEntry[]>([]);
  let listingFolders = $state(false);
  /** The folder a listing of couldn't be had: its illustrated state, with Try again. */
  let listError = $state("");
  /** The last folder the machine answered for, and whether it is there: what is said of a folder is said of that one alone. */
  let answered = $state.raw<{
    machineId: string;
    path: string;
    there: boolean;
  } | null>(null);
  let request = 0;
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
  /** The name being typed in the folder listed, which its rows narrow to. */
  const partial = $derived(firstUnder(path, wanted) ?? "");
  const rows = $derived(
    folders.filter((row) =>
      row.name.toLowerCase().startsWith(partial.toLowerCase())
    )
  );
  /** Lists `to`, or the nearest folder there is above it. */
  async function place(id: string, to: string) {
    request += 1;
    const mine = request;
    listingFolders = !typing && path !== to;
    listError = "";
    let at = to;
    let read = await listing(id, at);
    for (
      let up = parentOf(at);
      read === "missing" && up !== null && mine === request;
      up = parentOf(at)
    ) {
      at = up;
      read = await listing(id, at);
    }
    if (mine !== request) {
      return;
    }
    listingFolders = false;
    // Known once it is listed, or found missing: a folder that would not
    // open is neither.
    answered =
      at === to && !Array.isArray(read)
        ? null
        : { machineId: id, path: to, there: at === to };
    if (read === "missing" || read === "unread") {
      listError = spawnWords.location.folderUnread(at);
      return;
    }
    path = at;
    folders = read
      .filter((row) => row.kind === "dir")
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  // The folders follow the field, whoever wrote it (a keystroke, a row, a
  // crumb, a project picked, another machine), shut or open: the one read
  // lists them and says whether the folder is there. Over a repository the
  // field is the clone's to make, and is read once the folders open.
  $effect(() => {
    const id = machineId;
    const to = wanted;
    if (!(id && (browsing || mode === "dir"))) {
      return;
    }
    const timer = setTimeout(
      () => detach(place(id, to), "folders"),
      typing ? LOCATION_SETTLE_MS : 0
    );
    return () => clearTimeout(timer);
  });
  function walk(to: string) {
    typing = false;
    walked = to;
  }
  function toggleBrowse() {
    if (browsing) {
      fold();
    } else {
      typing = false;
      browsing = true;
      if (!dir.trim()) {
        walk("~");
      }
    }
  }
  /** The browser folds shut, and the field says its own words again. */
  function fold() {
    browsing = false;
    walked = null;
  }
  $effect(() => {
    if (!shown) {
      fold();
    }
  });
  /** The act is the repository's while the folders are shut. */
  const repository = $derived(mode === "repo" && !browsing);
  /** Nothing is named, so there is nothing to take. A popover has no act for a repository: Enter closes it. */
  const nothing = $derived(
    repository ? sheet && !isGitUrl(repo) : !words.trim()
  );
  /** The folder the field names is taken, there or not (a start makes it): by the button and by Enter alike. */
  function take() {
    if (nothing) {
      return;
    }
    if (words.trim() && wanted !== dir && !locked) {
      ondir(wanted);
    }
    fold();
    oncommit?.();
  }

  const url = $derived(mode === "repo" && isGitUrl(repo) ? repo.trim() : "");

  /**
   * The outcome as last read, kept on screen while the next is read (its
   * words change in place), and gone while no repository is picked.
   */
  let outcome = $state<Outcome | null>(null);
  /** The location the last read was asked for, so a pick reads at once and typing waits. */
  let askedBase = "";
  $effect(() => {
    const id = machineId;
    const folder = wanted;
    const clone = url;
    if (!(id && clone)) {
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
  ): Promise<Outcome | "unread"> {
    const there = await listing(id, folder);
    if (there === "unread") {
      return "unread";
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

  /** Whether the folder to work in is there; null until the machine has answered for that very one. */
  const there = $derived(
    mode === "dir" &&
      words.trim() &&
      answered?.path === wanted &&
      answered.machineId === machineId
      ? answered.there
      : null
  );
  /** What the foot says before its act: the folder that is there, or that a start makes it. */
  const footSays = $derived.by(() => {
    if (there === false) {
      return spawnWords.form.folderMissing(machineName);
    }
    // Over a repository it names where the clone goes, there or not.
    return there || (mode === "repo" && browsing && words.trim()) ? wanted : "";
  });

  /**
   * What a start does, under the field, and the path in it that is set
   * apart: the clone's outcome as last read, until the next read replaces
   * it, or in a popover with its folders shut, which has no foot to say it,
   * that the start makes the folder.
   */
  const said = $derived.by((): { path: string; sentence: string } | null => {
    if (mode === "dir") {
      return there === false && !(sheet || browsing)
        ? { path: wanted, sentence: footSays }
        : null;
    }
    if (!outcome) {
      return null;
    }
    switch (outcome.kind) {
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
        return unhandled("outcome", outcome.kind);
    }
  });
</script>

<!-- Its one act: the folder, or in a sheet the repository picked. -->
{#snippet use(size?: "sm")}
  <Button {primary} class="flex-none" disabled={nothing} onclick={take} {size}>
    {repository
      ? spawnWords.location.useRepository
      : spawnWords.location.useFolder}
  </Button>
{/snippet}

{#snippet sources()}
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
{/snippet}

{#snippet parts()}
  <!-- Its column's gap back as it folds shut. -->
  <Fold clock="in-out" data-slot="repo" gap="groups" open={mode === "repo"}>
    {#if picks}
      <RepoPicker
        focus={openedOn === "repo" && mode === "repo" && (asked || !sheet)}
        {machineId}
        {machineName}
        {oncommit}
        {onrepo}
        {repo}
        {shown}
      />
    {/if}
  </Fold>

  <div
    data-slot="path"
    class={[
      "min-w-0 gap-items",
      // Never under its field, its crumbs and a row: with less room than
      // that (a short phone over its keyboard) the sheet scrolls.
      fits ? ["flex flex-col", browsing ? "min-h-44" : "min-h-0"] : "grid",
    ]}
  >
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
      {fits}
      {locked}
      look="frame"
    >
      <div
        class={[
          "-m-px min-w-0 overflow-clip fold-bleed rounded-inherit border border-transparent",
          fits && "flex min-h-0 flex-col [&>[data-slot=fold]]:min-h-0",
        ]}
      >
        <div
          data-slot="row"
          class="flex h-control-lg flex-none items-center gap-items ps-inset pe-items"
        >
          <FolderOpen class="size-icon-16 flex-none text-label-orange" />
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
            oninput={(event) => {
              typing = true;
              walked = null;
              ondir(event.currentTarget.value);
            }}
            onkeydown={commitOnEnter}
            placeholder={spawnWords.location.directoryPlaceholder}
            readonly={locked}
            spellcheck="false"
            value={words}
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
          <div class={["min-h-0", fits && "flex h-full flex-col"]}>
            <div
              class={["border-t border-t-ui", fits && "flex min-h-0 flex-col"]}
            >
              <!-- The machine and the crumb on one line at every width. The
                   folder you are in stands whole at the crumb's end (its name
                   ending in an ellipsis only past the whole row); the folders
                   above it scroll sideways in the room left, opening at their
                   end, the one above yours: a right-to-left scroller starts at
                   its right, round a left-to-right run of crumbs. -->
              <div
                class="flex h-control-lg flex-none items-center gap-items border-b border-b-ui ps-inset pe-items"
              >
                <Badge data-slot="machine" size="cell">{machineName}</Badge>
                <div
                  data-slot="crumbs"
                  class="flex h-full min-w-0 flex-1 items-center gap-items type-code whitespace-nowrap text-tx-2 hit-gap-x-items"
                >
                  {#if crumbs.length > 1}
                    <div
                      data-slot="above"
                      class="flex h-full min-w-0 items-center overflow-x-auto fold-flat dir-rtl"
                    >
                      <div
                        class="inline-flex items-center gap-inside"
                        dir="ltr"
                      >
                        {#each crumbs.slice(0, -1) as crumb (crumb.to)}
                          <Button
                            data-slot="crumb"
                            class="min-w-control-sm"
                            face="path"
                            onclick={() => walk(crumb.to)}
                            size="xs"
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
                    class="max-w-full"
                    face="path"
                    onclick={() => walk(path)}
                    size="xs"
                    width="shrink"
                  >
                    <span class="block truncate">{crumbs.at(-1)?.label}</span>
                  </Button>
                </div>
              </div>
              <div
                class={[
                  "grid content-box-start gap-0 overflow-auto p-rows fold-flat",
                  fits && "min-h-0",
                  !(listError || fits) && "max-h-49",
                ]}
              >
                {#if parentOf(path) && !partial}
                  <!-- The product's words, in its own face; the names under it are paths. -->
                  <Button
                    align="row"
                    pad="field"
                    onclick={() => walk(parentOf(path) ?? path)}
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
                      retry={() => place(machineId, wanted)}
                      scene="page-missing"
                      secondary={{
                        label: spawnWords.location.backTo(path),
                        onclick: () => walk(path),
                      }}
                      title={listError}
                    />
                  </div>
                {:else}
                  {#each rows as folder (`${path}/${folder.name}`)}
                    <Button
                      align="row"
                      pad="field"
                      face="path"
                      onclick={() => walk(inside(path, folder.name))}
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
                  {#if !rows.length}
                    <div
                      data-slot="location-section-empty"
                      class="px-inset py-items text-center wrap-anywhere text-tx-2 type-meta"
                      role="status"
                    >
                      {partial
                        ? spawnWords.location.noFolderMatch(partial)
                        : spawnWords.location.noSubfolders}
                    </div>
                  {/if}
                {/if}
              </div>
              {#if !sheet}
                <!-- The foot stands whole on the popover's floor while what is
                     above it scrolls (the popover is held to the room it has, a
                     phone's above all): it sticks to the surface's foot, the one
                     scroller round it (the field clips, it does not scroll). Sticky
                     stops inside that surface's padding (glide-popover
                     `p-rows`), where the rows came out again below the foot,
                     so it goes on by as much. -->
                <div
                  data-slot="browse-foot"
                  class="sticky -bottom-inside flex items-center justify-between gap-items border-t border-t-ui ground-here p-items ps-inset max-phone:flex-wrap"
                >
                  <span
                    data-slot="says"
                    class={[
                      "min-w-0 text-tx-2 max-phone:basis-full",
                      there === false
                        ? "text-pretty wrap-anywhere type-meta"
                        : "truncate type-code",
                    ]}
                    role="status"
                    title={wanted}>{footSays}</span
                  >
                  <div class="flex flex-none *:flex-1 max-phone:w-full">
                    {@render use("sm")}
                  </div>
                </div>
              {/if}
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
        class="m-0 min-w-0 text-pretty wrap-anywhere text-tx-2 type-meta"
      >
        {#if at >= 0}{said.sentence.slice(0, at)}<code
            class="type-code wrap-anywhere text-tx">{said.path}</code
          >{said.sentence.slice(
            at + said.path.length
          )}{:else}{said.sentence}{/if}
      </p></Unfold
    >
  {/if}
{/snippet}

{#if sheet}
  <div data-slot="location-step" class="flex min-h-0 flex-1 flex-col">
    <div class="flex flex-none items-center gap-items pt-sheet-room pb-items">
      {@render back?.()}
      <div class={back && "ms-auto"}>{@render sources()}</div>
    </div>
    <!-- To its sheet's edges and back to the inset, so a lifted control's
         shadow falls inside its clip, as the form's own body. -->
    <div
      class={[
        "-mx-inset min-h-0 flex-1 gap-groups overflow-y-auto touch-pan-y no-scrollbar kit-edge-fade-block px-inset pt-inside",
        fits
          ? "flex flex-col fold-bleed"
          : "grid content-start fold-room-groups",
      ]}
    >
      {@render parts()}
    </div>
    <FormFoot path={there !== false} says={footSays}>
      {@render use()}
    </FormFoot>
  </div>
{:else}
  <section class="grid min-w-0 gap-groups px-inset py-items">
    {@render sources()}
    {@render parts()}
  </section>
{/if}
