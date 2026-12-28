<script lang="ts">
  /**
   * The design graph (Projects spec §5.10; its surface brief under
   * apps/dashboard/surfaces): what the artifact panel shows of a
   * component artifact, where the owner judges a component an agent built.
   * The stage holds the real component in the state he keeps, and only
   * that: a press on a state keeps it, and nothing else changes the stage.
   * The component lives in the project's toolchain, on the stage's origin,
   * in the one frame the stage's panel holds (StagePane); the graph says
   * what to stand at by messages (StageLink, core stage-graph.ts) and the
   * page answers. Beside the stage one room of faces on one switch: the
   * states list with its steps, the map of the whole set (WholeSet), where a
   * press on a card keeps its state, the Animation face (MoveFace), the move
   * into the kept state played, scrubbed and tuned on the page's own
   * replays, and the Dials card: the agent's dials, then the props of the
   * state on the stage, once it has either. Compare, a switch
   * that stays on, compares the kept state with the one before it
   * (`previousOf`), and a press on another state compares with that one
   * instead: the page draws it hidden under the kept one, reads what
   * differs and rings it; a glass over the stage lists each difference, a press
   * on a line bringing its ring into view. Several components under one
   * ask: one in front, the others behind its name's menu. Several
   * directions of one design (the spec's `directions`): one in front, a
   * switch between them in the panel's head, which keeps the state, the
   * width, the scheme and the dials; Compare compares the kept state with
   * the same state in the direction he came from, and Pick, the head's one
   * prominent action, picks the one in front (the artifact's `picked`).
   * The page loads no states file up front: the one in front is asked for
   * (`link.load`) while its sheet has not come. A design folder its agent
   * marked a document, chart or deck (the spec's `content`) is read at the
   * stage's own width in the panel's scheme: its view offers neither.
   *
   * No bar of its own (DESIGN.md, The Title Bars Follow Liquid Glass
   * Rule): the artifact panel's head floats over the graph, which runs to
   * the surface's top beneath it and clears it by the head's room
   * (`--side-room`), and the graph hands that head what it heads with
   * (`head`, graph-head.ts), so the panel has one bar: the kept state's
   * name as the title over what its agent wrote of it; leading, the room's
   * switch and Previous and Next; in the glass the stage's view, a menu
   * from its item: one settings row each, its name
   * leading and its control trailing, the widths as device glyphs with
   * their figures, the scheme as sun and moon, Reduce motion and Compare as
   * switches; the components in the title's menu.
   *
   * The stage is the content and shows it directly, to the card's edges
   * with no frame round it (Liquid Glass: the content runs beneath the
   * floating controls); the room beside it on a desk is an inspector.
   * The stage takes the width the split gives it, and the drawing follows
   * that width in the same layout: nothing waits on the page. Under the line where the
   * surface holds both whole the room is the kit's bottom drawer, its stops
   * head, half and whole, the stage whole above it at the head stop.
   */
  import type { MadeView } from "@cawco/core/comments/made-view";
  import { detach } from "@cawco/core/detach";
  import { nameWords } from "@cawco/core/name-words";
  import type { ViewScreen } from "@cawco/core/page-wire";
  import {
    answersOf,
    type CanvasSpec,
    deviceNearest,
    directionKey,
    distinctDirections,
    GRAPH_WIDTHS,
    type PropMeta,
    STORY_FILE,
    sectionName,
  } from "@cawco/core/stage";
  import {
    keptDialsOf,
    PHONE_PANE,
    type StateRef,
    type StoryDials,
    storyKey,
    storyOf,
  } from "@cawco/core/stage-graph";
  import type { TunedRecord } from "@cawco/core/tuned";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { graphWords as words } from "@cawco/core/words/graph";
  import { previewWords } from "@cawco/core/words/preview";
  import { onMount, type Snippet, untrack } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import {
    BarGlass,
    BarItem,
    BarSegments,
  } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { sheetHeadVariants } from "#lib/components/ui/drawer/sheet-head.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { LayerClose } from "#lib/components/ui/layer-close/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import {
    IconAdaptLinear,
    IconAlignLeft,
    IconBranchingLinear,
    IconChevronDown,
    IconChevronLeft,
    IconChevronRight,
    IconCompare,
    IconCompareLinear,
    IconEye,
    IconLayersMinimal,
    IconMaximize,
    IconMonitorLinear,
    IconMoon,
    IconPause,
    IconPhoneLinear,
    IconPlay,
    IconSun,
    IconTabletLinear,
    IconTick,
    IconTuning,
    IconWideLinear,
  } from "#lib/icons.js";
  import { rise } from "#lib/platform/arrives.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { motionOk, numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { ListSwap } from "#lib/platform/motion/list-swap.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { theme } from "#lib/theme.svelte.js";
  import PreviewTools from "../preview/PreviewTools.svelte";
  import type { SheetInspector } from "../preview/sheet-inspector.svelte";
  import ThreadSheet from "../preview/ThreadSheet.svelte";
  import Dials from "./Dials.svelte";
  import type { DialValue, DialValues, GraphDial } from "./dials";
  import { directionsAsked } from "./directions-asked.svelte";
  import { figureOf, pageLang } from "./figures";
  import { namedIn } from "./front";
  import type { GraphHead } from "./graph-head";
  import { keepUnder, keptUnder } from "./kept";
  import MoveFace, { type MoveState } from "./MoveFace.svelte";
  import { pathOf, previousOf, type Review, reviewOf, stepsOf } from "./model";
  import {
    type Clip,
    clipOf,
    lengthOf,
    tunedRecord,
    tuningOf,
    tuningsOf,
    untune,
    withTuned,
    withTuning,
  } from "./motion";
  import { contentCases, listDials, propDials, savedOf } from "./prop-dials";
  import StagePane from "./StagePane.svelte";
  import type { StageLink } from "./stage-link.svelte";
  import { stateDrawn } from "./state-drawn";
  import WholeSet from "./WholeSet.svelte";

  const primary = claimPrimary();

  let {
    link,
    artifactId,
    inspector = null,
    files,
    spec,
    ask = "",
    stale = false,
    lang = pageLang(),
    frame,
    memory,
    startFace,
    keptDials = {},
    ondials,
    keptTuned = [],
    ontuned,
    lift = 0,
    foot = $bindable(0),
    head = $bindable(null),
    picked = null,
    onpick,
    modeTools,
    changesTools,
    modeCompact,
    page = false,
    tune,
    tuning = false,
    ontune,
  }: {
    /** The line to the stage page: what it said, and what the graph asks of it. */
    link: StageLink;
    /** The artifact the graph draws: a pick card's open asks it for a direction by it (directions-asked.svelte.ts). */
    artifactId?: string;
    /** The props of the state on the stage, as its sheet's page says them, and their writes: the Dials card lists them under the agent's dials. */
    inspector?: SheetInspector | null;
    /** The canvas's states files, in its order: the components under review. */
    files: readonly string[];
    /** The agent's canvas spec: its groups and edges. */
    spec: CanvasSpec;
    /** The artifact's ask, in words: the component and the state it names open in front. */
    ask?: string;
    /** The hub's link is down. */
    stale?: boolean;
    /** The page's language, which every figure is written in (figures.ts); the document's when not given. */
    lang?: string;
    /** The frame that holds the stage page. */
    frame: Snippet;
    /**
     * The browser's key the person's picks are kept under (the artifact's):
     * the component in front and the state kept on each stand again after a
     * reload, for the ask they were kept under (kept.ts).
     */
    memory?: string;
    /** How the graph opens (the ask's `face`): on the map, with the move risen, or with the dials risen; the drawing when it names none. */
    startFace?: "map" | "move" | "dials";
    /** Their dial values as the artifact keeps them (its doc's `dials`), each under its story: they stand again on open. */
    keptDials?: StoryDials;
    /** Their dial values changed: the artifact keeps them (its doc's `dials`, which `artifact_read` answers). */
    ondials?: (values: StoryDials) => void;
    /** His tuning of every move as the artifact keeps it (its doc's `tuned`): put back on each move's first read. */
    keptTuned?: readonly TunedRecord[];
    /** His tuning changed: the artifact keeps it (its doc's `tuned`, which `artifact_read` answers), every move's at once. */
    ontuned?: (records: TunedRecord[]) => void;
    /** What stands over the stage's foot already (the pane's own line), px: the tools, and all that stands on them, stand above it. */
    lift?: number;
    /** The room its tools need under the drawing to bring all of it clear of them, px; 0 where it ends above them. */
    foot?: number;
    /** What the graph hands the panel's head (graph-head.ts): its title, its steps, its components, a design's directions and Pick. */
    head?: GraphHead | null;
    /** The direction he picked, by its key (core `directionKey`), as the artifact keeps it (its doc's `picked`); null while none is. */
    picked?: string | null;
    /** He picked the direction in front (its key), or took his pick back (null): the artifact keeps it as its doc's `picked`, which `artifact_read` answers. */
    onpick?: (key: string | null) => void;
    /** The page's mode (Interact, Comment, Draw), standing with the view over the stage's foot. */
    /** What changed since he looked, a glass beside the view (PreviewPane's ChangesTag); none while nothing did. */
    changesTools?: Snippet;
    modeTools?: Snippet;
    /** The mode as one button, where the tools have no room for its three segments. */
    modeCompact?: Snippet;
    /** Tune (tsk-618): what the Controls face holds while the Tune tool is on, in place of the agent's dials and the state's props. */
    tune?: Snippet;
    /** The Tune tool is on (the mode's fourth tool): the Controls face stands beside the drawing, holding `tune`, while it is. */
    tuning?: boolean;
    /** The Controls face rose or went: its going while Tune is on turns Tune off. */
    ontune?: (on: boolean) => void;
    /**
     * A design folder (core stage.ts `designOf`): each page one state,
     * drawn in a frame of its own, so nothing moves between states to
     * play or compare, and the page answers no Reduce motion of ours.
     */
    page?: boolean;
  } = $props();

  /** `n` as a figure in the page's language. */
  const figure = (n: number) => figureOf(n, lang);
  /** A states file's name before the stage has said it: its file's own, in words. */
  const loadingName = (file: string) =>
    nameWords((file.split("/").at(-1) ?? file).replace(STORY_FILE, ""));
  /**
   * Each states file of the canvas, in its order, from the start: its
   * review once the page has said its sheet, else none yet. A file whose
   * sheet is on its way still stands in the components' menu, as loading:
   * listed only once its sheet came, a second component stood unseen for
   * 22 s, then the title turned into a menu under him. One the stage can't
   * draw says so in the stage's own words (`failed`): its review is what it
   * last held, none if it never loaded.
   */
  const entries = $derived(
    files.map((file) => {
      const sheet = link.sheets[file];
      const never = !!sheet?.failed && sheet.stories.length === 0;
      const name = sheet
        ? sectionName(sheet.meta.title, null, file)
        : loadingName(file);
      return {
        failed: sheet?.failed ? words.sectionFailed[sheet.failed](name) : null,
        file,
        name,
        review: sheet && !never ? reviewOf(sheet, spec) : null,
      };
    })
  );
  /** The components whose sheets the page has said. */
  const reviews = $derived(
    entries.flatMap((one) => (one.review ? [one.review] : []))
  );
  /** What a menu says of a component with no states to list: that it failed, else that it is on its way. */
  const unreadWords = (one: { failed: string | null; name: string }) =>
    one.failed ?? words.mounting(one.name);
  /**
   * The directions of one design (the spec's `directions`), listed from the
   * spec before any of them has loaded: arg values over its one states
   * file, flipped in place on the live instance, or states files of their
   * own; a design with two or more opens as one, the switch between them
   * in the head. Each is told apart by its key (core `directionKey`); a
   * spec written before keys, naming two stories of one file as two
   * directions (tsk-613), reads as its first of them.
   */
  const directions = $derived(
    distinctDirections(spec.directions ?? []).filter((one) =>
      files.includes(one.file)
    )
  );
  /** They are the answers of its one live story, which picks one as he presses in it: no switch between them, and none in front. */
  const answered = $derived(answersOf(directions).length > 0);
  const directed = $derived(directions.length > 1 && !answered);
  const directionOf = (key: string | null) =>
    directions.find((one) => directionKey(one) === key);
  /**
   * What the ask names in front: on a design with directions, the
   * direction (its key) whose name it holds, longest first, else the first;
   * else the states file of the component whose name it holds, else the
   * first. The one in front until he picks another.
   */
  const askedKey = $derived.by(() => {
    if (directed) {
      const named = namedIn(ask, directions) ?? directions[0];
      return named ? directionKey(named) : null;
    }
    return namedIn(ask, reviews)?.file ?? files[0] ?? null;
  });
  /** What he brought in front: a direction by its key on a design with directions, else a states file; null while he has picked none. */
  let brought = $state<string | null>(null);
  /** The direction or states file in front: his, while the design still has it; else the ask's. */
  const frontKey = $derived(
    brought && (directed ? directionOf(brought) : files.includes(brought))
      ? brought
      : askedKey
  );
  /** The direction in front, on a design with directions. */
  const frontDirection = $derived(directed ? directionOf(frontKey) : undefined);
  /** The states file in front: the direction's, or the component's. */
  const frontFile = $derived(
    directed ? (frontDirection?.file ?? null) : frontKey
  );
  /** The states file the ask names in front. */
  const askedFile = $derived(
    directed ? (directionOf(askedKey)?.file ?? null) : askedKey
  );
  /** What brings states file `file` in front: the direction in front where it is that file's, else that file's first direction; the file itself on a design without directions. */
  const keyOfFile = (file: string): string => {
    if (!directed || frontFile === file) {
      return directed && frontKey ? frontKey : file;
    }
    const first = directions.find((one) => one.file === file);
    return first ? directionKey(first) : file;
  };
  const review = $derived<Review | undefined>(
    entries.find((one) => one.file === frontFile)?.review ?? undefined
  );
  /** A state and one of its variants (null: the state as written). */
  interface Pick {
    state: string;
    variant: string | null;
  }
  /** Where a component opens: the state the ask names (a variant of it too; its longest name the ask holds), else its first. */
  const first = (one: Review): Pick => {
    const named = one.order.flatMap((id) => {
      const state = one.states[id];
      const pick: Pick = { state: id, variant: null };
      return [
        { name: state?.name ?? id, pick },
        { name: id, pick },
        ...(state?.variants ?? []).map((variant) => ({
          name: variant.name,
          pick: { state: id, variant: variant.id },
        })),
      ];
    });
    return (
      (one.file === askedFile ? namedIn(ask, named)?.pick : undefined) ?? {
        state: pathOf(one)[0] ?? "",
        variant: null,
      }
    );
  };
  /**
   * The agent's dials (its canvas spec's `dials`), each once the page has
   * read its value as written off the drawing: one a new revision added
   * stands once the page, told it, has read it. One whose arg the direction
   * in front sets is the direction's there, as its props are (`propDials`).
   */
  const dials = $derived.by<GraphDial[]>(() => {
    const written = link.dialsWritten;
    const theirs = frontDirection?.args ?? {};
    return written
      ? (spec.dials ?? []).filter(
          (dial) => dial.name in written && !(dial.target.arg in theirs)
        )
      : [];
  });
  /** The dials the story on the stage has for its lists, as the page says it holds them; the component whose props they are, by its docs or its section's name. */
  const lists = $derived.by(() => {
    const own = listDials(link.dialsWritten ?? {});
    return own.length > 0
      ? {
          component: inspector?.component?.name ?? review?.name ?? "",
          dials: own,
        }
      : null;
  });
  /** Their values of the controls, each under the story it was turned on. */
  let storyDials = $state<StoryDials>({});
  /** The story on the stage, as its values are kept under it. */
  const dialStory = $derived(
    link.kept ? storyKey(link.kept.file, storyOf(link.kept)) : null
  );
  /** That story's values, by name, on the face and the drawing; the values Reset all took of it, while nothing has changed since and it stands. */
  const dialValues = $derived<DialValues>(
    (dialStory && storyDials[dialStory]) || {}
  );
  let dialsUndo = $state<{ story: string; values: DialValues } | null>(null);
  /** The state's unsaved props Reset all took, and the story they were on, while nothing has changed since. */
  let propsUndo = $state<{
    story: string;
    values: Record<string, unknown>;
  } | null>(null);
  /** Anything changed on the card: Undo reset goes. */
  const changedSince = () => {
    dialsUndo = null;
    propsUndo = null;
  };
  /** The control whose layer stands open on the Controls face (a select's list, a colour's picker). */
  let dialOpen = $state<string | null>(null);
  // The drawing takes the dials the graph shows with every turn: the whole
  // set, each time it or a value changes, and again on a new page, which
  // holds none of them. A new revision changes the set with the page still
  // loaded at the old one, so the page sets what this says, never its own
  // address's list.
  $effect(() => {
    const shown = $state.snapshot(spec.dials ?? []);
    const set = $state.snapshot(storyDials);
    const { loads } = link;
    if (loads > 0) {
      untrack(() => link.turn(shown, set));
    }
  });
  /** The story on the stage's values from now on, and the artifact's: of the dials it has, and no other's. */
  const setDials = (values: DialValues) => {
    if (dialStory) {
      storyDials = keptDialsOf(
        { ...storyDials, [dialStory]: values },
        spec.dials ?? []
      );
      ondials?.(storyDials);
    }
  };
  const turnDial = (name: string, value: DialValue) => {
    changedSince();
    setDials({ ...dialValues, [name]: value });
  };
  /** A dial's value as its prop takes it: an enum's own option (a figure stays a figure), else the value itself. */
  const argOf = (prop: PropMeta | undefined, value: DialValue): unknown =>
    prop?.type.name === "enum"
      ? (prop.options?.find((one) => String(one) === String(value)) ?? value)
      : value;
  /**
   * The props of the state on the stage as the Dials card lists them (its
   * `state`): each as the dial of its kind, its value as the state's file
   * writes it, his unsaved values over them, and Save and Save as new state
   * writing them through the sheet's inspector. None where the stage read
   * no props, or where the file writes the story's args in code it can't
   * write to (`readOnly`).
   */
  const stateProps = $derived.by(() => {
    const held = inspector;
    const component = held?.component;
    if (!(held && component) || held.readOnly) {
      return null;
    }
    const metas = held.props;
    const saved = savedOf(metas, held.saved);
    const props = propDials(
      metas,
      dials,
      saved,
      Object.keys(frontDirection?.args ?? {})
    );
    if (props.length === 0) {
      return null;
    }
    const { edited } = held;
    const metaOf = (name: string) => metas.find((one) => one.name === name);
    const cases = contentCases(props);
    const reached = [...new Set(cases.flatMap((one) => Object.keys(one.fill)))];
    return {
      component: component.name,
      props,
      saved,
      edits: savedOf(
        metas.filter((one) => one.name in edited),
        edited
      ),
      content: {
        cases,
        // A case's words over the text props it reaches; Saved (null) takes them back.
        onpick: (fill: Record<string, string> | null) => {
          const values = Object.fromEntries(
            Object.entries(fill ?? {}).filter(
              ([name, fillWords]) => fillWords !== saved[name]
            )
          );
          changedSince();
          held.change(
            values,
            reached.filter((name) => !(name in values))
          );
        },
      },
      onchange: (name: string, value: DialValue) => {
        changedSince();
        if (value === saved[name]) {
          held.change({}, [name]);
        } else {
          held.change({ [name]: argOf(metaOf(name), value) });
        }
      },
      onreset: (names: string[], all: boolean) => {
        if (all && held.chosen) {
          propsUndo = { story: held.chosen, values: { ...held.edited } };
        }
        held.change({}, names);
      },
      onsave: () => detach(held.save(), "save the state"),
      onsavenew: () => detach(held.saveNew(), "save as new state"),
      saving: held.writing,
    };
  });
  /** The Dials card has rows: the agent's dials, the lists' of the state on the stage, or its props. */
  const tunable = $derived(
    dials.length > 0 || lists !== null || stateProps !== null
  );
  /** Tune holds the Controls face: its tool is on. */
  const tuneUp = $derived(tune !== undefined && tuning);
  /** Dials back to as written: Reset all (`all`) leaves Undo reset; a row's restore glyph doesn't. */
  const resetDials = (names: string[], all: boolean) => {
    if (all && dialStory) {
      dialsUndo = { story: dialStory, values: dialValues };
    }
    setDials(
      Object.fromEntries(
        Object.entries(dialValues).filter(([name]) => !names.includes(name))
      )
    );
  };
  // His values as the artifact keeps them come with its doc, after the graph
  // stands: taken once they come, while he has turned nothing here.
  let keptTaken = false;
  $effect(() => {
    const kept = keptDials;
    if (keptTaken || Object.keys(kept).length === 0) {
      return;
    }
    untrack(() => {
      keptTaken = true;
      if (Object.keys(storyDials).length === 0) {
        storyDials = { ...kept };
      }
    });
  });
  /** The face the room shows: his, while the room has it (the dials come once the page has read them); else the states. */
  /**
   * How he looks at the component (graph-head.ts): its kept state drawn, or
   * the map of every state in the drawing's place, and over the drawing's
   * foot the move into the kept state (its transport and timeline) or the
   * agent's dials, one at a time.
   */
  let rising = $state<"map" | "move" | "dials" | null>(
    untrack(() => (page && startFace !== "dials" ? null : startFace)) ?? null
  );
  $effect(() => {
    const on = rising === "dials";
    untrack(() => ontune?.(on));
  });
  // The Tune tool raises the Controls face as it turns on and lowers it as it turns off.
  $effect(() => {
    const on = tuning;
    untrack(() => {
      if (tune && on && rising !== "dials") {
        rising = "dials";
      } else if (tune && !on && rising === "dials") {
        rising = null;
      }
    });
  });
  /** The tools' height over the drawing's foot, px: what rises stands above them. */
  let toolsHeight = $state(0);
  /** How far up from the stage's foot the tools' top stands, px. */
  let toolsFoot = $state(0);
  /** The stage's own height, px. */
  let stageDown = $state(0);
  // The room they need under the drawing (`foot`): none where it ends above them, so nothing scrolls for nothing.
  $effect(() => {
    const room = toolsHeight > 0 ? toolsFoot + numberOf("--spacing-items") : 0;
    const ends = stageRoom + (link.laid?.tall ?? 0);
    foot = ends > stageDown - room ? room : 0;
  });
  /** Under the phone line, what rises stands as a bottom sheet: what that sheet holds, kept in it until it has slid down. */
  let risen = $state<typeof rising>(null);
  $effect(() => {
    if (rising && narrow) {
      risen = rising;
    }
  });
  /** What rises, by name: the sheet's title. */
  const RISING_NAMES = {
    map: words.wholeSet,
    move: words.moveFace,
    dials: words.dialsFace,
  } as const;
  const nameOfRisen = (face: NonNullable<typeof rising>): string =>
    tuneUp && face === "dials" ? previewWords.modes.tune : RISING_NAMES[face];
  /** Where what rises stands: a step clear of the tools' top. */
  const riseFoot = $derived(
    `calc(${lift + toolsHeight}px + 2 * var(--spacing-items))`
  );
  /** The kept state of each component, by its states file. */
  let keptOf = $state<Record<string, Pick>>({});
  /** The state he kept on the component in front, while its states file still has it; else where the component opens. A variant of it the file has no more is the state as written. */
  const kept = $derived.by<Pick | null>(() => {
    if (!review) {
      return null;
    }
    const pick = keptOf[review.file];
    const state = pick && review.states[pick.state];
    if (!state) {
      return first(review);
    }
    return pick.variant === null ||
      state.variants.some((one) => one.id === pick.variant)
      ? pick
      : { state: pick.state, variant: null };
  });
  /** Compare is on: a switch that stays on until he turns it off. */
  let comparing = $state(false);
  /**
   * The state the kept one is compared with, while comparing: its states
   * file and its id, and on a design with directions the direction it is
   * drawn in (its key: the one in front, or another).
   */
  let against = $state<{
    direction: string | null;
    file: string;
    state: string;
  } | null>(null);
  /** The compared state shown in the kept one's place (Compare's flip). */
  let flipped = $state(false);
  /** The direction he came from to the one in front, by its key: Compare compares with it. */
  let cameFrom = $state<string | null>(null);
  /** The compared state's states file, once the page has said its sheet. */
  const againstReview = $derived(
    against
      ? (entries.find((one) => one.file === against?.file)?.review ?? undefined)
      : undefined
  );
  /** The compared state's id: the one asked, else its file's first where that file lacks it; the one asked while its sheet is on its way. */
  const againstId = $derived.by(() => {
    if (!against) {
      return null;
    }
    return againstReview && !againstReview.states[against.state]
      ? (pathOf(againstReview)[0] ?? against.state)
      : against.state;
  });
  /** The state compared with while Compare is on and its states file has said it. */
  const againstState = $derived(
    comparing && againstReview && againstId
      ? againstReview.states[againstId]
      : undefined
  );
  /** Compare compares the direction in front with another direction of the design. */
  const across = $derived(
    !!against && directed && against.direction !== frontKey
  );
  /** The direction Compare turns on with, by its key: the one he came from, else the one after the direction in front. */
  const otherDirection = $derived.by(() => {
    if (!directed) {
      return null;
    }
    if (cameFrom && cameFrom !== frontKey && directionOf(cameFrom)) {
      return cameFrom;
    }
    const at = directions.findIndex((one) => directionKey(one) === frontKey);
    const next = directions[(at + 1) % directions.length];
    return next ? directionKey(next) : null;
  });
  /**
   * Compare turned on compares with the state before the kept one
   * (`previousOf`); on a design with directions, with the same state in the
   * direction he came from (else the next). It leaves the room as it stands.
   */
  const setComparing = (on: boolean) => {
    comparing = on;
    against = null;
    if (on && review && kept) {
      if (directed) {
        const other = directionOf(otherDirection);
        against = other
          ? {
              direction: directionKey(other),
              file: other.file,
              state: kept.state,
            }
          : null;
      } else {
        const state = previousOf(review, kept.state);
        against = state ? { direction: null, file: review.file, state } : null;
      }
    }
    flipped = false;
  };
  /** What Compare compares with: the direction or state on, else the one it would turn on with. */
  const compareName = $derived.by(() => {
    if (!(review && kept)) {
      return "";
    }
    if (directed && !(comparing && !across)) {
      return (
        directionOf(comparing && against ? against.direction : otherDirection)
          ?.name ?? ""
      );
    }
    const id =
      againstState && againstId ? againstId : previousOf(review, kept.state);
    return (id && review.states[id]?.name) ?? "";
  });
  /** What the glass over the stage names as compared: the state; another direction by its name, with the state where it differs from the kept one. */
  const comparedName = $derived.by(() => {
    if (!(againstState && against)) {
      return "";
    }
    const direction = across ? directionOf(against.direction) : undefined;
    if (!direction) {
      return againstState.name;
    }
    return againstId === kept?.state
      ? direction.name
      : words.directionAt(direction.name, againstState.name);
  });
  /** Compared with another state of the one in front: the kept one shows in its place again. */
  const compareWith = (state: string | null) => {
    against =
      state && review
        ? { direction: directed ? frontKey : null, file: review.file, state }
        : null;
    flipped = false;
  };
  /** Compared with the kept state in another direction of the design (its key). */
  const compareAcross = (key: string) => {
    const other = directionOf(key);
    against =
      kept && other
        ? { direction: key, file: other.file, state: kept.state }
        : null;
    flipped = false;
  };
  /**
   * Another direction brought in front at the state he looks at (by its
   * story's name; that direction's first where it has none), the width,
   * scheme and dials as they stand. While comparing, a direction pressed is
   * compared with instead, the one in front staying.
   */
  const flip = (key: string) => {
    const next = directionOf(key);
    if (key === frontKey || !next) {
      return;
    }
    if (comparing) {
      compareAcross(key);
      return;
    }
    if (kept) {
      keptOf = { ...keptOf, [next.file]: kept };
    }
    cameFrom = frontKey;
    brought = key;
    // Marked chosen in the head in this frame; the stage flips in place (another states file says it is arriving on the drawing itself).
    arriving = true;
  };
  // A pick card opened this design on a direction (an option's expand):
  // that direction in front, once the graph knows it.
  $effect(() => {
    const key = artifactId ? directionsAsked.get(artifactId) : undefined;
    if (!(artifactId && key && directed && directionOf(key))) {
      return;
    }
    untrack(() => {
      directionsAsked.delete(artifactId);
      if (comparing) {
        setComparing(false);
      }
      flip(key);
    });
  });
  /** The directions are there to compare: the switch between them stands, and nothing picks one (core `CanvasSpec` `pick`). */
  const compared = $derived(spec.pick === "none");
  /** The direction he picked (its key), while it is one of the design's and they are a pick. */
  const pickedKey = $derived(
    picked && !compared && directionOf(picked) ? picked : null
  );
  /** The direction the head's Pick acts on: the one in front; the one picked, where the live story is what picks. */
  const pickKey = $derived.by(() => {
    if (answered) {
      return pickedKey;
    }
    return directed && !compared ? frontKey : null;
  });
  const pickName = $derived(directionOf(pickKey)?.name ?? "");
  /** Pick on it; on the one picked, the pick taken back. */
  const pickFront = () => {
    if (pickKey) {
      onpick?.(pickedKey === pickKey ? null : pickKey);
    }
  };
  /** Pick's words: Pick this; Pick this instead, another being picked; Picked, on the one picked. */
  const pickWords = $derived.by(() => {
    if (pickedKey === null) {
      return words.pickThis;
    }
    return pickedKey === pickKey ? words.picked : words.pickInstead;
  });
  // A new ask (the agent showed the canvas again, or changed its ask)
  // opens on the state it names: what he kept under the last ask goes.
  // Under the ask they were kept for, his picks stand again after a reload.
  let askSeen: string | null = null;
  $effect(() => {
    const said = ask;
    untrack(() => {
      if (askSeen === null) {
        const held = memory ? keptUnder(memory, said) : null;
        brought = held?.front ?? null;
        keptOf = held?.kept ?? {};
      } else if (askSeen !== said) {
        brought = null;
        keptOf = {};
      }
      askSeen = said;
    });
  });
  $effect(() => {
    const key = memory;
    const held = { ask, front: brought, kept: keptOf };
    if (key && askSeen !== null) {
      keepUnder(key, held);
    }
  });
  /**
   * The width he drew the stage at: Adapt (the room the stage has, its
   * default: the owner, "by default u should pin the size to adapt then the
   * user can click mobile/tab/desktop/wide"), or a device's.
   */
  let widthPick = $state<"adapt" | number>("adapt");
  /**
   * A design folder marked a document, chart or deck (the spec's
   * `content`): read at its own size, the stage's width, in the panel's
   * scheme, so neither the widths nor the scheme are offered.
   */
  const content = $derived(spec.content !== undefined);
  /** Under this the drawing is said to stand scaled: a scale a pixel's rounding short of 1:1 is 1:1. */
  const SCALED_UNDER = 0.995;
  /** The stage's own width, px: what Adapt draws at, the tools fold by, and a comment's view is read against. */
  let stageAcross = $state(0);
  /**
   * A device's width he picked; null under Adapt and for content, which
   * draw at the page's own window (stage.ts `roomWidth`): the page lays
   * itself out in its own resize, in the frame the panel moves in. Said as
   * the stage's width each frame of a split's drag, every width queued
   * behind the panel's, and the drawing stepped through them after it.
   */
  const device = $derived(widthPick !== "adapt" && !content ? widthPick : null);
  /**
   * The screen the drawing's viewport lengths answer: a device's picked
   * (its `screenHeight`), else the stage's own, Adapt fitting the panel's
   * height as it fits its width.
   */
  const screen = $derived<ViewScreen>(device === null ? "window" : "device");
  /** The scheme he set the drawing to; null until he has: it draws in the dashboard's own, and turns with it. */
  let schemePick = $state<"light" | "dark" | null>(null);
  const scheme = $derived(schemePick ?? theme.resolved);
  let reduce = $state(false);
  /** The alignment guides over the drawing (the head's More): every edge, near-miss and spacing the stage page measures, at the width and scheme shown. */
  let guides = $state(false);
  /** The guides draw every edge, baseline and spacing besides what is wrong (the head's More, under the guides while they are on). */
  let everyGuide = $state(false);
  /** Fit: a width wider than the stage scaled to stand whole in it; off (his pick on 2026-12-06, "1:1 by default"), drawn 1:1, the page scrolling across it. On from the first in a phone's pane, where 1:1 is a corner of it. */
  let fit = $state(false);
  const still = $derived(reduce || !motionOk.current);
  let surface = $state(0);
  /** The pane is a phone's width: the Map face is a list (DESIGN.md, Map mode), and a state is drawn as a phone shows it. */
  const narrow = $derived(surface > 0 && surface < PHONE_PANE);
  /**
   * The dials on the desk: a card over the item that opens them, as the
   * view's menus are, or over the folded view's button, whose menu opens
   * them; Tune's face and a phone's sheet hold them otherwise.
   */
  /** The folded view's button, drawn while the tools stand folded. */
  let viewItem = $state<HTMLElement | null>(null);
  /** The controls' card while it stands, to take the focus as it opens. */
  let dialsCardBox = $state<HTMLElement | null>(null);
  const dialsHung = $derived(rising === "dials" && !tuneUp && !narrow);
  /** The dials shown or put away: their item's press, or a press outside their card or Escape while it stands. */
  const toggleDials = () => {
    rising = rising === "dials" ? null : "dials";
  };
  /** The width the tools' full row needs on one line, px (PreviewTools `need`), as it last stood unfolded. */
  let toolsNeed = $state(0);
  let toolsFull = $state(0);
  /**
   * The tools stand folded (the mode a menu, the view View options): on a
   * phone's pane, or wherever the full row is wider than the stage, so the
   * row never wraps (the owner's pin: "this should NOT be on a 2nd row").
   */
  const folded = $derived(
    narrow || (toolsFull > 0 && stageAcross > 0 && stageAcross < toolsFull)
  );
  /** The stepper's name: a title in the full row, and in the folded one, short of room, a label, as the panel's own title is. */
  const stepType = $derived(folded ? "type-label" : "type-title");
  // The full row's need, kept from while it stood: folded, the row measures its compact form.
  $effect(() => {
    const need = toolsNeed;
    if (!folded && need > 0) {
      untrack(() => {
        toolsFull = need;
      });
    }
  });

  /** How a state is drawn in this pane (state-drawn.ts), its story written for `width`; `keeps`, the width its drawing keeps there. */
  const drawnHere = (
    state: Review["states"][string],
    width: number | null = state.width,
    keeps: number | null = null
  ) =>
    stateDrawn(
      { only: state.only, story: state.id, width, widths: state.widths },
      narrow ? surface : Number.POSITIVE_INFINITY,
      keeps
    );
  /** The state the stage stands at, as the page names it: a variant's own story; at a width he picked that one of its stories is written for (its phone story at 390), that story; at the pane's own, the one a pane so wide draws; in a direction set by its args, with them. */
  const refOf = (
    on: Review,
    pick: Pick,
    atWidth: number | null,
    args: Record<string, unknown> | undefined
  ): StateRef => {
    const state = on.states[pick.state];
    const variant = state?.variants.find((one) => one.id === pick.variant);
    const inDirection = args ? { args } : {};
    if (variant) {
      return {
        file: on.file,
        story: pick.state,
        variant: variant.variant,
        ...inDirection,
      };
    }
    const sized = state?.widths.find((one) => one.width === atWidth)?.story;
    const adapted = state && atWidth === null ? drawnHere(state).story : null;
    return {
      file: on.file,
      story: sized ?? adapted ?? pick.state,
      ...inDirection,
    };
  };
  /** A state kept; kept while it is the one compared with, Compare turns to the state before it. */
  const keep = (state: string, variant: string | null) => {
    if (review) {
      keptOf = { ...keptOf, [review.file]: { state, variant } };
      if (comparing && across && against) {
        // Compared with another direction: the same state there.
        against = { ...against, state };
      } else if (comparing && against?.state === state) {
        compareWith(previousOf(review, state));
      }
    }
  };
  /** The state a story stands for: a state's own, a variant's under it, or a state's at another width (with that width). */
  const pickOf = (
    on: Review,
    story: string
  ): { pick: Pick; width?: number } | null => {
    if (on.states[story]) {
      return { pick: { state: story, variant: null } };
    }
    for (const id of on.order) {
      const state = on.states[id];
      if (state?.variants.some((one) => one.id === story)) {
        return { pick: { state: id, variant: story } };
      }
      const sized = state?.widths.find((one) => one.story === story);
      if (sized) {
        return { pick: { state: id, variant: null }, width: sized.width };
      }
    }
    return null;
  };
  /** The direction a comment was made in, brought as the switch brings it, compared with nothing; none leaves the one in front. */
  const flipAlone = (key: string | undefined) => {
    if (key && key !== frontKey) {
      setComparing(false);
      flip(key);
    }
  };
  // A story he added on the Dials card (Save as new state): its component
  // in front and its state kept, so the stage stands at what the props
  // edit. One the states file doesn't hold yet waits for its sheet.
  $effect(() => {
    const wish = link.wanted;
    const all = reviews;
    untrack(() => {
      const on = wish ? all.find((one) => one.file === wish.file) : undefined;
      const found = wish && on ? pickOf(on, wish.story) : null;
      if (!(wish && on && found)) {
        return;
      }
      flipAlone(wish.direction);
      if (found.pick.variant === null) {
        // A state as the States menu steps to it.
        stepIn(on.file, found.pick.state);
      } else {
        if (on.file !== frontFile) {
          // Another component in front: it compares with nothing of the last one.
          setComparing(false);
        }
        brought = keyOfFile(on.file);
        keptOf = { ...keptOf, [on.file]: found.pick };
      }
      if (found.width !== undefined) {
        widthPick = found.width ?? "adapt";
      } else if (
        refOf(on, found.pick, device, undefined).story !== wish.story
      ) {
        // At a width it has a story of its own for, the state as written is that story: back to Adapt.
        widthPick = "adapt";
      }
      if (wish.view) {
        showView(wish.view);
      }
      link.wanted = null;
    });
  });

  // --- The stage brought to the kept state -------------------------------------

  /**
   * The stage is on its way to the kept state; the surface says so as
   * `data-arriving`, so a read of the page (the probe kit's `--wait-for`)
   * waits for its rest.
   */
  let arriving = $state(true);
  /** The ask the stage answers next, and the state it stands at (by this page load), by its ref and its state's id. */
  let asking = 0;
  let stood: StateRef | null = null;
  let stoodAt: string | null = null;
  /** A move chosen by name (the Animation face's title, an arrow on the map): its from state, stood at first; null while none waits. */
  let chosenFrom: { id: string; ref: StateRef } | null = null;
  /** Bumped to reach the kept state again: Try again after a play threw, a move chosen into the state kept. */
  let reachAgain = $state(0);
  let againSeen = 0;
  /** The page load the stage stands at a state on: a new page holds no drawing. */
  let loadSeen = 0;
  /** The reach pressed in place from the state that stood: what it changed is brought into view once it lands. */
  let pressed = false;

  // The view first, so the state reached on a new page is laid out at it.
  $effect(() => {
    const view = {
      scheme: content ? theme.resolved : scheme,
      screen,
      width: device,
      motion: reduce ? "reduce" : "on",
      fit,
    } as const;
    const { loads } = link;
    untrack(() => {
      if (loads > 0) {
        link.view(view);
      }
    });
  });
  // The guides as he set them, said again to every page that loads: a new page draws none until told.
  $effect(() => {
    const on = guides;
    const all = everyGuide;
    const { loads } = link;
    untrack(() => {
      if (loads > 0) {
        link.guides(on, all);
      }
    });
  });
  /**
   * The page loads no states file up front (the stage's `sweepsOf`): the one
   * in front is asked for while the stage holds no states of it, once a page
   * and each time it is brought in front, so picking one that failed tries
   * it again and shows why. Its sheet names its states; the reach to the
   * kept one follows.
   */
  let loadAsked = "";
  $effect(() => {
    const file = frontFile;
    // Of the page standing now: one loaded again draws the design as it is, whose states the last page's sheet may not name.
    const unread = file !== null && !(review && link.saidHere(file));
    const { loads } = link;
    untrack(() => {
      const inFront = `${loads}:${file}`;
      if (inFront === loadAsked) {
        return;
      }
      loadAsked = inFront;
      if (file && loads > 0 && unread) {
        link.load(file);
      }
    });
  });
  /**
   * Where a reach to `pick` starts: from nothing on a new page; from the
   * from state of a move he chose by name, played where the states file
   * plays it from there; from the from state the states file plays a move
   * into it from; else from the state that stood.
   */
  const startOf = (on: Review, pick: Pick, fresh: boolean) => {
    const into = pick.variant === null ? on.states[pick.state] : undefined;
    const chosen = fresh ? null : chosenFrom;
    chosenFrom = null;
    if (chosen) {
      return {
        fromId: chosen.id,
        from: chosen.ref,
        play: !!(into?.play && into.from === chosen.id),
      };
    }
    if (into?.play && into.from) {
      return {
        fromId: into.from,
        from: { file: on.file, story: into.from } satisfies StateRef,
        play: true,
      };
    }
    return {
      fromId: fresh ? null : stoodAt,
      from: fresh ? null : stood,
      play: false,
    };
  };
  // Each kept state is reached on the one live instance: set in place from
  // the state that stood, or mounted afresh on a new page. A width he picks
  // that the state has a story for reaches that story. A state the states
  // file plays a move into arrives by that move, played from its from state
  // (the page docks the move's timeline over it).
  $effect(() => {
    const on = review;
    const pick = kept;
    const { loads } = link;
    const again = reachAgain;
    const args = frontDirection?.args;
    const to = on && pick ? refOf(on, pick, device, args) : null;
    untrack(() => {
      // Every way a state comes to be kept (a row's press, a step, the
      // ask's state, a new ask, a state saved as new, a width's own story,
      // another component in front) names it here: the Dials card's props
      // follow it, so an edit lands on the drawing he sees.
      if (to && JSON.stringify(to) !== JSON.stringify(link.kept)) {
        link.kept = to;
      }
      if (!(on && pick && to) || loads === 0) {
        return;
      }
      const fresh = loads !== loadSeen;
      if (
        !fresh &&
        again === againSeen &&
        JSON.stringify(to) === JSON.stringify(stood)
      ) {
        return;
      }
      loadSeen = loads;
      againSeen = again;
      const { fromId, from, play } = startOf(on, pick, fresh);
      pressed = !(fresh || play);
      arriving = true;
      asking = link.reach(to, from, { play, still });
      stood = to;
      stoodAt = pick.state;
      readMove(on, fromId, pick.state);
    });
  });
  // The reach landed (or its mount threw): the stage is at rest; a press's
  // change brought into view where it stands out of it (bring-into-view
  // moves nothing for a region already in view): on a phone, a line 500px
  // under the drawer's top.
  $effect(() => {
    const { reached, fault } = link;
    untrack(() => {
      if (fault || (reached && reached.ask === asking)) {
        arriving = false;
      }
      if (reached?.ask === asking && !reached.superseded && pressed) {
        pressed = false;
        link.reveal({ move: true });
      }
      if (reached) {
        heardMove(reached);
      }
    });
  });

  // --- The move into the kept state ------------------------------------------

  /** The move on the Animation face, as its states' ids (`from->to`); null with none. */
  let movePair = $state<string | null>(null);
  let move = $state<MoveState>({ kind: "none", state: "" });
  /** The move's playhead, ms: run from the page's clock (`cawco:stage-time`), set by a scrub. */
  let playhead = $state(0);
  let playing = $state(false);
  /** Play goes round again each time the move ends, from `loopFrom`. */
  let repeat = $state(false);
  let loopFrom = $state(0);
  /**
   * What he tuned on every move, by the move's states (`from->to`): put
   * back on each new read of that move, and every one of them sent to the
   * agent. Choosing another move and back lost his edits, and the record
   * held the last move's alone.
   */
  const tunings = new Map<string, { name: string; clips: Clip[] }>();
  /** The move the reach under way reads: its ask, its states' ids and names. */
  let moveAsked: {
    ask: number;
    from: string;
    key: string | null;
    to: string;
  } | null = null;
  /** The clips before Reset all, while nothing has changed since: Undo reset puts them back (the house answer, undo over confirm). */
  let beforeReset = $state<Clip[] | null>(null);
  /** The thing a row of the move rests on, by the page's id for it; null while none. */
  let lit = $state<string | null>(null);

  /** A state's name, by its id; its id where the component has none of it. */
  const nameIn = (on: Review, state: string) => on.states[state]?.name ?? state;
  /** The reach just asked moves the drawing from `fromId` (null: from nothing) to `toId`: the face reads it. */
  function readMove(on: Review, fromId: string | null, toId: string) {
    cancelAnimationFrame(clock);
    playing = false;
    playhead = 0;
    const from = fromId ? nameIn(on, fromId) : "";
    const to = nameIn(on, toId);
    movePair = fromId ? `${fromId}->${toId}` : null;
    moveAsked = { ask: asking, key: movePair, from, to };
    move = fromId ? { kind: "reading", from, to } : { kind: "none", state: to };
  }

  /** The page's answer to the reach the face reads: its clips, his tuning of that move put back. */
  function heardMove(reached: NonNullable<typeof link.reached>) {
    const asked = moveAsked;
    if (!asked || reached.ask !== asked.ask || reached.superseded) {
      return;
    }
    moveAsked = null;
    if (reached.failed && asked.key) {
      move = {
        kind: "failed",
        from: asked.from,
        to: asked.to,
        why: reached.failed.message,
      };
      return;
    }
    if (!(asked.key && reached.move)) {
      move = { kind: "none", state: asked.to };
      return;
    }
    const name = words.move(asked.from, asked.to);
    const read = reached.move.clips.map(clipOf);
    const tuned = tunings.get(asked.key);
    // What he tuned on this move before, put back on its fresh read; on its first read, what the artifact keeps.
    const clips = tuned
      ? withTuning(read, tuningOf(tuned.clips))
      : withTuned(name, read, keptTuned);
    if (!tuned && clips.some((clip) => clip.was)) {
      tunings.set(asked.key, { name, clips });
    }
    beforeReset = null;
    move = { kind: "ready", from: asked.from, to: asked.to, clips };
    // The move played as the stage arrived: its playhead rests on its end (his pick, animation-face-questions#playhead-rest).
    playhead = lengthOf(clips);
  }

  /** The animation as Play plays it: his timing. */
  const clipsNow = (): Clip[] => (move.kind === "ready" ? move.clips : []);
  /** The timing as the page plays it: every clip as he tuned it. */
  const tuningNow = () => tuningsOf(clipsNow());

  // The playhead runs from each word of the page's clock: the page runs the
  // animations and says the time as a play starts, wraps, ends or pauses;
  // between two words the readout runs on this page's frames.
  let clock = 0;
  $effect(() => {
    const said = link.time;
    untrack(() => {
      cancelAnimationFrame(clock);
      if (!said) {
        return;
      }
      ({ playing, t: playhead } = said);
      if (!said.playing) {
        return;
      }
      const step = () => {
        playhead = Math.min(
          said.length,
          said.t + performance.now() - said.heard
        );
        if (playhead < said.length) {
          clock = requestAnimationFrame(step);
        }
      };
      clock = requestAnimationFrame(step);
    });
  });

  /** The move played from `from` ms (from where the playhead stands, or 0 from its end), in sight of the stage. */
  const play = (from?: number) => {
    const clips = clipsNow();
    if (clips.length === 0) {
      return;
    }
    const length = lengthOf(clips);
    const at = from ?? (playhead >= length ? 0 : playhead);
    // The move plays in sight: on a phone the thing it moves stood under the drawer.
    link.reveal({ move: true });
    link.play({
      from: at,
      repeat,
      loopFrom: Math.min(loopFrom, length),
      still,
      tuning: tuningNow(),
    });
  };
  /** Pause: the move held on the frame it stands at, the stage with it. */
  const pause = () => link.pause();
  /** A scrub, during a play too: the move held on that frame where he lets go (T3). */
  const scrub = (t: number) => {
    cancelAnimationFrame(clock);
    playing = false;
    playhead = t;
    link.seek(t, tuningNow());
  };
  /** A scrub let go: on the move's end the drawing is let go, the kept state as it stands. */
  const scrubbed = (t: number) => link.letGo(t);
  /**
   * A move whose play threw, played again (its Try again): its from state
   * reached anew and the move played from there, as it played on arrival.
   */
  const retry = () => {
    reachAgain += 1;
  };
  /**
   * Every move he tuned goes to the artifact as the component canvas's
   * `tuned` record, the tuned clips of every move, 300 ms after the last
   * change: written into its doc, which `artifact_read` answers. A move he
   * tuned in an earlier visit and not this one keeps its records.
   */
  const SEND_AFTER_MS = 300;
  let sending: ReturnType<typeof setTimeout> | undefined;
  const sendTuned = () => {
    clearTimeout(sending);
    sending = setTimeout(() => {
      const moves = [...tunings.values()];
      ontuned?.([
        ...keptTuned.filter(
          (one) => !moves.some((tuned) => tuned.name === one.move)
        ),
        ...moves.flatMap((one) => tunedRecord(one.name, one.clips)),
      ]);
    }, SEND_AFTER_MS);
  };
  /**
   * The clips he tuned put in the move. A press or a drag let go plays it
   * at once from where the changed row now begins: he nudges a length or
   * a curve and feels the difference before he writes a remark. A key's
   * nudge plays nothing (T9: stillness after a keyboard nudge): a held
   * frame is drawn again on the new timing, the rest stays.
   */
  const retime = (changed: readonly Clip[], replay = true) => {
    if (move.kind !== "ready" || changed.length === 0) {
      return;
    }
    const by = new Map(changed.map((clip) => [clip.id, clip]));
    beforeReset = null;
    move = {
      ...move,
      clips: move.clips.map((clip) => by.get(clip.id) ?? clip),
    };
    if (movePair) {
      tunings.set(movePair, {
        name: words.move(move.from, move.to),
        clips: move.clips,
      });
    }
    sendTuned();
    if (replay) {
      play(Math.min(...changed.map((clip) => clip.start + clip.delay)));
    } else {
      link.retime(tuningNow(), null);
    }
  };
  const resetAll = (ids: string[]) => {
    if (move.kind !== "ready") {
      return;
    }
    const before = move.clips;
    retime(move.clips.filter((clip) => ids.includes(clip.id)).map(untune));
    beforeReset = before;
  };
  const undoReset = () => {
    const before = beforeReset;
    if (before) {
      retime(before);
    }
  };
  /** Every move the states file names, for the Animation face's title menu. */
  const moveChoices = $derived(
    review
      ? review.moves
          .filter((one) => one.from !== one.to)
          .map((one) => ({
            key: `${one.from}->${one.to}`,
            from: one.from,
            to: one.to,
            name: words.move(nameIn(review, one.from), nameIn(review, one.to)),
          }))
      : []
  );
  // The ring on the thing a rested row names, on the Animation face alone.
  let ringSaid: string | null = null;
  $effect(() => {
    const thing = rising === "move" ? lit : null;
    untrack(() => {
      if (thing !== ringSaid) {
        ringSaid = thing;
        link.ring(thing, playhead);
      }
    });
  });

  // Compare said on the line after the reach, so the page compares with the
  // state at the kept one's width (its story there, as the reach names it);
  // again on a new page, which compares with nothing until asked.
  // Another direction's states file the page has not loaded yet is named
  // by the state asked, which loads it (stage.ts `targetOf`); once its sheet
  // comes, by its state at the kept one's width.
  $effect(() => {
    const on = review;
    const asked = comparing ? against : null;
    const id = againstId;
    const other = againstReview;
    const atWidth = device;
    const show = flipped ? "compared" : "kept";
    const { loads } = link;
    untrack(() => {
      if (loads === 0 || !on) {
        return;
      }
      let ref: StateRef | null = null;
      if (asked && id) {
        const args = directionOf(asked.direction)?.args;
        ref = other
          ? refOf(other, { state: id, variant: null }, atWidth, args)
          : { file: asked.file, story: id, ...(args ? { args } : {}) };
      }
      link.compare(ref, show);
    });
  });
  /** Compare is reading what differs: asked for, and not yet answered. */
  const reading = $derived(
    !!link.comparing && link.differences?.ask !== link.comparing.ask
  );
  /**
   * A difference's line pressed: its ring brought into view; one that went
   * shows the compared state in the kept one's place, where its ring
   * stands, unless the two stand side by side (the page does the same).
   */
  const showDifference = (index: number) => {
    const read = link.differences;
    const one = read?.found[index];
    if (!(read && one)) {
      return;
    }
    flipped = !read.beside && one.kind === "went";
    link.reveal({ difference: index });
  };

  // --- Keys and presses ------------------------------------------------------

  onMount(() => {
    const key = (event: KeyboardEvent) => {
      const field =
        event.target instanceof Element
          ? event.target.closest(
              "input, textarea, select, [contenteditable='true']"
            )
          : null;
      if (
        event.key === "Escape" &&
        event.isTrusted &&
        !event.defaultPrevented &&
        !field &&
        rising
      ) {
        event.preventDefault();
        rising = null;
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
    };
  });

  /** The journey's one order: the component's path, as the list shows it. */
  const path = $derived(review ? pathOf(review) : []);
  /** The component in front has one state to step to: on the person's graph a component is its live story, its moves played on the Animation face. */
  const single = $derived(path.length <= 1);
  /** Compare has something to compare with: another state, or another direction of the design; a design folder's page is read by no Compare. */
  const canCompare = $derived(!page && (directed || !single));
  /** The states files the stepper goes through: the direction in front's alone on a design with directions (the switch brings another in front); else every component's, from the start. */
  const stepEntries = $derived(
    directed ? entries.filter((one) => one.file === frontFile) : entries
  );
  /**
   * Every state the stepper goes to, in the menu's order: what its menu
   * lists, its arrows walk, its name is as wide as, and whether it stands at
   * all are read off this one list. Read off the component in front alone, a
   * pick of a component with one state took the stepper away, with no way
   * back. A states file whose sheet has not come is one stop, its opening
   * state (`state` null).
   */
  const stops = $derived(
    stepEntries.flatMap(
      ({
        file,
        name: component,
        review: said,
      }): { file: string; name: string; state: string | null }[] =>
        said
          ? pathOf(said).map((state) => ({
              file,
              name: said.states[state]?.name ?? "",
              state,
            }))
          : [{ file, name: component, state: null }]
    )
  );
  /** Where he stands among them; -1 at a state that is no stop (a move's end). */
  const stopAt = $derived(
    stops.findIndex(
      (one) =>
        one.file === frontFile &&
        one.state === (review ? (kept?.state ?? null) : null)
    )
  );
  const keptState = $derived(
    review && kept ? review.states[kept.state] : undefined
  );
  const keptVariant = $derived(
    keptState?.variants.find((one) => one.id === kept?.variant)
  );
  /** What the stepper stands at, by name: the kept state, or the component in front while its sheet is on its way. */
  const stepName = $derived(keptState?.name ?? stops[stopAt]?.name ?? "");
  /** Each device's glyph for the graph's widths (core `GRAPH_WIDTHS`). */
  const DEVICE_ICONS = {
    phone: IconPhoneLinear,
    tablet: IconTabletLinear,
    desk: IconMonitorLinear,
    wide: IconWideLinear,
  } as const;
  /**
   * The widths the stage is drawn at, each a device's glyph and its name
   * ("Phone, 390"): the story's own, or the one it stands at, first
   * where no listed width is it (a desk story at 1280), under its nearest device's glyph, so it shows lit
   * as the panel switches to it.
   */
  const widths = $derived.by(() => {
    const listed = GRAPH_WIDTHS.map((one) => ({
      value: one.value,
      icon: DEVICE_ICONS[one.device],
      label: words.widthOf(words[one.device], figure(one.value)),
    }));
    const own = ownWidth ?? device;
    return own === null || GRAPH_WIDTHS.some((one) => one.value === own)
      ? listed
      : [
          {
            value: own,
            icon: DEVICE_ICONS[deviceNearest(own)],
            label: words.widthOf(words[deviceNearest(own)], figure(own)),
          },
          ...listed,
        ];
  });
  /** The stepper's name swap: it slides the way the step went (motion/list-swap). */
  const stepSwap = new ListSwap<never>();
  /** Bring `file` in front at `next` (null: where it opens), the stepper's name sliding from the side the step went toward. Another component in front compares with nothing of the last one. */
  const stepIn = (file: string, next: string | null) => {
    const to = stops.findIndex(
      (one) => one.file === file && one.state === next
    );
    if (file === frontFile && next === kept?.state) {
      return;
    }
    stepSwap.swap([], to > stopAt ? 1 : -1);
    if (file !== frontFile) {
      setComparing(false);
      brought = keyOfFile(file);
    }
    if (next !== null) {
      keep(next, null);
    }
  };
  /** A step along the stops from where he stands, held at their ends. */
  const stepBy = (by: number) => {
    const next = stops[Math.max(0, Math.min(stops.length - 1, stopAt + by))];
    if (next) {
      stepIn(next.file, next.state);
    }
  };
  // The panel's head draws what the graph hands it (graph-head.ts): the
  // graph has no bar of its own.
  $effect(() => {
    head = {
      title: review?.name ?? "",
      line: keptState?.note ?? "",
      more: page ? null : moreItems,
      risen: rising !== null,
      // A design's directions take the components' place.
      components: files.length > 1 && !directed ? componentsGroup : null,
      directions: directed
        ? {
            bar: directionsBar,
            compact: directionsCompact,
            menu: directionsMenu,
          }
        : null,
      pick: pickKey === null ? null : { bar: pickBar, menu: pickMenu },
    };
  });
  $effect(() => () => {
    head = null;
  });
  /** The room the stage's floating head takes over the stage page's top, px (StagePane). */
  let stageRoom = $state(0);
  /** The page has laid a drawing out since it loaded: its stage listens by then. */
  const pageLaid = $derived(link.laid !== null);
  // The page pads its top by it: told as it changes, as a page loads, and
  // again once it lays its first drawing out (a frame loaded afresh has
  // heard nothing yet). Told on each of the page's layouts, a split's drag
  // said it every frame.
  $effect(() => {
    const px = stageRoom;
    track(link.loads, pageLaid);
    if (px > 0) {
      untrack(() => link.room(px));
    }
  });
  /** A press on a state in the room: while comparing, on another state, compare with it; else keep it. */
  const press = (state: string, variant: string | null) => {
    if (comparing && kept && state !== kept.state) {
      compareWith(state);
      return;
    }
    keep(state, variant);
  };
  /**
   * A move chosen by name (the Animation face's title menu, an arrow on the
   * map, its line in the map's list): the Animation face opens on it, the
   * stage stood at its from state, then brought to its to state, so the
   * move read is that one, whatever state stood before.
   */
  const chooseMove = (fromId: string, toId: string) => {
    // A move chosen on the map: the move's card takes the map's place.
    rising = "move";
    if (!review) {
      return;
    }
    // The page stands at its from state first, whatever stood (stage.ts `standFor`).
    const ref = refOf(
      review,
      { state: fromId, variant: null },
      device,
      frontDirection?.args
    );
    chosenFrom = { id: fromId, ref };
    if (kept?.state === toId && kept.variant === null) {
      reachAgain += 1;
    } else {
      keep(toId, null);
    }
  };
  /**
   * The stage set to the view a comment was made at, as the View's own
   * Width and Light/Dark set it: its width (Adapt where the stage is that
   * wide now; else that width, one of the widths' or the one it adapted
   * to then), and its scheme where it named one.
   */
  const showView = (view: MadeView) => {
    if (view.width !== null && !content) {
      pickWidth(view.width === stageAcross ? "adapt" : String(view.width));
    }
    const { scheme: made } = view;
    if (made !== "page") {
      schemePick = made;
    }
  };
  /** The view's width choice, as the widths' switch names it. */
  const widthValue = $derived(String(widthPick));
  const pickWidth = (next: string) => {
    if (next) {
      widthPicked = true;
      widthPick = next === "adapt" ? "adapt" : Number(next);
      // Wider than a phone's pane, at 1:1 it showed him a corner: on its subject there, and 1:1 a press away.
      fit ||= narrow && widthPick !== "adapt" && widthPick > surface;
    }
  };

  // --- The width a story is judged at ------------------------------------------

  /**
   * The width the story the stage stands at is written for (its
   * `parameters.viewport`); null for content, a state that names no width,
   * or one drawn as its own story at the width picked (its phone twin at
   * 390).
   */
  const ownWidth = $derived.by((): number | null => {
    if (content || !keptState) {
      return null;
    }
    if (
      keptVariant === undefined &&
      device !== null &&
      keptState.widths.some((one) => one.width === device)
    ) {
      return null;
    }
    return keptVariant?.width ?? keptState.width;
  });
  /**
   * A switch the panel made for a story written for one width: the width he had
   * before it, put back as he steps away, and the width it moved to. Null
   * once he picks a width himself: his pick stands.
   */
  let switched: { back: "adapt" | number; fit: boolean; to: number } | null =
    null;
  /** What the width was last judged for: the story the stage stood at, by its file, state and variant, and whether in a phone's pane. */
  let judged: { phone: boolean; story: string } | null = null;
  /** He picked a width since the last step: it stands whatever pane it comes to. */
  let widthPicked = false;
  /** The state it stands at was widened to the width it keeps; his picks stand from there. */
  let widened = false;
  // Stepping to a story written for one width draws it at that width, and
  // stepping away puts his width back; a width he picks in between stands.
  // Judged on each step, and as the pane becomes a phone's or stops being
  // one (a phone turned, a window dragged), never as he picks a width. In a
  // phone's pane it is drawn at the pane's own width, as the product stands
  // on the phone he holds: a screen written for a desk showed him its empty
  // corner.
  $effect(() => {
    const phone = narrow;
    const story =
      review && kept && surface > 0
        ? `${review.file}\n${kept.state}\n${kept.variant}`
        : null;
    untrack(() => {
      const stepped = story !== judged?.story;
      if (
        story === null ||
        !(stepped || (phone !== judged?.phone && !widthPicked))
      ) {
        return;
      }
      judged = { phone, story };
      widthPicked &&= !stepped;
      widened = false;
      const back = switched && widthPick === switched.to ? switched : null;
      const had = back?.back ?? widthPick;
      fit = back?.fit ?? fit;
      switched = null;
      const drawn = keptState && drawnHere(keptState, ownWidth);
      if (drawn && drawn.width !== null && had !== drawn.width) {
        switched = { back: had, fit, to: drawn.width };
        widthPick = drawn.width;
        fit ||= drawn.fit;
      } else {
        widthPick = had;
      }
    });
  });
  // One that keeps a wide layout in a phone's pane was cut there at the
  // pane's edge: it is drawn at its width, opened on its subject by Fit.
  $effect(() => {
    const keeps = link.laid?.keeps ?? null;
    if (!narrow || keeps === null) {
      return;
    }
    untrack(() => {
      if (widened || device !== null || !keptState) {
        return;
      }
      widened = true;
      const drawn = drawnHere(keptState, ownWidth, keeps);
      if (drawn.width !== null) {
        switched = { back: widthPick, fit, to: drawn.width };
        widthPick = drawn.width;
        ({ fit } = drawn);
      }
    });
  });
  /** A scale as a figure, under 1:1; null at 1:1. */
  const percentOf = (scale: number | undefined) =>
    scale !== undefined && scale < SCALED_UNDER
      ? figure(Math.round(scale * 100))
      : null;
  /** The scale as a figure, while the drawing stands scaled (Fit on); null at 1:1. */
  const scalePercent = $derived(percentOf(link.laid?.scale));
  /** The scale Fit draws at, while the drawing is wider than the stage; null where it stands whole at 1:1. */
  const wholePercent = $derived(percentOf(link.laid?.whole));
  /** The figure, itself the Fit switch, stands while Fit is on or would scale the drawing. */
  const fitOffered = $derived(fit || wholePercent !== null);
  /** What a press on the figure does, as its name says it. */
  const fitLabel = $derived.by(() => {
    if (fit && scalePercent) {
      return words.scaleShowActual(scalePercent);
    }
    return !fit && wholePercent
      ? words.fitToPanelAt(wholePercent)
      : words.fitToPanel;
  });
</script>

<!-- What rises over the drawing: the map, the move, or the dials (Tune's
     face on the desk, a phone's sheet; on the desk they hang as a card,
     `dialsCard`). -->
{#snippet risingBody(face: typeof rising)}
  {#if review && kept}
    {#if face === "map"}
      <WholeSet
        against={againstState && !across ? againstId : null}
        kept={kept.state}
        {narrow}
        onmove={chooseMove}
        onpress={press}
        {review}
      />
    {:else if face === "move"}
      {@render moveFace(false)}
    {:else if face === "dials"}
      {@render dialsBody()}
    {/if}
  {/if}
{/snippet}

{#snippet dialsBody()}
  {#if tuneUp && tune}
    {@render tune()}
  {:else}
    {@render agentDials()}
  {/if}
{/snippet}

{#snippet agentDials()}
  <Dials
    bind:open={dialOpen}
    {dials}
    {lang}
    {lists}
    onchange={turnDial}
    onreset={resetDials}
    onundo={() => {
      if (dialsUndo && dialsUndo.story === dialStory) {
        setDials(dialsUndo.values);
      }
      if (propsUndo && propsUndo.story === inspector?.chosen) {
        inspector.change(propsUndo.values);
      }
      changedSince();
    }}
    state={stateProps}
    undoable={(dialsUndo !== null && dialsUndo.story === dialStory) ||
      (propsUndo !== null && propsUndo.story === inspector?.chosen)}
    values={dialValues}
    written={link.dialsWritten ?? {}}
  />
{/snippet}

{#snippet moveFace(peek: boolean)}
  <MoveFace
    choices={moveChoices}
    chosen={movePair}
    {lang}
    {loopFrom}
    {move}
    onchoose={chooseMove}
    onfocusthing={(thing) => {
      if (thing) {
        link.reveal({ thing });
      }
    }}
    onlight={(thing) => {
      lit = thing;
    }}
    onloopfrom={(at) => {
      loopFrom = at;
    }}
    onpause={pause}
    onplay={() => play()}
    onrepeat={(next) => {
      repeat = next;
    }}
    onreplay={() => play(0)}
    onreset={(ids) => {
      const all =
        move.kind === "ready" &&
        move.clips
          .filter((clip) => clip.was)
          .every((clip) => ids.includes(clip.id));
      if (all) {
        resetAll(ids);
      } else {
        retime(
          (move.kind === "ready" ? move.clips : [])
            .filter((clip) => ids.includes(clip.id))
            .map(untune)
        );
      }
    }}
    onretime={retime}
    onretry={retry}
    onseek={scrub}
    onseekend={scrubbed}
    onundo={undoReset}
    {peek}
    titled={false}
    {playhead}
    {playing}
    {repeat}
    {still}
    undoable={beforeReset !== null}
  />
{/snippet}

<!-- The components under review, a group of the panel title's menu
     (graph-head.ts): every states file from the start; one whose sheet is
     on its way says so in its own place. Choosing one stops Compare. -->
{#snippet componentsGroup()}
  <DropdownMenu.Group>
    <DropdownMenu.GroupHeading>{words.components}</DropdownMenu.GroupHeading>
    <DropdownMenu.RadioGroup
      bind:value={
        () => frontFile ?? "",
        (next: string) => {
          if (next !== frontFile) {
            setComparing(false);
          }
          brought = keyOfFile(next);
        }
      }
    >
      {#each entries as one (one.file)}
        <DropdownMenu.RadioItem value={one.file}>
          <span
            class={[
              "min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap",
              !(one.review || one.failed) && "text-tx-2",
            ]}
            >{one.review && !one.failed
              ? one.review.name
              : unreadWords(one)}</span
          >
        </DropdownMenu.RadioItem>
      {/each}
    </DropdownMenu.RadioGroup>
  </DropdownMenu.Group>
{/snippet}

<!-- A design's directions, in the panel head's centre (graph-head.ts): a
     segmented control of their names (HIG, Segmented controls: text,
     never mixed with symbols), the one its agent recommends tagged so,
     each one's tooltip what it tries and
     whether it is picked; listed from the spec, before any has loaded. A
     press brings that direction in front, the state, width, scheme and
     dials as they stand; while comparing, it compares with it, the one in
     front staying chosen. -->
{#snippet directionsBar()}
  <BarSegments
    label={words.directions}
    bind:value={() => frontKey ?? "", flip}
    segments={directions.map((one) => ({
      value: directionKey(one),
      label: one.name,
      ...(one.recommended ? { tag: decisionsWords.recommended } : {}),
      tip: words.directionTip(one.line, directionKey(one) === pickedKey),
    }))}
  />
{/snippet}

<!-- Each direction, its name over what it tries, the picked one marked:
     the folded switch's menu and More's entries. -->
{#snippet directionsList()}
  <DropdownMenu.Group>
    <DropdownMenu.GroupHeading>{words.directions}</DropdownMenu.GroupHeading>
    <DropdownMenu.RadioGroup onValueChange={flip} value={frontKey ?? ""}>
      {#each directions as one (directionKey(one))}
        <DropdownMenu.RadioItem row="described" value={directionKey(one)}>
          <span class="flex min-w-0 flex-1 flex-col gap-inside" data-box>
            <!-- The badge after the name, under it where the two don't share a line. -->
            <span
              class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-inside"
            >
              <span class="max-w-full truncate type-label font-medium text-tx"
                >{one.name}</span
              >
              {#if one.recommended}
                <Badge variant="brand"
                  ><span>{decisionsWords.recommended}</span></Badge
                >
              {/if}
            </span>
            {#if one.line}
              <span class="line-clamp-2 type-meta text-tx-2">{one.line}</span>
            {/if}
          </span>
          {#if directionKey(one) === pickedKey}
            <IconTick
              aria-label={words.pickedMark}
              class="size-icon-16 flex-none text-tx-2"
              data-slot="direction-picked"
            />
          {/if}
        </DropdownMenu.RadioItem>
      {/each}
    </DropdownMenu.RadioGroup>
  </DropdownMenu.Group>
{/snippet}

<!-- Pick as a menu's entry: on the picked direction, the pick taken back. -->
{#snippet pickEntry()}
  <DropdownMenu.Item onSelect={pickFront}>
    <span
      >{pickedKey === pickKey
        ? words.unpick(pickName)
        : words.pickNamed(pickName)}</span
    >
  </DropdownMenu.Item>
{/snippet}

<!-- Where the head has no room for the names (a phone, a narrow panel):
     one button named for the direction in front, opening the directions,
     Pick at the menu's foot where they are a pick. -->
{#snippet directionsCompact()}
  {const name = $derived(frontDirection?.name ?? "")}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <BarItem
          data-slot="directions"
          form="title"
          label={words.directionsIn(name)}
          {props}
          tip={false}
        >
          <span
            class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx type-title"
            >{name}</span
          >
          <IconChevronDown aria-hidden="true" class="flex-none text-tx-2" />
        </BarItem>
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content aria-label={words.directions} width="titles">
      {@render directionsList()}
      {#if pickKey !== null}
        <DropdownMenu.Separator />
        {@render pickEntry()}
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/snippet}

{#snippet directionsMenu()}
  {@render directionsList()}
{/snippet}

<!-- Pick, the head's one prominent action (HIG, Toolbars: one prominent
     action trailing), on the direction in front: Pick this, Pick this
     instead, or Picked, whose press takes the pick back. A design picked by
     pressing in its live story has Picked alone, once one is. -->
{#snippet pickBar()}
  <Button
    aria-pressed={pickedKey === pickKey}
    data-slot="pick"
    label={pickWords}
    onclick={pickFront}
    shape="capsule"
    title={pickedKey === pickKey
      ? words.unpick(pickName)
      : words.pickNamed(pickName)}
    primary={pickedKey === pickKey ? undefined : primary}
  />
{/snippet}
{#snippet pickMenu()}
  {@render pickEntry()}
{/snippet}

<!-- Leading the panel's head (graph-head.ts): the state stepper, one
     glass. Previous and Next along every state it goes to (`stops`); between them the
     kept state's name, a menu of every state with what its agent wrote of
     it, the kept one ticked, where he sees how many there are. -->
{#snippet headLead()}
  {#if stops.length > 1}
    <BarGlass form="group">
      <!-- Map: every state at once, on a card risen over the drawing; a
           press on one draws it behind the card, which stays. -->
      <BarItem
        aria-disabled={!review || undefined}
        icon={IconBranchingLinear}
        label={words.wholeSet}
        onclick={() => {
          if (review) {
            rising = rising === "map" ? null : "map";
          }
        }}
        pressed={rising === "map"}
      />
      <BarItem
        aria-disabled={stopAt <= 0 || undefined}
        icon={IconChevronLeft}
        label={words.previous}
        onclick={() => stepBy(-1)}
      />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <BarItem form="title" label={stepName} {props} tip={false}>
              <!-- Every state's name in one cell, the kept one shown: the
                   stepper is as wide as the longest name, so stepping never
                   moves what stands beside it (the owner's pin). -->
              <span
                class="relative grid min-w-0"
                data-box
                data-slot="state-name"
              >
                {#each stops as one (`${one.file}:${one.state}`)}
                  <span
                    aria-hidden="true"
                    class={[
                      "invisible col-start-1 row-start-1 min-w-0 overflow-clip text-ellipsis whitespace-nowrap",
                      stepType,
                    ]}>{one.name}</span
                  >
                {/each}
                <!-- The name slides the way the step went, as the app swaps a
                     view (motion/list-swap), in a box as wide as the longest. -->
                {#key `${frontFile}:${kept?.state}`}
                  <span
                    class={[
                      "col-start-1 row-start-1 min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-center text-tx",
                      stepType,
                    ]}
                    transition:stepSwap.view>{stepName}</span
                  >
                {/key}
              </span>
              <IconChevronDown aria-hidden="true" class="flex-none text-tx-2" />
            </BarItem>
          {/snippet}
        </DropdownMenu.Trigger>
        <!-- The stepper stands at the drawing's foot, so its list opens
             upward, over the drawing (HIG, Toolbars: a bottom toolbar's
             menus open above it). The states stand in sections as the
             canvas has them: each states file under its section's name (its
             `title`), and a file the canvas groups into several parts each
             part under its own name (HIG, Menus: a section's title sets
             its items apart). Each state is one block: its name, and under
             it what its agent wrote of it, quieter, on up to two lines, so
             one state's words never run into the next's (the owner's pin:
             "the nested list is unreadable, no visual hierarchy"). A state
             of another file brings that file in front. -->
        <DropdownMenu.Content
          aria-label={words.statesFace}
          side="top"
          width="titles"
        >
          {#each stepEntries as { failed, file, name, review: one }, at (file)}
            {#if at > 0}
              <DropdownMenu.Separator />
            {/if}
            {#if !one}
              <!-- On its way, or failed, as the components' menu says it: a press brings it in front, which loads it, or shows why it failed. -->
              <DropdownMenu.RadioGroup
                onValueChange={() => stepIn(file, null)}
                value={file === frontFile ? file : ""}
              >
                <DropdownMenu.RadioItem value={file}>
                  <span class={["truncate", !failed && "text-tx-2"]}
                    >{unreadWords({ failed, name })}</span
                  >
                </DropdownMenu.RadioItem>
              </DropdownMenu.RadioGroup>
            {:else}
              {#if failed && one.machines.length > 1}
                <DropdownMenu.Group>
                  <DropdownMenu.GroupHeading>{failed}</DropdownMenu.GroupHeading
                  >
                </DropdownMenu.Group>
              {/if}
              {#each one.machines.filter((each) => stepsOf(one, each.path).length > 0) as machine (machine.name)}
                <DropdownMenu.Group>
                  <DropdownMenu.GroupHeading
                    >{one.machines.length > 1
                      ? machine.name
                      : (failed ?? one.name)}</DropdownMenu.GroupHeading
                  >
                  <DropdownMenu.RadioGroup
                    onValueChange={(next: string) => stepIn(file, next)}
                    value={file === frontFile ? (kept?.state ?? "") : ""}
                  >
                    {#each stepsOf(one, machine.path) as id (id)}
                      {const state = $derived(one.states[id])}
                      {#if state}
                        <DropdownMenu.RadioItem row="described" value={id}>
                          <span
                            class="flex min-w-0 flex-col gap-inside"
                            data-box
                          >
                            <span
                              class="truncate type-label font-medium text-tx"
                              >{state.name}</span
                            >
                            {#if state.note}
                              <span class="line-clamp-2 type-meta text-tx-2"
                                >{state.note}</span
                              >
                            {/if}
                          </span>
                        </DropdownMenu.RadioItem>
                      {/if}
                    {/each}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Group>
              {/each}
            {/if}
          {/each}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <BarItem
        aria-disabled={stopAt >= stops.length - 1 || undefined}
        icon={IconChevronRight}
        label={words.next}
        onclick={() => stepBy(1)}
      />
      <!-- The move into the state on show: its transport and timeline
           rise over the drawing's foot. -->
      <BarItem
        aria-disabled={move.kind === "none" || undefined}
        icon={IconPlay}
        label={move.kind === "none" && keptState
          ? words.noMove(keptState.name)
          : words.moveFace}
        onclick={() => {
          if (move.kind !== "none" || rising === "move") {
            rising = rising === "move" ? null : "move";
          }
        }}
        pressed={rising === "move"}
      />
    </BarGlass>
  {/if}
{/snippet}

<!-- The view as one button where the tools have no room for it (a phone,
     a narrow card): the widths, the appearance and Compare in a menu that
     opens above it. -->
<!-- The scale a figure among the view's tools, itself the Fit switch, in
     its glyph's place (the owner's pick on the stage notices, "Into the
     floating tools"): 100% while the drawing stands 1:1 and scrolls, its
     scale while Fit stands it whole. Standing while the drawing is wider
     than the stage, or while Fit is on. -->
{#snippet scaleFigure()}
  <BarItem
    data-slot="stage-scale"
    form="words"
    label={fitLabel}
    onclick={() => {
      fit = !fit;
    }}
    pressed={fit}>{words.scalePercent(scalePercent ?? figure(100))}</BarItem
  >
{/snippet}

{#snippet viewButton()}
  {#if content}
    {@render contentView()}
  {:else}
    {@render screenViewButton()}
  {/if}
{/snippet}

<!-- A content design's view: the dials alone, where it has any; its
     width is the stage's and its scheme the panel's. -->
{#snippet contentView()}
  {#if tunable}
    <BarGlass form="group">
      {@render dialsItem()}
    </BarGlass>
  {/if}
{/snippet}

<!-- The dials' item, the trigger their card rises from (`dialsCard`);
     while Tune is on it raises Tune's face instead. -->
{#snippet dialsItem()}
  <Popover.Root bind:open={() => dialsHung, toggleDials}>
    <Popover.Trigger>
      {#snippet child({ props })}
        <BarItem
          icon={IconTuning}
          label={words.dialsFace}
          open={dialsHung}
          pressed={tuneUp && rising === "dials"}
          {props}
        />
      {/snippet}
    </Popover.Trigger>
    {@render dialsCard()}
  </Popover.Root>
{/snippet}

<!-- The dials' card, over the dials' item, or folded, over the view's
     button whose menu opens them. -->
{#snippet dialsCard()}
  <Popover.Content
    align="end"
    aria-label={words.dialsFace}
    bind:ref={dialsCardBox}
    customAnchor={viewItem}
    data-slot="dials-card"
    height="available"
    onOpenAutoFocus={(event) => {
      // The card, not its first figure: a field with the caret is typed in, and takes no drag.
      event.preventDefault();
      requestAnimationFrame(() => dialsCardBox?.focus({ preventScroll: true }));
    }}
    overflow="scroll"
    side="top"
    width="panel"
  >
    {@render agentDials()}
  </Popover.Content>
{/snippet}

{#snippet screenViewButton()}
  <BarGlass form="group">
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <BarItem
            icon={IconEye}
            label={words.stageView}
            {props}
            bind:ref={viewItem}
          />
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        align="end"
        aria-label={words.stageView}
        side="top"
        width="regular"
      >
        <DropdownMenu.Group>
          <DropdownMenu.GroupHeading>{words.width}</DropdownMenu.GroupHeading>
          <DropdownMenu.RadioGroup onValueChange={pickWidth} value={widthValue}>
            <DropdownMenu.RadioItem value="adapt"
              ><IconAdaptLinear /><span>{words.adapt}</span
              ></DropdownMenu.RadioItem
            >
            {#each widths as one (one.value)}
              <DropdownMenu.RadioItem value={String(one.value)}
                ><one.icon data-box /><span>{one.label}</span
                ></DropdownMenu.RadioItem
              >
            {/each}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Group>
        <DropdownMenu.Separator />
        <DropdownMenu.CheckboxItem
          checked={scheme === "dark"}
          onCheckedChange={(on) => {
            schemePick = on ? "dark" : "light";
          }}><IconMoon /><span>{words.dark}</span></DropdownMenu.CheckboxItem
        >
        {#if canCompare}
          <DropdownMenu.CheckboxItem
            bind:checked={() => comparing, setComparing}
            ><IconCompareLinear /><span>{words.compare(compareName)}</span
            ></DropdownMenu.CheckboxItem
          >
        {/if}
        {#if fitOffered}
          <!-- Folded, Fit stands with the widths it follows from, in View
               options, so the row holds to one line. -->
          <DropdownMenu.CheckboxItem bind:checked={fit}
            ><IconMaximize /><span
              >{wholePercent
                ? words.fitToPanelAt(wholePercent)
                : words.fitToPanel}</span
            ></DropdownMenu.CheckboxItem
          >
        {/if}
        {#if tunable}
          <DropdownMenu.CheckboxItem
            checked={rising === "dials"}
            onCheckedChange={(on) => {
              rising = on ? "dials" : null;
            }}
            ><IconTuning /><span>{words.dialsFace}</span
            ></DropdownMenu.CheckboxItem
          >
        {/if}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
    {#if tunable}
      <Popover.Root bind:open={() => dialsHung, toggleDials}>
        {@render dialsCard()}
      </Popover.Root>
    {/if}
  </BarGlass>
{/snippet}

<!-- What the drawing's view keeps out of sight, in the head's More: Reduce
     motion (the owner's pin: "this isn't a crucial toggle to put up and
     front"). -->
{#snippet moreItems()}
  <DropdownMenu.CheckboxItem bind:checked={reduce}
    ><IconPause /><span>{words.reduceMotion}</span></DropdownMenu.CheckboxItem
  >
  <DropdownMenu.CheckboxItem bind:checked={guides}
    ><IconAlignLeft /><span>{words.alignmentGuides}</span
    ></DropdownMenu.CheckboxItem
  >
  {#if guides}
    <DropdownMenu.CheckboxItem bind:checked={everyGuide}
      ><IconLayersMinimal /><span>{words.everyGuide}</span
      ></DropdownMenu.CheckboxItem
    >
  {/if}
{/snippet}

<!-- The stage's view, every control in sight over the stage's foot
     (PreviewTools; the owner's pin on the Working area: "all of these need
     to be directly visible"): the widths as their devices' glyphs, the
     component's own first where no listed width is it, each saying its
     figure in its name and tooltip;
     light or dark; the dials; Compare; the scale, itself Fit, while the
     drawing is wider than the stage, or while Fit is on. -->
{#snippet viewTools()}
  {#if content}
    {@render contentView()}
  {:else}
    {@render screenViewTools()}
  {/if}
{/snippet}

{#snippet screenViewTools()}
  <div class="flex items-center gap-items">
    <BarSegments
      label={words.width}
      onValueChange={pickWidth}
      segments={[
        { value: "adapt", icon: IconAdaptLinear, label: words.adapt },
        ...widths.map((one) => ({
          value: String(one.value),
          icon: one.icon,
          label: one.label,
        })),
      ]}
      value={widthValue}
    />
    <BarGlass form="group">
      <BarItem
        icon={scheme === "dark" ? IconMoon : IconSun}
        label={scheme === "dark" ? words.dark : words.light}
        onclick={() => {
          schemePick = scheme === "dark" ? "light" : "dark";
        }}
      />
      {#if tunable}
        {@render dialsItem()}
      {/if}
      {#if canCompare}
        <BarItem
          icon={IconCompare}
          label={words.compare(compareName)}
          onclick={() => setComparing(!comparing)}
          pressed={comparing}
        />
      {/if}
      {#if fitOffered}
        {@render scaleFigure()}
      {/if}
    </BarGlass>
  </div>
{/snippet}

<div
  data-slot="design-graph"
  class="flex h-full min-h-0 min-w-0 flex-col contain-layout"
  data-arriving={arriving || reading || undefined}
  {lang}
  {@attach frameSize(
    (node: HTMLElement) => node.clientWidth,
    (value) => {
      surface = value;
    }
  )}
>
  <!-- The page: the stage, to the surface's edges, the panel's head
       floating over it and keeping no band (The Title Bars Follow Liquid
       Glass Rule). -->
  <div
    data-slot="graph-page"
    class="flex min-h-0 min-w-0 flex-1 overflow-clip fold-flat"
  >
    <div
      class="relative flex min-h-0 min-w-0 flex-1 flex-col"
      {@attach frameSize(
        (node: HTMLElement) => [node.clientWidth, node.clientHeight] as const,
        ([width, height]) => {
          stageAcross = width;
          stageDown = height;
        }
      )}
    >
      <StagePane
        compare={againstState
          ? {
              name: comparedName,
              flipped,
              read: link.differences,
            }
          : null}
        {frame}
        {lang}
        bind:room={stageRoom}
        ondifference={showDifference}
        onflip={() => {
          flipped = !flipped;
        }}
        name={keptState?.name ?? ""}
        {stale}
        variant={keptVariant?.name ?? null}
      />
      <!-- Over the drawing, what acts on it: the mode leading, the
               states' stepper in the middle (the state on show is the
               drawing's, never a back button: the owner's pin), the view
               trailing. -->
      {#if rising && review && kept && !narrow && !dialsHung}
        <!-- What rises over the drawing's foot, above the tools: the
                 map of every state (the owner's pick on pin 47: a card
                 over the drawing, never in its place), the move's
                 transport and timeline, or the dials. Under the phone
                 line it is a bottom sheet instead (below). -->
        <div
          class={[
            floatingSurface({ motion: "pop" }),
            tuneUp && rising === "dials"
              ? // Tune's face floats over the drawing's end, its whole
                // height, the stage keeping its whole width under it (the
                // owner, 2026-12-11: "why does the tune tool take its own
                // space in the preview? instead of floating like before").
                "absolute end-inset top-(--top-room) z-2 flex max-h-(--face-max) w-72 min-h-0 max-w-1/2 flex-col overflow-hidden px-inset pt-inset fold-room-inset"
              : "absolute inset-x-inset bottom-(--rise-foot) z-2 mx-auto flex min-h-0 flex-col overflow-hidden",
            !(tuneUp && rising === "dials") &&
              (rising === "map"
                ? "h-1/2 max-w-150"
                : "max-h-1/2 max-w-measure px-inset pt-inset fold-room-inset"),
          ]}
          style:--top-room="{stageRoom}px"
          style:--face-max="calc(100% - {stageRoom}px - {riseFoot})"
          data-slot="graph-rising"
          style:--rise-foot={riseFoot}
          in:rise={"--duration-slow"}
          out:rise={"--duration-base"}
        >
          {@render risingBody(rising)}
        </div>
      {/if}
      {#if narrow && risen && review && kept}
        <!-- Under the phone line what rises is the kit's bottom sheet
             (the owner's pick: "Open as a sheet on phones"): half the
             room as it opens, dragged up to the whole, its grabber and
             its stops ThreadSheet's. Its bar is the kit sheet's, Close
             leading: at the whole room the stage's own way back is under
             the sheet. -->
        {const head = sheetHeadVariants()}
        <ThreadSheet
          label={nameOfRisen(risen)}
          {lift}
          onclose={() => {
            rising = null;
          }}
          onclosed={() => {
            if (!rising) {
              risen = null;
            }
          }}
          open={rising !== null}
        >
          <div
            class="flex min-h-0 flex-1 flex-col"
            data-slot="graph-rising-sheet"
          >
            <!-- `pt-inside`: clear of the grabber, as the Comments sheet's bar. -->
            <div class={head.head({ class: "pt-inside" })}>
              <div class={head.lead()}>
                <LayerClose
                  props={{
                    onclick: () => {
                      rising = null;
                    },
                  }}
                />
              </div>
              <!-- The sheet is named to a reader by its own title. -->
              <p aria-hidden="true" class={head.title({ class: "me-auto" })}>
                <MorphText text={nameOfRisen(risen)} wrap />
              </p>
            </div>
            <!-- The map's list pads its own inline sides inside its scroll
                 (WholeList), so a card's edge draws inside its clip. -->
            <div
              class={[
                "flex min-h-0 flex-1 flex-col",
                risen === "map" && "-mx-inset",
              ]}
            >
              {@render risingBody(risen)}
            </div>
          </div>
        </ThreadSheet>
      {/if}
      <!-- The row folds on a phone's pane, or wherever its full form is
           wider than the stage: the mode and the view each one button
           opening its menu above it, the states' group as it is. -->
      <PreviewTools
        away={narrow && link.scrolledDown && !rising}
        {lift}
        spread={!folded}
        bind:foot={toolsFoot}
        bind:height={toolsHeight}
        bind:need={toolsNeed}
      >
        <div class="flex items-center">
          {#if folded}
            {@render modeCompact?.()}
          {:else}
            {@render modeTools?.()}
          {/if}
        </div>
        <!-- Folded, the states' group gives up width first, its name cut
             at its end, so the row holds to one line. -->
        <div class="flex min-w-0">
          {@render headLead()}
        </div>
        <!-- What changed since he looked, beside the view (the owner's
                 pick: "On the page only"). -->
        <div class="relative flex items-end gap-items">
          {@render changesTools?.()}
          {#if folded}
            {@render viewButton()}
          {:else}
            {@render viewTools()}
          {/if}
        </div>
      </PreviewTools>
    </div>
  </div>
</div>
