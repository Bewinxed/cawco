<script lang="ts" module>
  import { seedParts } from "../parts/fleet";

  // The parts' fleet, once a page (fleet.ts): four projects, studio-mac and
  // build-box online with nimbus-build-02 away, a session in every state.
  seedParts();
</script>

<script lang="ts">
  /**
   * The reference layout over the parts' fleet, its page on caw-landing:
   * the sidebar's rows read from the stores the fleet was written into,
   * the project's page and activity from the mock below. Every press does
   * what it does in the layout: the toggles put the sidebar and the right
   * panel away and back, a section folds, the chip comes off Caw's
   * composer, and a send empties it.
   */
  import channelStable from "#lib/assets/caw/channel-stable.png";
  import channelStableDark from "#lib/assets/caw/channel-stable-dark.png";
  import { lastAt } from "#lib/cawco/home/home-state.svelte.js";
  import { markHue } from "#lib/cawco/mark.js";
  import { folderOf } from "#lib/cawco/projects.js";
  import { idOf } from "#lib/cawco/sidebar-fixture.js";
  import { boardStore } from "#lib/cawco/stores/board.svelte.js";
  import { projectsStore } from "#lib/cawco/stores/projects.svelte.js";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import ReferenceLayout from "./ReferenceLayout.svelte";
  import type { SpreadProject } from "./reference-project";

  const PAGE = "p-landing";
  const now = Date.now();

  /** The sessions most recently written to, newest first. */
  const recent = [1, 2, 3, 4, 5]
    .map((n) => boardStore.rowOf(idOf(n)))
    .filter((row) => row !== undefined)
    .toSorted((a, b) => lastAt(b) - lastAt(a));

  const projects = projectsStore.projects.map((one) => ({
    project: one,
    running: boardStore.instances.filter(
      (row) => row.projectId === one.id && row.status === "running"
    ).length,
  }));

  const landing = projectsStore.project(PAGE);

  const project: SpreadProject = {
    id: PAGE,
    name: landing?.name ?? "caw-landing",
    hue: markHue(landing ? folderOf(landing) : PAGE),
    line: "The site that tells people what Caw&Co does and gets it onto their machines.",
    pictures: [
      { src: "/caw/hero-awake.webp", alt: "Caw at his desk by the window" },
      {
        src: channelStable,
        dark: channelStableDark,
        alt: "Caw peeking over the edge",
      },
      { src: "/caw/hero-asleep.webp", alt: "Caw asleep at his desk" },
    ],
    facts: [
      { label: "Machines", value: "studio-mac" },
      { label: "Sessions", value: "1 running · 14 this week" },
      { label: "Updated", value: "2 December 2026" },
    ],
    about: [
      "caw-landing is the public site: the hero, the pricing page, the docs and the download page. It builds on studio-mac and ships to Cloudflare Pages from main.",
      "Most of its work is copy and motion. The hero video is cut to six seconds and captioned in English, Arabic, German and Japanese, and the pricing page reads the plan names from the hub, so they never drift from the app.",
    ],
    notes: [
      "Keep the hero under 900 KB on a phone: the video has a still for slow connections, and it waits for the first scroll before it plays.",
      "Every string on the page goes through the copy pass before it lands. Prices come from the hub and are never typed in.",
      "A preview build opens at its branch's address for an hour after each push, so a review never waits on a deploy.",
    ],
    changes: [
      {
        id: "c-1",
        chip: "v0.14.2",
        at: "2 Dec 2026",
        line: "The hero video loops at six seconds, captioned in four languages.",
      },
      {
        id: "c-2",
        chip: "v0.14.1",
        at: "28 Nov 2026",
        line: "Pricing reads its plan names from the hub.",
      },
      {
        id: "c-3",
        chip: "v0.14",
        at: "21 Nov 2026",
        line: "The docs have a section of their own, with search.",
      },
      {
        id: "c-4",
        chip: "v0.13.4",
        at: "12 Nov 2026",
        line: "The download page names your machine's system first.",
      },
    ],
  };

  let rail = $state(true);
  let chat = $state(true);
  let topic = $state<string | null>(project.name);
  const draft = new ComposerDraft();
</script>

<div class="h-225 w-full">
  <ReferenceLayout
    {chat}
    {draft}
    fleetLine="4 projects on 3 machines. 2 sessions working, 1 waiting on you."
    machines={boardStore.machines}
    {now}
    onchat={() => {
      chat = !chat;
    }}
    onrail={() => {
      rail = !rail;
    }}
    onsend={() => {
      draft.text = "";
    }}
    onstart={() => undefined}
    ontopicoff={() => {
      topic = null;
    }}
    {project}
    {projects}
    {rail}
    {recent}
    {topic}
    site="caw-landing.pages.dev"
  />
</div>
