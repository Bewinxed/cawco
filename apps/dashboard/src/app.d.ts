/// <reference types="unplugin-icons/types/svelte" />
/// <reference types="@cawco/icons/raw" />
// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  /** Chromium's Idle Detection (wicg.github.io/idle-detection), not in TypeScript's DOM yet. */
  interface IdleDetectorClass {
    readonly requestPermission: () => Promise<PermissionState>;
    new (): IdleDetectorLike;
  }
  interface IdleDetectorLike extends EventTarget {
    readonly screenState: "locked" | "unlocked" | null;
    readonly start: (options: {
      signal: AbortSignal;
      threshold: number;
    }) => Promise<void>;
    readonly userState: "active" | "idle" | null;
  }
  /**
   * What `__cawcoDebug` holds (dev-debug.ts): the client's stores and
   * handles (client.svelte.ts), the areas (home/areas.svelte.ts), and the
   * lists `devNote` grows.
   */
  interface CawcoDebug {
    accountsState: typeof import("#lib/cawco/stores/accounts.svelte.js").accountsState;
    /** The areas as home/areas.svelte.ts holds them. */
    areas: {
      areas: import("#lib/cawco/served-board.js").Area[];
      read: boolean;
    };
    boardState: typeof import("#lib/cawco/stores/board.svelte.js").boardState;
    connectionState: typeof import("#lib/cawco/hub/socket.svelte.js").connectionState;
    inflight: typeof import("#lib/cawco/hub/socket.svelte.js").inflight;
    plansState: typeof import("#lib/cawco/stores/plans.svelte.js").plansState;
    previewsState: typeof import("#lib/cawco/stores/previews.svelte.js").previewsState;
    projectsState: typeof import("#lib/cawco/stores/projects.svelte.js").projectsState;
    sessionsState: typeof import("#lib/cawco/stores/sessions.svelte.js").sessionsState;
    usageState: typeof import("#lib/cawco/stores/usage.svelte.js").usageState;
    workItemsState: typeof import("#lib/cawco/stores/work-items.svelte.js").workItemsState;
    [note: string]: unknown;
  }
  interface RequestInit {
    /** A streamed request body (undici, Node's fetch): the DOM lib does not name it yet. */
    duplex?: "half";
  }
  interface FocusOptions {
    /** Whether the focus ring draws on the element focused by script (Chrome 144, Safari 18.4; the DOM lib does not name it yet). */
    focusVisible?: boolean;
  }
  /**
   * The app's web view hears the page here (ProjectViewPane.swift): a task
   * opens the app's own sheet over the project.
   */
  interface AppHost {
    postMessage: (message: { task: string; type: "cawco:open-task" }) => void;
  }
  interface Window {
    /** Dev only: the client's stores and handles, set once the app has started the client (client.svelte.ts `startClient`). */
    __cawcoDebug: CawcoDebug;
    /** Set once the touch long-press menus are installed (utils/longpress.ts); the probe reads it. */
    __longPressInstalled?: boolean;
    /** Dev only: how many times each transcript, by session id, has built its rows (row-build.svelte.ts `countBuild`); a probe counts them. */
    __transcriptBuilds?: Record<string, number>;
    /** The decision overlay's bridge, once its script has run (decisions/host/page.svelte.ts). */
    cawco?: import("./lib/cawco/decisions/host/page.svelte.js").Bridge;
    /** Chromium's Idle Detection (wicg.github.io/idle-detection), where the browser has it (lib/cawco/presence.ts). */
    IdleDetector?: IdleDetectorClass;
    /** The address preview's handle for the probe (address/flow/Page.svelte). */
    preview: unknown;
    /** Replays the button clicks app.html held before hydration. */
    releaseHeldTaps: () => void;
    /** Safari's and the app's web view's bridge to their host; a desktop browser has none. */
    webkit?: { messageHandlers?: { cawco?: AppHost } };
  }
  interface Navigator {
    /** Brave's own door, `navigator.brave.isBrave()` (Brave wiki, "Detecting Brave (for Websites)"). */
    brave?: { isBrave?: () => Promise<boolean> };
  }
  interface NotificationOptions {
    /** MDN: whether the user is notified again when this replaces an old notification; it needs the tag. */
    renotify?: boolean;
  }
  // biome-ignore lint/style/noNamespace: SvelteKit's app.d.ts convention requires the global App namespace for ambient typing hooks
  namespace App {
    interface Error {
      message: string;
      /**
       * A part of the page held this error in its boundary: the route did
       * not fail (region-held.ts). `page.error` carries it all the same.
       */
      region?: boolean;
    }
    // interface Locals {}
    /** What a route's load hands the shell, read from `page.data` by the components that draw it. */
    interface PageData {
      /** The first paint's board: what the server read of the hub (stores/board.svelte.ts `servedBoard`). */
      board?:
        | import("#lib/cawco/served-board.js").ServedBoard<
            import("#lib/cawco/projects.js").ProjectRow
          >
        | null;
      /** Configure's card heights, as its layout reads them off the cookie (routes/(app)/config/+layout.server.ts). */
      cards?: import("#lib/cawco/config/cards.js").Cards;
      /** How much of each conversation's tail its first screen draws, by conversation (cawco/transcript/first-screen-fit.ts). */
      firstScreens?: Record<string, string>;
      /** The folder-tab strips' last measured boxes, read from the pref by the app layout (+layout.server.ts). */
      foldBoxes?: Record<
        string,
        import("./lib/components/ui/fluid-tabs/fold-memory.js").FoldMeasure
      >;
      /** The server's copy of each kept preference (platform/prefs.ts). */
      kept?: Partial<Record<import("#lib/platform/prefs.js").Pref, string>>;
      /** The tabs the server landed the board's address on (app/+layout.server.ts `landOnDesk`). */
      landed?: string[];
      /** The conversations' names the layout's server load read, by session. */
      names?: Record<
        string,
        import("#lib/platform/hub-read.js").HubRead<string>
      >;
      /** The wide screen's resolved tabs, from the root layout load. */
      resolved?: string[];
      /** A project page's seed (workspace/project-seed.ts). */
      seed?: import("#lib/cawco/workspace/project-seed.js").ProjectSeed | null;
      /** A session page's transcripts read on the server, the address's first, one a pane it draws. */
      tails?: import("#lib/cawco/stores/transcript-reads.svelte.js").ServerTail[];
      /** The delegate tray's row and chips as last measured (cawco/transcript/tray-fit.ts). */
      trayFit?: Record<string, number>;
      /** A session page's delegate trays read on the server, one a pane it draws (stores/work-items.svelte.ts `ServedTray`). */
      trays?: import("#lib/cawco/stores/work-items.svelte.js").ServedTray[];
      /** What each conversation the session page draws waits on the person for, read on the server (cawco/waiting/served-waits.ts). */
      waits?: import("#lib/cawco/waiting/served-waits.js").ServedWaits[];
      /** The workspace tree the cookie kept. */
      workspace?:
        import("#lib/cawco/workspace/workspace.svelte.js").WorkspaceV1 | null;
    }
    interface PageState {
      /** As `taskOpened`, for a project folder's file opened as its own page (`?file=`). */
      fileOpened?: boolean;
      /**
       * A project's task page was opened on a phone from the page before it
       * in this tab's history: its Back is the browser's back.
       */
      taskOpened?: boolean;
    }
    // interface Platform {}
  }
}

export {};
