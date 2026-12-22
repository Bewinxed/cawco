<script lang="ts">
  /**
   * The project's Caw woken where something waits on him (core
   * held-sends.ts, cause `asleep`): his one switch (CawLeadSwitch), beside
   * the line that says what goes once he wakes (a Needs you row, a comment's
   * card). It stands while what waits does, so it is the thing's owner that
   * takes it away, once a session has it.
   */
  import type { ProjectConversationView } from "@cawco/core/project-conversation";
  import { cawSettingsWords as words } from "@cawco/core/words/caw-settings";
  import { failureWords } from "#lib/platform/hub-read.js";
  import {
    cawOf,
    configureCaw,
    projectsStore,
  } from "../stores/projects.svelte";
  import CawLeadSwitch, { type SwitchedLead } from "./CawLeadSwitch.svelte";

  let { projectId }: { projectId: string } = $props();

  const project = $derived(
    projectsStore.projects.find((one) => one.id === projectId)
  );
  const uid = $props.id();

  let view = $state<ProjectConversationView | null>(null);
  let refused = $state<string | null>(null);
  let flippedAt = $state<string | null>(null);
  let moving = $state(false);

  /** `ask`'s view of him as the hub answers it, or its refusal under the switch. */
  async function asked(ask: Promise<ProjectConversationView>): Promise<void> {
    try {
      view = await ask;
      refused = null;
    } catch (error) {
      refused = failureWords(error);
    }
  }

  const lead: SwitchedLead = {
    get on() {
      return project ? project.eventsOn : null;
    },
    get view() {
      return view;
    },
    set view(next) {
      view = next;
    },
    get refused() {
      return refused;
    },
    set refused(next) {
      refused = next;
    },
    get flippedAt() {
      return flippedAt;
    },
    set flippedAt(next) {
      flippedAt = next;
    },
    get moving() {
      return moving;
    },
    set moving(next) {
      moving = next;
    },
    read: () => asked(cawOf(projectId)),
    configure: async (change) => {
      moving = true;
      await asked(configureCaw(projectId, change));
      moving = false;
    },
  };
</script>

{#if project}
  <div class="flex min-w-0 flex-col items-start gap-inside type-meta">
    <CawLeadSwitch
      label={lead.on ? words.switchOn : words.switchOff}
      {lead}
      place="caw-wake:{projectId}:{uid}"
      {projectId}
      projectName={project.name}
    />
  </div>
{/if}
