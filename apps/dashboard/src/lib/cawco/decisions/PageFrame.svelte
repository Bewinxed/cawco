<script lang="ts">
  /**
   * A decision page in the Decisions tab's pane, live: the project's page, at
   * `/__cawco/page/<id>/` on the origin the hub names for it (preview/
   * page-source.ts: an HTML page's own, a decision program's its project's),
   * whichever session wrote it and whether or not it still stands,
   * whichever artifact its panel shows. Its overlay joins
   * the page's document itself (the `cawco:hello` names it), so a pick here is
   * a pick in the panel and every other view, and a revision morphs in place.
   * The tab's bar over it names it, so its own title is left out (`headed`).
   * It draws in the dashboard's theme and pads its foot for the docked
   * composer (`inset.bottom`), which its frame's name says before the page's
   * first paint (core `framePlaceName`) as the hello says it after its load. It loads at once; turned away by its origin
   * (no pass yet, or one that ran out), the browser is entered beside it
   * once and it loads again (preview/pass.ts `enterBeside`); a pass
   * that runs out while it stands open is entered again beside it, its page
   * not loaded again, and one whose address is gone hands over what it holds
   * and loads where it is served now (page-link.svelte.ts). Loaded and in view, it tells the hub
   * that each session's panel showing this page has it on screen, as the
   * pane does (PreviewPane): the agent's artifact_create or artifact_show
   * answers from it. Until its frame has loaded it waits as the frame's
   * bones, the frame mounted under them.
   */
  import { detach } from "@cawco/core/detach";
  import type { FrameSays } from "@cawco/core/page-wire";
  import {
    PAGE_TOUCHED_MESSAGE,
    PREVIEW_LOCKED_MESSAGE,
  } from "@cawco/core/preview/routes";
  import { commentWords } from "@cawco/core/words/comments";
  import { typedWords } from "@cawco/core/words/typed-words";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { artifactShown } from "#lib/cawco/artifact-api.js";

  import { artifactReached } from "#lib/cawco/files/reached.js";
  import { connectionStore } from "#lib/cawco/hub/socket.svelte.js";
  import { pageVisible } from "#lib/cawco/page-visible.svelte.js";
  import {
    type ArtifactDoc,
    type ArtifactView,
    joinArtifact,
  } from "#lib/cawco/preview/artifact-doc.js";
  import CardNote from "#lib/cawco/preview/CardNote.svelte";
  import { CardWritings } from "#lib/cawco/preview/card-writing.svelte.js";
  import FrameDown from "#lib/cawco/preview/FrameDown.svelte";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import { FrameAgain } from "#lib/cawco/preview/frame-again.svelte.js";
  import { type Down, hearDown } from "#lib/cawco/preview/frame-down.js";
  import { FrameLinks } from "#lib/cawco/preview/frame-links.svelte.js";
  import { KeyedLoad } from "#lib/cawco/preview/keyed-load.js";
  import LoneFrame from "#lib/cawco/preview/LoneFrame.svelte";
  import { frameHand, holdOpen } from "#lib/cawco/preview/open-pages.js";
  import type { PaneLineSaid } from "#lib/cawco/preview/PaneLine.svelte";
  import { PageLink } from "#lib/cawco/preview/page-link.svelte.js";
  import { pageSource, untilOpen } from "#lib/cawco/preview/page-source.js";
  import { enterBeside, turnedAwayWords } from "#lib/cawco/preview/pass.js";
  import { keepsTyped } from "#lib/cawco/preview/typed-words.js";
  import { onUnsent, unsentOf } from "#lib/cawco/preview/unsent-store.js";
  import {
    pageFootOf,
    pageMessage,
    previewError,
    previewErrorOf,
  } from "#lib/cawco/preview/wire.js";
  import { sessionHere } from "#lib/cawco/session-here.js";
  import { previewsStore } from "#lib/cawco/stores/previews.svelte.js";
  import { composerStands } from "#lib/cawco/transcript/composer-presence.svelte.js";
  import { workspaceOnScreen } from "#lib/cawco/workspace/on-screen.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { framePressed } from "#lib/components/ui/frame-press.svelte.js";
  import pageBones from "#lib/components/ui/skeleton/bones/decisions-page.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { reveal } from "#lib/platform/arrives.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { heardInput } from "#lib/platform/reload.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { theme } from "#lib/theme.svelte.js";

  let {
    artifactId,
    name,
    title,
    card = null,
    writer = null,
    insetBottom,
    line = $bindable(null),
  }: {
    artifactId: string;
    name: string;
    title: string;
    /** The card it opens scrolled to. */
    card?: string | null;
    /** The session that wrote it, whose link to the page's doc its cards' words are written on; null once it has gone, and each card keeps its own plain field. */
    writer?: string | null;
    /** What the docked composer covers of the page's foot, px. */
    insetBottom: number;
    /** The frame's own line, which the tab draws in its docked composer: over the page's foot, the page padding for it, so it covers nothing of the page and moves none of its cards. */
    line?: PaneLineSaid | null;
  } = $props();

  let frame = $state<HTMLIFrameElement | null>(null);
  let origin = $state<string | null>(null);
  let src = $state<string | null>(null);
  /** Stands for the load its page has now: another at each address it is given. */
  let load: object | null = null;
  /** Its frame has loaded the page it was given. */
  let loaded = $state(false);
  let problem = $state<string | null>(null);
  /** The proxy's own page stands in its frame (`cawco:down`, frame-down.ts): nothing serves the page. */
  let down = $state<Down | null>(null);
  /** The page said it is ready (`cawco:ready`): its overlay joined it. */
  let connected = $state(false);
  /** The page in its frame has said something. */
  let spoke = $state(false);
  /**
   * Why the page's last Send didn't go, in the error formula, as the page
   * said it (`cawco:error` of a send); its own Send goes again, and the
   * line stands until a Send goes (`cawco:resolved`) or the page loads again.
   */
  let notSent = $state<string | null>(null);
  /** How high the page's own foot bar, its Send, stands over the frame's foot, px (`cawco:page-foot`); 0 with none. */
  let pageFoot = $state(0);
  let turnedAway = 0;
  /** The next load is the one an entry beside the frame let in: turned away again, it is not entered twice. */
  let entered = false;
  /** Asks again: Retry on the page's failure reads where it is served afresh. */
  let tries = $state(0);

  const place = $derived(`/__cawco/page/${artifactId}/`);

  /** Turned away: the browser is entered beside the frame, and the page loads again with its pass. */
  async function enter(at: string) {
    const refused = await enterBeside(at);
    if (refused !== null) {
      problem = refused;
      return;
    }
    entered = true;
    tries += 1;
  }

  /**
   * Each switch of the fleet's preview mode the page heard (Settings ›
   * Previews): every origin moved, the page's embeds named in it as it was
   * served among them, so it is asked where it stands and loads again.
   */
  let modeMoves = $state(0);
  let modeSeen: string | null = null;
  $effect(() => {
    const settings = previewsStore.previewSettings;
    if (!settings) {
      return;
    }
    const mode = settings.mode === "host" ? settings.pattern : settings.mode;
    if (modeSeen !== null && modeSeen !== mode) {
      untrack(() => {
        modeMoves += 1;
      });
    }
    modeSeen = mode;
  });

  /** The page it shows, by its id alone: the tab reads the page's row again at every pick, and a prop is told anew by each read though the id is the same. */
  const shownPage = $derived(artifactId);

  // Where the page is served, asked once per page, and again after a Retry
  // or a switch of the preview mode.
  $effect(() => {
    const artifact = shownPage;
    track(tries);
    track(modeMoves);
    const wanted = untrack(() => place);
    problem = null;
    down = null;
    src = null;
    loaded = false;
    connected = false;
    spoke = false;
    notSent = null;
    pageFoot = 0;
    turnedAway = entered ? 1 : 0;
    entered = false;
    untrack(() => pageLink.reset());
    return untilOpen(
      () => pageSource({ artifact }, wanted),
      (found) => {
        if ("problem" in found) {
          ({ problem } = found);
          return;
        }
        problem = null;
        load = found;
        ({ origin, src } = found);
      }
    );
  });

  // While the page stands ready here, I'm done picking and every other Send
  // the dashboard makes carries what it shows (open-pages.ts).
  $effect(() => {
    if (!connected) {
      return;
    }
    return holdOpen(
      artifactId,
      frameHand(
        () => frame,
        () => origin
      )
    );
  });

  /** The workspace the page stands in is on screen. */
  const onScreen = workspaceOnScreen();
  /** The session whose conversation the page stands in, where it stands in one. */
  const here = sessionHere();

  function post(message: object) {
    if (origin) {
      frame?.contentWindow?.postMessage(message, origin);
    }
  }

  /** The page's own link to the hub, which its picks go by, and its way back in. */
  const pageLink = new PageLink({
    artifactId: () => shownPage,
    hubStands: () => connectionStore.status === "connected",
    loadElsewhere: () => {
      tries += 1;
    },
    origin: () => origin,
    post,
  });

  /** What the person wrote on the page waits unsent in its comments, which this tab doesn't list (unsent-store.ts). */
  let unsent = $state(false);
  $effect(() => {
    const id = shownPage;
    let live = true;
    const read = () =>
      detach(
        unsentOf(id).then((drafts) => {
          if (live) {
            unsent = drafts.length > 0;
          }
        }),
        "unsent comments read"
      );
    read();
    const stop = onUnsent((changed) => {
      if (changed === id) {
        read();
      }
    });
    return () => {
      live = false;
      stop();
    };
  });

  /** The frame's own line: the page's Send that didn't go, else the hub not reached, else what waits unsent. */
  const said = $derived.by((): PaneLineSaid | null => {
    if (problem || down) {
      return null;
    }
    if (notSent ?? problemOn) {
      return { message: notSent ?? problemOn ?? "" };
    }
    if (pageLink.down === null) {
      return unsent ? { message: typedWords.waiting } : null;
    }
    return {
      message: commentWords.hubAway,
      again: { onclick: () => detach(pageLink.enterAgain(), "try again") },
    };
  });
  $effect(() => {
    line = said;
    return () => {
      line = null;
    };
  });

  /** The page's links, as its program names them: their faces said, and an ask to open one answered. */
  const links = new FrameLinks(
    post,
    () => here?.(),
    () => artifactId,
    fleetPane.links
  );

  /** The cards' words are written in the composer over the page, while its writer takes them. */
  const writes = $derived(writer !== null);
  /** The page's doc on the dashboard's own link, joined as the first card is written on. */
  let doc = $state.raw<ArtifactDoc | null>(null);
  let choices = $state.raw<ArtifactView["choices"] | null>(null);
  let wantsDoc = $state(false);
  $effect(() => {
    const [session, artifact] = [writer, shownPage];
    if (!(wantsDoc && session)) {
      return;
    }
    const joined = joinArtifact(
      session,
      artifact,
      (view) => {
        ({ choices } = view);
      },
      () => undefined,
      (why) => {
        problemOn = why;
      }
    );
    doc = joined;
    return () => {
      joined.destroy();
      doc = null;
      choices = null;
    };
  });
  /** Why the hub wouldn't keep what was written on a card. */
  let problemOn = $state<string | null>(null);
  const cardWritings = new CardWritings({
    frame: () => frame,
    post,
    wanted: () => {
      wantsDoc = true;
      problemOn = null;
    },
  });
  let room = $state.raw({ foot: 0, h: 0, top: 0, w: 0 });

  function hello() {
    loaded = true;
    connected = false;
    post({
      type: "cawco:hello",
      theme: theme.resolved,
      artifact: { id: artifactId, kind: "page", name },
      sync: `/__cawco/artifact/${artifactId}`,
      headed: true,
      inset: { bottom: insetBottom },
      writesCards: writes,
    } satisfies FrameSays);
  }

  // The card the address names (`#<card>`) is brought into view and outlined
  // for a moment once the page is ready, and again when the address names
  // another, as a card chip does in the panel (PreviewPane `showCard`).
  $effect(() => {
    const target = card;
    if (!(connected && target)) {
      return;
    }
    untrack(() =>
      post({
        type: "cawco:show-element",
        selector: `#decision-${CSS.escape(target)}`,
        outline: "flash",
      })
    );
  });

  // The dashboard's theme turning tells the page; so does the composer's height.
  $effect(() => {
    const scheme = theme.resolved;
    untrack(() => {
      if (connected) {
        post({ type: "cawco:theme", theme: scheme } satisfies FrameSays);
      }
    });
  });
  $effect(() => {
    const bottom = insetBottom;
    untrack(() => {
      if (connected) {
        post({
          type: "cawco:place",
          inset: { bottom },
        } satisfies FrameSays);
      }
    });
  });

  /** The open frames already said on screen, by revision. */
  const told = new Set<string>();
  // Each session's panel showing this page, at its open frame's revision:
  // the page is on screen here, which the waiting show answers.
  $effect(() => {
    if (!(connected && pageVisible.current)) {
      return;
    }
    for (const [instanceId, panel] of Object.entries(previewsStore.previews)) {
      if (
        panel?.state !== "open" ||
        // Pressed, its show not said by the hub yet: no revision to answer.
        panel.opening ||
        panel.artifact.id !== artifactId ||
        told.has(panel.revision)
      ) {
        continue;
      }
      const { revision } = panel;
      told.add(revision);
      artifactShown(instanceId, artifactId, { revision, ok: true }).then(
        () => artifactReached(instanceId, artifactId),
        () => {
          // Unheard: the next change of state says it again.
          told.delete(revision);
        }
      );
    }
  });

  // Its frame's down page, from whatever origin answered it.
  $effect(() =>
    hearDown(
      () => frame,
      (heard) => {
        down = heard;
        spoke = true;
      }
    )
  );
  /** Its way back by itself, from a page nothing served. */
  const again = new FrameAgain({
    awaits: () => (src === null || spoke ? null : `${tries} ${src}`),
    hop: () => down,
    load: () => {
      tries += 1;
    },
    origin: () => origin,
    seen: () => true,
    stands: () => connected,
  });

  const keyed = new KeyedLoad();
  /** The page's word on itself: that it is ready, its link, a Send of it. */
  function heardPage(event: MessageEvent) {
    const { data } = event;
    // Read as the panel's pane reads it: named by its `type`, each other field where it is used.
    const message = pageMessage(data);
    if (message && cardWritings.heard(message, event)) {
      return;
    }
    if (message?.type === "cawco:ready") {
      if (keyed.lacks(message, place)) {
        tries += 1;
        return;
      }
      connected = true;
      cardWritings.over();
      turnedAway = 0;
    } else if (message?.type === "cawco:page-foot") {
      pageFoot = pageFootOf(message);
    } else if (message?.type === "cawco:sync") {
      pageLink.heard(message);
    } else if (message?.type === "cawco:press") {
      cardWritings.leave();
      framePressed();
    } else if (message?.type === "cawco:resolved") {
      notSent = null;
    } else if (
      message?.type === "cawco:error" &&
      previewErrorOf(message.of) === "send"
    ) {
      notSent = previewError(message.message);
    }
  }

  // Only its own frame, from its own origin, is heard.
  $effect(() => {
    const heard = (event: MessageEvent) => {
      if (!(
        origin &&
        event.source === frame?.contentWindow &&
        event.origin === origin
      )) {
        return;
      }
      spoke = true;
      // What is typed on the page is kept on this device: asked before the page says anything.
      if (load && keepsTyped(event, shownPage, load)) {
        return;
      }
      if (event.data?.type === PAGE_TOUCHED_MESSAGE) {
        heardInput();
        return;
      }
      if (event.data?.type === PREVIEW_LOCKED_MESSAGE) {
        turnedAway += 1;
        if (turnedAway > 1) {
          problem = turnedAwayWords(origin);
          return;
        }
        enter(origin);
        return;
      }
      // A reference in the page's words, a Canvas's Open to draw, a
      // Preview's Open full: opened only when the page links to it.
      if (links.heard(event.data)) {
        return;
      }
      heardPage(event);
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  });
  $effect(() => {
    track(shownPage);
    again.afresh();
  });
</script>

{#if problem}
  <!-- The page didn't open: the Empty recipe, named for the page, the hub's
       words for why, and Retry (DESIGN.md, Empty). -->
  <div role="alert" in:reveal>
    <EmptyState
      kind="failed"
      line={problem}
      retry={() => {
        tries += 1;
      }}
      scene="decision-page-failed"
      {title}
    />
  </div>
{:else}
  <!-- The frame's bones until the page has loaded, the frame mounted under
       them from the moment its address is known; nothing serving it, every
       frame's down state stands over it. -->
  <div class="relative flex min-h-0 flex-auto flex-col">
    <SkeletonOf
      label={waitWords.decisionPage}
      bones={pageBones}
      class="flex-auto"
      column
      fill
      loading={!(again.down || (loaded && !again.coming))}
      mounted
      place="decisions:page-frame"
    >
      {#if src}
        <!-- The frame's box, which what stands over a card is placed and cut in. -->
        <div
          class="relative flex min-h-0 w-full flex-auto flex-col"
          {@attach frameSize(
            (node: HTMLElement) => ({
              h: node.offsetHeight,
              w: node.offsetWidth,
            }),
            (size) => {
              room = { ...size, foot: insetBottom, top: 0 };
            }
          )}
          {@attach composerStands(
            () => pageFoot > 0 && onScreen(),
            () => pageFoot
          )}
        >
          <LoneFrame
            class="block min-h-0 w-full flex-auto"
            onload={hello}
            place={{ headed: true, inset: { bottom: insetBottom } }}
            {src}
            title="Decision page: {title}"
            bind:frame
          />
          {#if cardWritings.now && doc && choices}
            {const writing = $derived(cardWritings.now)}
            {#key `${writing.choice} ${writing.field}`}
              <CardNote
                bind:this={cardWritings.note}
                {artifactId}
                box={cardWritings.box}
                {doc}
                entry={choices[writing.choice]}
                onover={cardWritings.over}
                {post}
                {room}
                to={writer ? { session: writer } : null}
                {writing}
              />
            {/key}
          {/if}
        </div>
      {/if}
    </SkeletonOf>
    {#if again.down}
      <FrameDown
        class="absolute inset-0"
        hop={again.down}
        onretry={() => {
          again.afresh();
          tries += 1;
        }}
      />
    {/if}
  </div>
{/if}
